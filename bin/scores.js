/** The maintainer's command to look after a game's scores. USAGE says what it can do. */
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { REFERENCE } from "../src/admin.js";
import { connect, Problem } from "./client.js";

const USAGE = `npm run scores -- list                  the scores, best first
npm run scores -- delete <reference>    delete a player's entry from the list
npm run scores -- flagged               the scores past the game's limits, which aren't in the list
npm run scores -- accept <reference> <score>    put this flagged score of a player in the list
npm run scores -- reject <reference> <score>    delete it
npm run scores -- block <reference>     delete all of a player's entries and refuse their scores
npm run scores -- unblock <reference>   accept their scores again
npm run scores -- blocked               who is blocked
npm run scores -- clear                 delete all the scores in the list, after asking

--online             the online server, not the one on this machine
--server <address>   another server
--game <game id>     com.kc00l.obsi unless you say otherwise
--rules <number>     under these rules, not the current ones

The key comes from the environment variable ADMIN_KEY. Without it, the one for the server
on this machine comes from the file .dev.vars, and the one for the online server is the
one that npm run online-key saved.`;

const OPTIONS = {
  game: { type: "string", default: "com.kc00l.obsi" },
  rules: { type: "string" },
  online: { type: "boolean" },
  server: { type: "string" },
};

const ENTRY_COLUMNS = {
  RANK: (entry) => entry.rank,
  LETTERS: (entry) => entry.letters,
  SCORE: (entry) => entry.score,
  "START WAVE": (entry) => entry.startWave,
  "WAVE REACHED": (entry) => entry.wave,
  SECONDS: (entry) => Math.round(entry.seconds),
  "DATE (UTC)": (entry) => minute(entry.date),
  REFERENCE: (entry) => entry.reference,
};

const { RANK, LETTERS, SCORE, ...DETAILS } = ENTRY_COLUMNS;
const FLAGGED_COLUMNS = { LETTERS, SCORE, LIMIT: (entry) => entry.passed, ...DETAILS };

const BLOCK_COLUMNS = {
  REFERENCE: (block) => block.reference,
  LETTERS: (block) => block.letters ?? "-",
  SCORE: (block) => block.score ?? "-",
  "BLOCKED (UTC)": (block) => minute(block.date),
};

/**
 * What the command does: each asks the server and returns what to print.
 *
 * @typedef {import("./client.js").Ask} Ask
 * @type {Record<string, (ask: Ask) => Promise<string>>}
 */
const WITHOUT_REFERENCE = {
  async list(ask) {
    const entries = await ask({ action: "list" });
    const hasRecordings = entries.some(({ state }) => state !== "no recording");
    return table(hasRecordings ? { ...ENTRY_COLUMNS, REPLAY: (entry) => entry.state } : ENTRY_COLUMNS, entries);
  },
  flagged: async (ask) => table(FLAGGED_COLUMNS, await ask({ action: "flagged" })),
  blocked: async (ask) => table(BLOCK_COLUMNS, await ask({ action: "blocked" })),

  async clear(ask) {
    const entries = await ask({ action: "list" });
    if (entries.length === 0) return "The list is empty already";
    console.log(table(ENTRY_COLUMNS, entries));
    const answer = await question(`\nThis can't be undone. Type "clear" to delete all ${entries.length}: `);
    if (answer !== "clear") throw new Problem("Nothing is deleted");
    let deleted = 0;
    for (const { reference } of entries) if (await ask({ action: "delete", reference })) deleted++;
    return `Deleted ${deleted}`;
  },
};

