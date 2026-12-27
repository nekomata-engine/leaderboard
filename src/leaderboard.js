import { DurableObject } from "cloudflare:workers";
import { moderate } from "./admin.js";
import { GAMES } from "./games.js";
import { hex } from "./hex.js";
import { listAnswer, readRequest, refusedAnswer, Refusal } from "./messages.js";
import { Moderation } from "./moderation.js";

const LIST_SIZE = 10;

/**
 * What each type of message changes before it's answered with the list. A type
 * that isn't here changes nothing.
 *
 * @type {Record<string, (leaderboard: Leaderboard, request: import("./messages.js").Request) => void>}
 * with the hash of the player's id in `player`, and in `reference` the maintainer's name for a player who posts
 */
const CHANGES = {
  post: (leaderboard, { player, reference, rules, run }) => {
    if (leaderboard.moderation.isBlocked(reference)) throw new Refusal("blocked");
    leaderboard.save({ player, rules, ...run, date: Date.now() });
  },
};

/** @param {string} id a player's id. Only this hash of it is ever stored or logged. */
async function hash(id) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id)));
}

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
 * a connection in the connection's attachment, not in a field.
 */
export class Leaderboard extends DurableObject {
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
  }

  /** Does what the maintainer's command asks. The caller has checked the key. */
  moderate(fields) {
    return moderate(this.moderation, fields);
  }

  async fetch() {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    await this.keepOpen(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(socket, message) {
    await this.keepOpen(socket);
    socket.send(await this.answer(message));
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

  /** @returns {Promise<string>} */
  async answer(message) {
    try {
      const request = readRequest(message, GAMES[this.ctx.id.name].rules);
      if (request.player) request.player = await hash(request.player);
      if (request.type === "post") request.reference = await this.moderation.reference(request.player);
      CHANGES[request.type]?.(this, request);
      return listAnswer(this.best(request.rules), request.player && this.place(request.player, request.rules));
    } catch (error) {
      if (error instanceof Refusal) return refusedAnswer(error.message);
      throw error;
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

  /** @param {Entry} entry counts only when it beats the player's score under the same rules */
  save(entry) {
    this.sql.exec(
      `INSERT INTO entries (player, rules, letters, score, start_wave, wave, seconds, date) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (player, rules) DO UPDATE SET
         letters = excluded.letters, score = excluded.score, start_wave = excluded.start_wave,
         wave = excluded.wave, seconds = excluded.seconds, date = excluded.date
       WHERE excluded.score > entries.score`,
      entry.player, entry.rules, entry.letters, entry.score, entry.startWave, entry.wave, entry.seconds, entry.date,
    );
  }
}
