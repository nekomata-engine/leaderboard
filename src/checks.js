/** The checks that stop careless fakes. A modified game can still send a believable score. */
import { areRefused } from "./letters.js";
import { Refusal } from "./messages.js";

/**
 * Refuses letters nobody can sign with, and a score that the game's rules can't give.
 *
 * @param {import("./messages.js").Run} run
 * @param {import("./games.js").Game} game
 * @throws {Refusal}
 */
export function checkRun({ letters, score, startWave, wave, seconds }, { ceiling, secondsPerWave }) {
  if (areRefused(letters)) throw new Refusal("letters");
  const waves = wave - startWave + 1;
  const sumOfNumbers = (waves * (startWave + wave)) / 2;
  if (score > waves * ceiling.perWave + sumOfNumbers * ceiling.perWaveNumber) throw new Refusal("too-high");
  if (seconds < waves * secondsPerWave) throw new Refusal("too-fast");
}
