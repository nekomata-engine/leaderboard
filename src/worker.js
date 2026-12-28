import { ADMIN_PATH, answerAdmin } from "./admin.js";
import { isListed } from "./games.js";

export { Leaderboard } from "./leaderboard.js";

export default {
  /** Hands a connection to `/<game id>` over to that game's leaderboard, and answers the maintainer's command and the daily job. */
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith(ADMIN_PATH)) return answerAdmin(request, env);
    const game = pathname.slice(1);
    if (!isListed(game)) return new Response("Unknown game\n", { status: 404 });
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Connect with a WebSocket\n", { status: 426, headers: { Upgrade: "websocket" } });
    }
    return env.LEADERBOARDS.getByName(game).fetch(request);
  },
};
