/** The maintainer's command to look after a game's scores. USAGE says what it can do. */
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { REFERENCE } from "../src/admin.js";
import { connect, Problem } from "./client.js";

const USAGE = `npm run scores -- list                  the scores, best first
npm run scores -- delete <reference>    delete a player's entry from the list
npm run scores -- flagged               the scores past the game's limits, which aren't in the list
npm run scores -- accept <reference>    put a player's flagged score in the list
npm run scores -- reject <reference>    delete a player's flagged score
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

  async accept(ask, reference) {
    const { letters, score } = await settle(ask, "accept", reference);
    return `Accepted ${letters} ${score}`;
  },

  async reject(ask, reference) {
    const { letters, score } = await settle(ask, "reject", reference);
    return `Rejected ${letters} ${score}`;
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

/** @returns {Promise<{ letters: string, score: number }>} the flagged score that was accepted or rejected */
async function settle(ask, action, reference) {
  const entry = await ask({ action, reference });
  if (!entry) throw new Problem(`${reference} has no flagged score under these rules`);
  return entry;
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
  const { options, action, reference } = readArgs(args);
  const askGame = connect(options).about(options.game);
  const rules = options.rules && Number(options.rules);
  const ask = (fields) => askGame({ ...fields, rules });
  return Object.hasOwn(WITHOUT_REFERENCE, action)
    ? WITHOUT_REFERENCE[action](ask)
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
  const [action, reference] = positionals;
  const wellFormed = Object.hasOwn(WITHOUT_REFERENCE, action ?? "")
    ? positionals.length === 1
    : Object.hasOwn(WITH_REFERENCE, action ?? "") && positionals.length === 2 && REFERENCE.test(reference);
  const twoServers = options.online && options.server !== undefined;
  if (!wellFormed || twoServers || !/^([1-9]\d*)?$/.test(options.rules ?? "")) throw new Problem(USAGE);
  return { options, action, reference };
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
