/** The daily job's second step: plays each recording again. It has no key and talks to no server. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { WAITING_FILE } from "./collect.js";
import { downloadEngine, downloadGame } from "./downloads.js";
import { runInSandbox } from "./sandbox.js";

/**
 * @typedef {object} Result of a replay
 * @property {"same" | "mismatch" | "untried"} outcome
 * @property {string} [why] in this program's words, with no more of what the game printed than numbers
 *
 * @typedef {Record<string, Result>} Results by the name of the recording's file
 */

export const RESULTS_FILE = "results.json";

/** Ten minutes of a game took 6 seconds. */
const SECONDS = 120;

/** How long all of them can take. The job needs some time left to deal with the results. */
const SECONDS_IN_ALL = 90 * 60;

/** Durations can lose their last digits on the way. */
const SAME_SECONDS = 0.001;

const PROBE = fileURLToPath(new URL("probe", import.meta.url));

/** Why a replay couldn't be tried, which says nothing about the score. */
class Untried extends Error {}

/**
 * Plays the recordings that `collect` wrote, and writes a result for each to the job's folder,
 * as soon as there is one.
 *
 * @param {Record<string, import("../src/games.js").Game>} games
 * @param {string} folder
 * @param {object} [options]
 * @param {string} [options.host] where the games' repositories are
 * @param {number} [options.seconds] how long each replay can take
 * @param {number} [options.secondsInAll] when they are over, the rest isn't tried
 */
export async function replay(games, folder, { host = "https://github.com", seconds = SECONDS, secondsInAll = SECONDS_IN_ALL } = {}) {
  const end = Date.now() + secondsInAll * 1000;
  /** @type {import("./collect.js").Waiting[]} */
  const waiting = JSON.parse(readFileSync(join(folder, WAITING_FILE), "utf8"));
  const downloads = join(folder, "downloads");
  mkdirSync(downloads, { recursive: true });

  const engineFor = once(async (version) => {
    const engine = await downloadEngine(version, join(downloads, `engine-${version}`));
    await checkMachine(engine, seconds);
    return engine;
  });
  const gameAt = once(async (repository, commit) => {
    const game = join(downloads, `game-${commit}`);
    await downloadGame(`${host}/${repository}`, commit, game);
    return game;
  });

  /** @type {Results} */
  const results = {};
  for (const entry of waiting) {
    try {
      if (Date.now() > end) throw new Untried("no time was left");
      const version = games[entry.game].replays.versions[entry.version];
      if (!version) throw new Untried(`the game's settings have no version ${entry.version} any more`);
      const [engine, game] = [
        await tried(engineFor(version.engine), `no Nekomata ${version.engine}`),
        await tried(gameAt(version.repository, version.commit), `no ${version.repository} at ${version.commit}`),
      ];
      const { script } = version;
      if (!existsSync(join(game, script))) throw new Untried(`${version.repository} has no ${script} at ${version.commit}`);
      const recording = join(folder, entry.file);
      results[entry.file] = compare(entry, await runTwice({ engine, game, script, recording, seconds }));
    } catch (error) {
      if (!(error instanceof Untried)) throw error;
      results[entry.file] = { outcome: "untried", why: error.message };
    }
    writeFileSync(join(folder, RESULTS_FILE), JSON.stringify(results));
  }
}

/**
 * Runs a replay, and once more if it doesn't end well: a machine that was too busy for a moment
 * must not cost anyone their score.
 *
 * @param {Parameters<typeof runInSandbox>[0]} run
 * @throws {Untried} when it's the machine that has a problem
 */
async function runTwice(run) {
  const first = await runInSandbox(run);
  if (first.ended === "well") return first;
  await tried(checkMachine(run.engine, run.seconds), "the machine has a problem");
  return runInSandbox(run);
}

/** Fails unless a script that only prints a result can do so. Its failure would look like a wrong score. */
async function checkMachine(engine, seconds) {
  const script = "replay.lua";
  const { out } = await runInSandbox({ engine, game: PROBE, script, recording: join(PROBE, script), seconds });
  if (readResults(out).length !== 1) throw new Error("Nekomata doesn't run in the sandbox");
}

/** Runs `get` once for the same arguments, and gives its first answer or error again. */
function once(get) {
  const got = new Map();
  return (...args) => {
    const key = args.join(" ");
    if (!got.has(key)) got.set(key, get(...args));
    return got.get(key);
  };
}

/**
 * @template T
 * @param {Promise<T>} step that comes before a replay
 * @param {string} problem
 * @returns {Promise<T>}
 */
async function tried(step, problem) {
  try {
    return await step;
  } catch (error) {
    throw new Untried(`${problem}: ${(error.stderr?.trim() || error.message).split("\n").at(-1)}`);
  }
}

/** @returns {Result} */
function compare(entry, { ended, out }) {
  const mismatch = (why) => ({ outcome: "mismatch", why });
  if (ended === "too late") return mismatch("the replay took too long");
  if (ended === "failed") return mismatch("the replay failed");
  const results = readResults(out);
  if (results.length !== 1) return mismatch(`the replay gave ${results.length} results`);
  const [{ score, startWave, wave, seconds }] = results;
  const isSame =
    score === entry.score && startWave === entry.startWave && wave === entry.wave &&
    Math.abs(seconds - entry.seconds) < SAME_SECONDS;
  if (isSame) return { outcome: "same" };
  const inWords = (run) => `score ${run.score}, waves ${run.startWave} to ${run.wave}, ${run.seconds} seconds`;
  return mismatch(`posted ${inWords(entry)}; replayed ${inWords(results[0])}`);
}

/** @returns {{ score: number, startWave: number, wave: number, seconds: number }[]} */
function readResults(out) {
  return [...out.matchAll(/^replayed\t(\S+)\t(\S+)\t(\S+)\t(\S+)$/gm)].map(([, ...fields]) => {
    const [score, startWave, wave, seconds] = fields.map(Number);
    return { score, startWave, wave, seconds };
  });
}
