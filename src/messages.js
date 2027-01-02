/** What games send and what they get back. The README describes both. */

import { needsRecording } from "./games.js";

/** How many scores the list has. */
export const LIST_SIZE = 10;

const MAX_BYTES = 1024;
const MAX_BYTES_WITH_RECORDING = 128 * 1024;

export class Refusal extends Error {}

/**
 * @typedef {object} Run a posted score and what it was made with
 * @property {string} letters
 * @property {number} score
 * @property {number} startWave
 * @property {number} wave the wave reached
 * @property {number} seconds how long the run took
 */

/**
 * @typedef {object} Recording how a run was played
 * @property {string} recording text that only the game's replay script can read
 * @property {string} version of the game that made it
 */

/**
 * @typedef {object} Request
 * @property {string} type a key of READERS
 * @property {number} rules
 * @property {string} [player] the player's id, which works as a password: only its hash may be kept
 * @property {Run} [run] only in a post
 * @property {Recording} [recorded] only in a post under rules that need one
 * @property {string} [letters] only in a change of letters
 */

/** @type {Record<string, (message: object) => Partial<Request>>} the fields of each type of message */
const READERS = {
  list: ({ player }) => (player === undefined ? {} : { player: readPlayer(player) }),
  post: (message) => ({ player: readPlayer(message.player), run: readRun(message) }),
  letters: ({ player, letters }) => ({ player: readPlayer(player), letters: readLetters(letters) }),
  remove: ({ player }) => ({ player: readPlayer(player) }),
};

/**
 * @param {string | ArrayBuffer} message
 * @param {import("./games.js").Game} game
 * @returns {Request}
 * @throws {Refusal} with the reason, one word
 */
export function readRequest(message, game) {
  if (typeof message !== "string") throw new Refusal("malformed");
  // How long it can be depends on what is in it
  const isLong = isLongerThan(message, MAX_BYTES);
  if (isLong && (!game.replays || isLongerThan(message, MAX_BYTES_WITH_RECORDING))) throw new Refusal("too-long");

  let request;
  try {
    request = JSON.parse(message);
  } catch {
    throw new Refusal(isLong ? "too-long" : "malformed");
  }
  const type = request?.type;
  const isRecorded = type === "post" && needsRecording(game, request.rules);
  if (isLong && !(isRecorded && request.recording)) throw new Refusal("too-long");
  if (typeof type !== "string" || !Object.hasOwn(READERS, type)) throw new Refusal("malformed");

  const { rules } = request;
  if (!isCount(rules) || rules > game.rules) throw new Refusal("rules");
  return { type, rules, ...READERS[type](request), ...(isRecorded && { recorded: readRecording(request) }) };
}

/** @param {string} text whose bytes are never fewer than its length, so only short ones are encoded */
function isLongerThan(text, bytes) {
  return text.length > bytes || new TextEncoder().encode(text).length > bytes;
}

/** Whether a value is a whole number from 1 up. */
function isCount(value) {
  return Number.isSafeInteger(value) && value >= 1;
}

function readPlayer(player) {
  if (typeof player !== "string" || !/^[0-9a-f]{32}$/.test(player)) throw new Refusal("player");
  return player;
}

function readLetters(letters) {
  if (typeof letters !== "string" || !/^[A-Z]{3}$/.test(letters)) throw new Refusal("letters");
  return letters;
}

/** @returns {Run} */
function readRun({ letters, score, start_wave: startWave, wave, seconds }) {
  readLetters(letters);
  if (!isCount(score)) throw new Refusal("score");
  if (!isCount(startWave) || !isCount(wave) || wave < startWave) throw new Refusal("wave");
  if (!Number.isFinite(seconds) || seconds < 0) throw new Refusal("seconds");
  return { letters, score, startWave, wave, seconds };
}

/** @returns {Recording} */
function readRecording({ recording, version }) {
  if (typeof recording !== "string" || recording === "") throw new Refusal("recording");
  if (typeof version !== "string") throw new Refusal("version");
  return { recording, version };
}

/**
 * @param {{ letters: string, score: number }[]} entries best first
 * @param {{ rank: number, score: number }} [own] the place of the player who asked
 * @param {number} [flagged] their score that waits for the maintainer
 * @param {boolean} [removed] whether it answers a removal
 */
export function listAnswer(entries, own, flagged, removed = false) {
  const lines = ["list", ...entries.map(({ letters, score }, i) => `entry\t${i + 1}\t${letters}\t${score}`)];
  if (own) lines.push(`own\t${own.rank}\t${own.score}`);
  if (flagged !== undefined) lines.push(`flagged\t${flagged}`);
  if (removed) lines.push("removed");
  return lines.join("\n");
}

/** @param {string} reason */
export function refusedAnswer(reason) {
  return `refused\t${reason}`;
}
