/**
 * The server for your own machine: the real one, plus made-up games that need recordings, a way to
 * put in entries, read them and the recordings, and see how many rows of the free plan the server
 * uses and everything that it stores.
 * `wrangler deploy` never uploads this file, so nobody can do that online.
 */
import worker from "../src/worker.js";
import { GAMES, isListed } from "../src/games.js";
import { Leaderboard as RealLeaderboard } from "../src/leaderboard.js";
import { DEV_GAMES } from "./games.js";

Object.assign(GAMES, DEV_GAMES);

/** Counts the rows that its SQL reads and writes. Setting an alarm writes one more, which isn't counted. */
export class Leaderboard extends RealLeaderboard {
  cursors = [];

  constructor(ctx, env) {
    super(ctx, env);
    const { sql } = this;
    const exec = (...query) => {
      const cursor = sql.exec(...query);
      this.cursors.push(cursor);
      return cursor;
    };
    for (const part of [this, this.moderation, this.recordings, this.flagged]) part.sql = { exec };
  }

  /** @returns {{ read: number, written: number }} rows since the last time this was asked */
  usage() {
    const sum = (count) => this.cursors.reduce((total, cursor) => total + cursor[count], 0);
    const rows = { read: sum("rowsRead"), written: sum("rowsWritten") };
    this.cursors = [];
    return rows;
  }

  /** @returns {{ player: string, rules: number, version: string, recording: string }[]} */
  keptRecordings() {
    return this.sql.exec("SELECT * FROM recordings WHERE recording IS NOT NULL").toArray();
  }

  /** @returns {Promise<Record<string, any[]>>} all that outlives a sleep: tables, values and what connections carry */
  async stored() {
    const { sql } = this.ctx.storage;
    // The runtime's own tables start with _
    const names = sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_%' ESCAPE '\\'").toArray();
    const readable = (value) => (value instanceof ArrayBuffer ? [...new Uint8Array(value)] : value);
    const rows = (name) => [...sql.exec(`SELECT * FROM "${name}"`).raw()].map((row) => row.map(readable));
    const tables = names.map(({ name }) => [name, rows(name)]);
    return {
      ...Object.fromEntries(tables),
      values: [...(await this.ctx.storage.list())],
      connections: this.ctx.getWebSockets().map((socket) => socket.deserializeAttachment()),
    };
  }
}

export default {
  async fetch(request, env) {
    const [, part, game] = new URL(request.url).pathname.match(/^\/dev\/(entries|recordings|usage|stored)\/([^/]+)$/) ?? [];
    if (!game || !["GET", "POST"].includes(request.method)) return worker.fetch(request, env);
    if (!isListed(game)) return new Response("Unknown game\n", { status: 404 });
    const leaderboard = env.LEADERBOARDS.getByName(game);
    if (part === "usage") return Response.json(await leaderboard.usage());
    if (part === "recordings") return Response.json(await leaderboard.keptRecordings());
    if (part === "stored") return Response.json(await leaderboard.stored());
    if (request.method === "GET") return Response.json(await leaderboard.entries());
    for (const entry of await request.json()) await leaderboard.save(entry);
    return new Response(null, { status: 204 });
  },
};
