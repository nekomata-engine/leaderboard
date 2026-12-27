/**
 * The server for your own machine: the real one, plus a way to put in entries and read them.
 * `wrangler deploy` never uploads this file, so nobody can do that online.
 */
import worker from "../src/worker.js";
import { isListed } from "../src/games.js";

export { Leaderboard } from "../src/worker.js";

export default {
  async fetch(request, env) {
    const game = new URL(request.url).pathname.match(/^\/dev\/entries\/([^/]+)$/)?.[1];
    if (!game || !["GET", "POST"].includes(request.method)) return worker.fetch(request, env);
    if (!isListed(game)) return new Response("Unknown game\n", { status: 404 });
    const leaderboard = env.LEADERBOARDS.getByName(game);
    if (request.method === "GET") return Response.json(await leaderboard.entries());
    for (const entry of await request.json()) await leaderboard.save(entry);
    return new Response(null, { status: 204 });
  },
};
