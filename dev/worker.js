/**
 * The server for your own machine: the real one, plus a way to put in entries, read them, and see
 * how many rows of the free plan the server uses.
 * `wrangler deploy` never uploads this file, so nobody can do that online.
 */
import worker from "../src/worker.js";
import { isListed } from "../src/games.js";
import { Leaderboard as RealLeaderboard } from "../src/leaderboard.js";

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
    for (const part of [this, this.moderation, this.dayLimit]) part.sql = { exec };
  }

  /** @returns {{ read: number, written: number }} rows since the last time this was asked */
  usage() {
    const sum = (count) => this.cursors.reduce((total, cursor) => total + cursor[count], 0);
    const rows = { read: sum("rowsRead"), written: sum("rowsWritten") };
    this.cursors = [];
    return rows;
  }
}

export default {
  async fetch(request, env) {
    const [, part, game] = new URL(request.url).pathname.match(/^\/dev\/(entries|usage)\/([^/]+)$/) ?? [];
    if (!game || !["GET", "POST"].includes(request.method)) return worker.fetch(request, env);
    if (!isListed(game)) return new Response("Unknown game\n", { status: 404 });
    const leaderboard = env.LEADERBOARDS.getByName(game);
    if (part === "usage") return Response.json(await leaderboard.usage());
    if (request.method === "GET") return Response.json(await leaderboard.entries());
    for (const entry of await request.json()) await leaderboard.save(entry);
    return new Response(null, { status: 204 });
  },
};
