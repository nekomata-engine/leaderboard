/** The checks that find careless fakes. A modified game can still send a believable score. */
import { areRefused } from "./letters.js";
import { Refusal } from "./messages.js";

/**
 * Refuses letters that nobody can sign with.
 *
 * @param {string} letters three from A to Z
 * @throws {Refusal}
 */
export function checkLetters(letters) {
  if (areRefused(letters)) throw new Refusal("letters");
}

/**
 * Says which of the game's limits a run is past, if any.
 *
 * @param {import("./messages.js").Run} run
 * @param {import("./games.js").Game} game
 * @returns {"wave" | "too-high" | "too-fast" | undefined}
 */
export function limitPassed({ score, startWave, wave, seconds }, game) {
  const { lastStartWave, lastWave, ceiling, secondsPerWave } = game;
  if (startWave > lastStartWave || wave > lastWave) return "wave";
  const waves = wave - startWave + 1;
  const sumOfNumbers = (waves * (startWave + wave)) / 2;
  if (score > waves * ceiling.perWave + sumOfNumbers * ceiling.perWaveNumber) return "too-high";
  if (seconds < waves * secondsPerWave) return "too-fast";
  return undefined;
}

/**
 * Refuses a recording that no replay could be tried with.
 *
 * @param {import("./messages.js").Recording} recorded
 * @param {import("./games.js").Game} game one that needs recordings
 * @throws {Refusal}
 */
export function checkVersion({ version }, game) {
  if (!Object.hasOwn(game.replays.versions, version)) throw new Refusal("version");
}
