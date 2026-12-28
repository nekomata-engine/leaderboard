/** The daily job's last step: tells the server which scores are right, and deletes or reports the others. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, WAITING_FILE } from "./collect.js";
import { RESULTS_FILE } from "./replay.js";

/** What happens to a score whose replay gave something else, and how the summary says it. */
const MISMATCHES = {
  report: async () => "only reported",
  delete: async (ask, fields) => ((await ask({ action: "delete", ...fields })) ? "deleted" : CHANGED),
};

const CHANGED = "left alone, because the player has replaced or removed it since";

/**
 * @param {Record<string, import("../src/games.js").Game>} games
 * @param {(game: string) => import("../bin/client.js").Ask} about asks the server about a game
 * @param {string} folder the job's
 * @param {(line: string) => void} say gets a line for each score, as soon as it's dealt with
 * @returns {Promise<{ untried: number }>} how many scores have to be tried again
 */
export async function settle(games, about, folder, say) {
  const read = (file) => JSON.parse(readFileSync(join(folder, file), "utf8"));
  /** @type {import("./collect.js").Waiting[]} */
  const waiting = read(WAITING_FILE);
  /** @type {import("./replay.js").Results} */
  const results = existsSync(join(folder, RESULTS_FILE)) ? read(RESULTS_FILE) : {};
  let untried = 0;
  for (const entry of waiting) {
    const { game, rules, reference, score, date } = entry;
    const { outcome, why } = results[entry.file] ?? { outcome: "untried", why: "the replays stopped before it" };
    const fields = { rules, reference, entry: { score, date } };
    const ask = about(game);
    if (outcome === "same") {
      const isMarked = await ask({ action: "confirm", ...fields });
      say(`${describe(entry)}: ${isMarked ? "checked" : CHANGED}`);
    } else if (outcome === "mismatch") {
      const { mismatches } = games[game].replays;
      say(`${describe(entry)}: MISMATCH, ${await MISMATCHES[mismatches](ask, fields)} (${why})`);
    } else {
      untried++;
      say(`${describe(entry)}: couldn't be tried (${why})`);
    }
  }
  return { untried };
}