/** @type {Record<string, (ask: Ask, reference: string) => Promise<string>>} */
const WITH_REFERENCE = {
  async delete(ask, reference) {
    const entry = await ask({ action: "delete", reference });
    if (!entry) throw new Problem(`${reference} has no entry in this list`);
    return `Deleted ${entry.letters} ${entry.score} (rules version ${entry.rules})`;
  },

  async block(ask, reference) {
    const { letters, score, entries } = await ask({ action: "block", reference });
    if (entries === 0) return `Blocked ${reference}, who has no entry now`;
    const older = entries > 1 ? ` and ${entries - 1} more under older rules` : "";
    return `Blocked ${reference} and deleted ${letters} ${score}${older}`;
  },

  async unblock(ask, reference) {
    if (!(await ask({ action: "unblock", reference }))) throw new Problem(`${reference} isn't blocked`);
    return `${reference} can send scores again`;
  },
};

/**
 * For one flagged score. The maintainer types which, because the player can replace it with another meanwhile.
 *
 * @type {Record<string, (ask: Ask, reference: string, score: number) => Promise<string>>}
 */
const WITH_SCORE = {
  async accept(ask, reference, score) {
    const { letters, listed } = await settle(ask, "accept", reference, score);
    return listed ? `Accepted ${letters} ${score}` : `${letters} has a better score in the list, so ${score} is only deleted`;
  },

  async reject(ask, reference, score) {
    const { letters } = await settle(ask, "reject", reference, score);
    return `Rejected ${letters} ${score}`;
  },
};

async function settle(ask, action, reference, score) {
  const entry = (await ask({ action: "flagged" })).find((flagged) => flagged.reference === reference && flagged.score === score);
  const settled = entry && (await ask({ action, reference, entry: { score, date: entry.date } }));
  if (!settled) throw new Problem(`${reference} has no flagged score of ${score} in this list`);
  return settled;
}

try {
  console.log(await run(process.argv.slice(2)));
} catch (error) {
  if (!(error instanceof Problem)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}

/** @param {string[]} args */
async function run(args) {
  const { options, action, reference, score } = readArgs(args);
  const askGame = connect(options).about(options.game);
  const rules = options.rules && Number(options.rules);
  const ask = (fields) => askGame({ ...fields, rules });
  if (Object.hasOwn(WITHOUT_REFERENCE, action)) return WITHOUT_REFERENCE[action](ask);
  return Object.hasOwn(WITH_SCORE, action)
    ? WITH_SCORE[action](ask, reference, Number(score))
    : WITH_REFERENCE[action](ask, reference);
}

function readArgs(args) {
  let parsed;
  try {
    parsed = parseArgs({ args, options: OPTIONS, allowPositionals: true });
  } catch (error) {
    throw new Problem(`${error.message}\n\n${USAGE}`);
  }
  const { values: options, positionals } = parsed;
  const [action, reference, score] = positionals;
  const has = (actions, count) => Object.hasOwn(actions, action ?? "") && positionals.length === count;
  const wellFormed = has(WITHOUT_REFERENCE, 1)
    || (has(WITH_REFERENCE, 2) && REFERENCE.test(reference))
    || (has(WITH_SCORE, 3) && REFERENCE.test(reference) && /^[1-9]\d*$/.test(score));
  const twoServers = options.online && options.server !== undefined;
  if (!wellFormed || twoServers || !/^([1-9]\d*)?$/.test(options.rules ?? "")) throw new Problem(USAGE);
  return { options, action, reference, score };
}

/** @returns {Promise<string>} what was typed, or nothing when the input ends without an answer */
function question(text) {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    terminal.once("close", () => resolve(""));
    terminal.question(text, (answer) => {
      resolve(answer.trim());
      terminal.close();
    });
  });
}

/** @param {number} date in milliseconds since 1970 */
function minute(date) {
  return new Date(date).toISOString().slice(0, 16).replace("T", " ");
}

/**
 * @template Row
 * @param {Record<string, (row: Row) => unknown>} columns
 * @param {Row[]} rows
 */
function table(columns, rows) {
  const lines = [Object.keys(columns), ...rows.map((row) => Object.values(columns).map((read) => String(read(row))))];
  const widths = lines[0].map((_, i) => Math.max(...lines.map((line) => line[i].length)));
  return lines.map((line) => line.map((cell, i) => cell.padEnd(widths[i])).join("  ").trimEnd()).join("\n");
}
