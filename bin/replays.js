/** The daily job that replays the best scores, in three steps. The README says how it works. */
import { appendFileSync, mkdirSync } from "node:fs";
import { parseArgs } from "node:util";
import { collect } from "../replays/collect.js";
import { replay } from "../replays/replay.js";
import { settle } from "../replays/settle.js";
import { GAMES } from "../src/games.js";
import { connect, Problem } from "./client.js";

const USAGE = `node bin/replays.js collect <folder>   get the scores to check, with their recordings
node bin/replays.js replay <folder>    play them again. It needs no key, only Linux on x64 and bubblewrap
node bin/replays.js settle <folder>    mark the right ones, and report or delete the others

--online             the online server, not the one on this machine
--server <address>   another server`;

const OPTIONS = { online: { type: "boolean" }, server: { type: "string" } };

const STEPS = {
  async collect(about, folder) {
    mkdirSync(folder, { recursive: true });
    const { waiting, notes } = await collect(GAMES, about, folder);
    notes.forEach(say);
    say(waiting.length === 0 ? "No score to check" : `Scores to check: ${waiting.length}`);
    writeTo(process.env.GITHUB_OUTPUT, `waiting=${waiting.length}`);
  },

  replay: (about, folder) => replay(GAMES, folder),

  async settle(about, folder) {
    const { untried } = await settle(GAMES, about, folder, say);
    if (untried > 0) throw new Problem(`${untried} couldn't be tried. The next run tries again`);
  },
};

try {
  const { step, folder, options } = readArgs(process.argv.slice(2));
  // Only once a game needs it: without one, the job works without a key
  let server;
  await STEPS[step]((game) => (server ??= connect(options)).about(game), folder);
} catch (error) {
  if (!(error instanceof Problem)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}

/** Prints a line, and puts it in the job's summary. */
function say(line) {
  console.log(line);
  writeTo(process.env.GITHUB_STEP_SUMMARY, `- ${line}`);
}

/** @param {string} [file] one that GitHub reads after the step. There is none elsewhere */
function writeTo(file, line) {
  if (file) appendFileSync(file, `${line}\n`);
}

function readArgs(args) {
  let parsed;
  try {
    parsed = parseArgs({ args, options: OPTIONS, allowPositionals: true });
  } catch (error) {
    throw new Problem(`${error.message}\n\n${USAGE}`);
  }
  const { values: options, positionals } = parsed;
  const [step, folder] = positionals;
  const twoServers = options.online && options.server !== undefined;
  if (positionals.length !== 2 || !Object.hasOwn(STEPS, step) || twoServers) throw new Problem(USAGE);
  return { step, folder, options };
}
