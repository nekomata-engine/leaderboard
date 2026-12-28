/** The daily job's first step: gets the scores to check from the server. */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { needsRecording } from "../src/games.js";

/**
 * A score to check, with what the server says of its entry.
 *
 * @typedef {import("../src/moderation.js").Listed & { game: string, rules: number, file: string }} Waiting `file`
 *   holds its recording, in the job's folder
 */

export const WAITING_FILE = "waiting.json";

/**
 * Writes the scores to check to the job's folder, each recording in a file of its own.
 *
 * @param {Record<string, import("../src/games.js").Game>} games
 * @param {(game: string) => import("../bin/client.js").Ask} about asks the server about a game
 * @param {string} folder
 * @returns {Promise<{ waiting: Waiting[], notes: string[] }>} with what the maintainer should know
 */
export async function collect(games, about, folder) {
  const waiting = [];
  const notes = [];
  for (const [game, settings] of Object.entries(games)) {
    const { rules } = settings;
    if (!needsRecording(settings, rules)) continue;
    const ask = about(game);
    for (const entry of await ask({ action: "waiting", rules })) {
      const { reference, score, date } = entry;
      if (entry.state === "no recording") {
        notes.push(`${describe({ game, ...entry })}: has no recording, so it can't be checked`);
        continue;
      }
      const recording = await ask({ action: "recording", rules, reference, entry: { score, date } });
      if (recording === null) continue; // the player has just beaten it: the next run checks the new one
      const file = `${waiting.length}.recording`;
      writeFileSync(join(folder, file), recording);
      waiting.push({ game, rules, file, ...entry });
    }
  }
  writeFileSync(join(folder, WAITING_FILE), JSON.stringify(waiting));
  return { waiting, notes };
}

/** Names an entry in the public log, without the player's reference. */
export function describe({ game, rank, letters, score }) {
  return `${game}, rank ${rank}, ${letters} ${score}`;
}
