import { DurableObject } from "cloudflare:workers";
import { moderate } from "./admin.js";
import { checkLetters, checkRun, checkVersion } from "./checks.js";
import { GAMES } from "./games.js";
import { hash } from "./hash.js";
import { DAY, Limits, network, SHORT, TooOften } from "./limits.js";
import { LIST_SIZE, listAnswer, readRequest, refusedAnswer, Refusal } from "./messages.js";
import { Moderation } from "./moderation.js";
import { Recordings } from "./recordings.js";

/**
 * What each type of message changes before it's answered with the list. A type
 * that isn't here changes nothing.
 *
 * @type {Record<string, (leaderboard: Leaderboard, request: import("./messages.js").Request & Sender) => void>}
 *
 * @typedef {object} Sender the player, in a request that has one
 * @property {string} playerHash of their id. It's what is stored, and like the id it's never logged
 * @property {string} reference the maintainer's name for them
 */
const CHANGES = {
  post: (leaderboard, { playerHash, reference, rules, run, recorded }) => {
    if (leaderboard.moderation.isBlocked(reference)) throw new Refusal("blocked");
    leaderboard.save({ player: playerHash, rules, ...run, date: Date.now() }, recorded);
  },
  letters: (leaderboard, { playerHash, letters }) => leaderboard.sign(playerHash, letters),
  remove: (leaderboard, { playerHash, reference }) => {
    leaderboard.remove(playerHash);
    leaderboard.moderation.forgetEntry(reference);
  },
};

/**
 * @typedef {object} Entry
 * @property {string} player hash of the player's id
 * @property {number} rules the rules version the score was made under
 * @property {string} letters
 * @property {number} score
 * @property {number} startWave
 * @property {number} wave the wave reached
 * @property {number} seconds how long the run took
 * @property {number} date in milliseconds since 1970
 */

/**
 * One game's scores, and the connections of the copies of that game. It sleeps
 * (hibernates) while they say nothing, so it keeps what it must remember about
 * a connection in the connection's attachment, not in a field. Where a connection
 * comes from is the exception: sleeping forgets it, and waking closes the connection.
 */
