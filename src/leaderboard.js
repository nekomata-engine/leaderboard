import { DurableObject } from "cloudflare:workers";
import { GAMES } from "./games.js";
import { listAnswer, readRequest, refusedAnswer, Refusal } from "./messages.js";

const LIST_SIZE = 10;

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
      CREATE INDEX IF NOT EXISTS best_first ON entries (rules, score DESC, date);
    `);
  }

  async fetch() {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    await this.keepOpen(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(socket, message) {
    await this.keepOpen(socket);
    socket.send(this.answer(message));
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

  answer(message) {
    try {
      const { rules } = readRequest(message, GAMES[this.ctx.id.name].rules);
      return listAnswer(this.best(rules));
    } catch (error) {
      if (error instanceof Refusal) return refusedAnswer(error.message);
      throw error;
    }
  }

  /** @param {number} rules */
  best(rules) {
    return this.sql
      .exec("SELECT letters, score FROM entries WHERE rules = ? ORDER BY score DESC, date LIMIT ?", rules, LIST_SIZE)
      .toArray();
  }

  /** @param {Entry} entry replaces the player's entry under the same rules */
  save(entry) {
    this.sql.exec(
      "INSERT OR REPLACE INTO entries (player, rules, letters, score, start_wave, wave, seconds, date) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      entry.player, entry.rules, entry.letters, entry.score, entry.startWave, entry.wave, entry.seconds, entry.date,
    );
  }
}
