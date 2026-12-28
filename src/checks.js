/** The checks that stop careless fakes. A modified game can still send a believable score. */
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
 * Refuses letters nobody can sign with, and a run that the game's rules can't give.
 *
 * @param {import("./messages.js").Run} run
 * @param {import("./games.js").Game} game
 * @throws {Refusal}
 */
export function checkRun({ letters, score, startWave, wave, seconds }, game) {
  const { lastStartWave, lastWave, ceiling, secondsPerWave } = game;
  checkLetters(letters);
  if (startWave > lastStartWave || wave > lastWave) throw new Refusal("wave");
  const waves = wave - startWave + 1;
  const sumOfNumbers = (waves * (startWave + wave)) / 2;
  if (score > waves * ceiling.perWave + sumOfNumbers * ceiling.perWaveNumber) throw new Refusal("too-high");
  if (seconds < waves * secondsPerWave) throw new Refusal("too-fast");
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