export class Leaderboard extends DurableObject {
  limits = new Limits(SHORT);
  dayLimits = new Limits(DAY);
  /** @type {WeakMap<WebSocket, string>} the internet address, or IPv6 network, of each connection. Never stored or logged */
  sources = new WeakMap();

  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS entries (
        player TEXT NOT NULL,
        rules INTEGER NOT NULL,
        letters TEXT NOT NULL,
        score INTEGER NOT NULL,
        start_wave INTEGER NOT NULL,
        wave INTEGER NOT NULL,
        seconds REAL NOT NULL,
        date INTEGER NOT NULL,
        PRIMARY KEY (player, rules)
      );
      CREATE INDEX IF NOT EXISTS best_first ON entries (rules, score DESC, date, player);
    `);
    this.moderation = new Moderation(this.sql);
    this.recordings = new Recordings(this.sql);
    // Any connection that exists already is one from before the server slept
    for (const socket of ctx.getWebSockets()) socket.close(1000, "idle");
  }

  /** Does what the maintainer's command or the daily job asks. The caller has checked the key. */
  moderate(fields) {
    return moderate(this.moderation, fields);
  }

  async fetch(request) {
    const { 0: client, 1: server } = new WebSocketPair();
    const source = network(request.headers.get("CF-Connecting-IP") ?? "");
    try {
      this.countSource(source);
      if (this.countOpen(source) >= this.env.CONNECTION_LIMIT) throw new Refusal("too-many");
    } catch (error) {
      this.logRefusal("a connection", error);
      return new Response("Too many connections\n", { status: 429 });
    }
    this.sources.set(server, source);
    this.ctx.acceptWebSocket(server);
    await this.keepOpen(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(socket, message) {
    if (!this.sources.has(socket)) return; // it's closing, and this message woke the server
    await this.keepOpen(socket);
    socket.send(await this.answer(socket, message));
  }

  /** Answers a game that closes its connection, so that both sides see a clean end. */
  webSocketClose(socket) {
    socket.close(1000);
  }

  /** Closes the connections that said nothing for too long. */
  async alarm() {
    const now = Date.now();
    let next = Infinity;
    for (const socket of this.ctx.getWebSockets()) {
      const { closeAt } = socket.deserializeAttachment();
      if (closeAt <= now) socket.close(1000, "idle");
      else next = Math.min(next, closeAt);
    }
    if (next < Infinity) await this.ctx.storage.setAlarm(next);
  }

  /** Gives a connection its full time again before it counts as idle. */
  async keepOpen(socket) {
    const closeAt = Date.now() + this.env.IDLE_SECONDS * 1000;
    socket.serializeAttachment({ closeAt });
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(closeAt);
  }

  /** Counts a message or a new connection for where it comes from. */
  countSource(source) {
    this.limits.count(source, this.env.ADDRESS_LIMIT);
    this.dayLimits.count(source, this.env.ADDRESS_DAY_LIMIT);
  }

  /** @returns {number} how many connections from there are open */
  countOpen(source) {
    return this.ctx
      .getWebSockets()
      .filter((socket) => this.sources.get(socket) === source && socket.readyState === WebSocket.OPEN).length;
  }

  /**
   * Logs the reason, which is one of the server's own words, and the numbers of a
   * refused run. Nothing else that was sent is ever logged.
   *
   * @param {string} what
   * @param {Error} error
   * @param {import("./messages.js").Run} [run]
   */
  logRefusal(what, error, run) {
    if (!(error instanceof Refusal)) throw error;
    if (error instanceof TooOften && !error.first) return;
    const numbers = run
      ? ` (score ${run.score}, starting wave ${run.startWave}, wave ${run.wave}, ${Math.round(run.seconds)} seconds)`
      : "";
    console.log(`Refused ${what} for ${this.ctx.id.name}: ${error.message}${numbers}`);
  }

  /**
   * @param {string} player their id
   * @returns {Promise<Sender>}
   */
  async identify(player) {
    const playerHash = await hash(player);
    return { playerHash, reference: await this.moderation.reference(playerHash) };
  }

  /** @returns {Promise<string>} */
  async answer(socket, message) {
    let run;
    try {
      this.countSource(this.sources.get(socket));
      const game = GAMES[this.ctx.id.name];
      const request = readRequest(message, game);
      run = request.run;
      const sender = request.player && (await this.identify(request.player));
      if (sender) this.limits.count(sender.playerHash, this.env.PLAYER_LIMIT);
      if (request.letters) checkLetters(request.letters);
      if (run) checkRun(run, game);
      if (request.recorded) checkVersion(request.recorded, game);
      CHANGES[request.type]?.(this, { ...request, ...sender });
      const own = sender && this.place(sender.playerHash, request.rules);
      return listAnswer(this.best(request.rules), own, request.type === "remove");
    } catch (error) {
      this.logRefusal("a message", error, run);
      return refusedAnswer(error.message);
    }
  }

  /** @param {number} rules */
  best(rules) {
    return this.sql
      .exec("SELECT letters, score FROM entries WHERE rules = ? ORDER BY score DESC, date, player LIMIT ?", rules, LIST_SIZE)
      .toArray();
  }

  /** @returns {Entry[]} every entry, under all rules */
  entries() {
    return this.sql
      .exec("SELECT player, rules, letters, score, start_wave AS startWave, wave, seconds, date FROM entries")
      .toArray();
  }

  /**
   * @param {string} player hash of the player's id
   * @param {number} rules
   * @returns {{ rank: number, score: number } | undefined} nothing for a player without an entry
   */
  place(player, rules) {
    return this.sql
      .exec(
        `SELECT own.score, 1 + (
           SELECT COUNT(*) FROM entries
           WHERE rules = own.rules AND score >= own.score
             AND (score > own.score OR (date, player) < (own.date, own.player))
         ) AS rank
         FROM entries AS own WHERE own.player = ? AND own.rules = ?`,
        player, rules,
      )
      .toArray()[0];
  }

  /**
   * @param {Entry} entry counts only when it beats the player's score under the same rules
   * @param {import("./messages.js").Recording} [recorded]
   */
  save(entry, recorded) {
    const saved = this.sql.exec(
      `INSERT INTO entries (player, rules, letters, score, start_wave, wave, seconds, date) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (player, rules) DO UPDATE SET
         letters = excluded.letters, score = excluded.score, start_wave = excluded.start_wave,
         wave = excluded.wave, seconds = excluded.seconds, date = excluded.date
       WHERE excluded.score > entries.score
       RETURNING 1`,
      entry.player, entry.rules, entry.letters, entry.score, entry.startWave, entry.wave, entry.seconds, entry.date,
    );
    if (saved.toArray().length > 0) this.recordings.replace(entry, recorded);
  }

  /**
   * Puts other letters on a player's entries, under all rules.
   *
   * @param {string} player hash of the player's id
   * @param {string} letters
   */
  sign(player, letters) {
    this.sql.exec("UPDATE entries SET letters = ? WHERE player = ? AND letters <> ?", letters, player, letters);
  }

  /** @param {string} player hash of the id of the player whose entries go away, under all rules */
  remove(player) {
    this.sql.exec("DELETE FROM entries WHERE player = ?", player);
  }
}
