import { isListed } from "./games.js";

export { Leaderboard } from "./leaderboard.js";

export default {
  /** Hands a connection to `/<game id>` over to that game's leaderboard. */
  async fetch(request, env) {
    const game = new URL(request.url).pathname.slice(1);
    if (!isListed(game)) return new Response("Unknown game\n", { status: 404 });
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Connect with a WebSocket\n", { status: 426, headers: { Upgrade: "websocket" } });
    }
    return env.LEADERBOARDS.getByName(game).fetch(request);
  },
};
