/** The maintainer's command to look after a game's scores. USAGE says what it can do. */
import { readFileSync } from "node:fs";
import { request as requestHttp, Agent } from "node:http";
import { request as requestHttps } from "node:https";
import { createInterface } from "node:readline";
import { parseArgs, parseEnv } from "node:util";
import { ADMIN_PATH, REFERENCE } from "../src/admin.js";
import { ONLINE, readOnlineKey } from "./online.js";

const USAGE = `npm run scores -- list                  the scores, best first
npm run scores -- delete <reference>    delete a player's entry from the list
npm run scores -- block <reference>     delete all of a player's entries and refuse their scores
npm run scores -- unblock <reference>   accept their scores again
npm run scores -- blocked               who is blocked
npm run scores -- clear                 delete all the scores in the list, after asking

--online             the online server, not the one on this machine
--server <address>   another server
--game <game id>     com.kc00l.obsi unless you say otherwise
--rules <number>     list, delete or clear under these rules, not the current ones

The key comes from the environment variable ADMIN_KEY. Without it, the one for the server
on this machine comes from the file .dev.vars, and the one for the online server is the
one that npm run online-key saved.`;

const OPTIONS = {
  game: { type: "string", default: "com.kc00l.obsi" },
  rules: { type: "string" },
  online: { type: "boolean" },
  server: { type: "string" },
};

const THIS_MACHINE = ["localhost", "127.0.0.1", "[::1]"];

/** Something to tell the maintainer without a stack trace. */
class Problem extends Error {}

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

const BLOCK_COLUMNS = {
  REFERENCE: (block) => block.reference,
  LETTERS: (block) => block.letters ?? "-",
  SCORE: (block) => block.score ?? "-",
  "BLOCKED (UTC)": (block) => minute(block.date),
};

/**
 * What the command does: each asks the server and returns what to print.
 *
 * @typedef {(fields: object) => Promise<any>} Ask
 * @type {Record<string, (ask: Ask) => Promise<string>>}
 */
const WITHOUT_REFERENCE = {
  list: async (ask) => table(ENTRY_COLUMNS, await ask({ action: "list" })),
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
  const url = readAddress(options.online ? ONLINE : (options.server ?? "http://localhost:8787"));
  const key = readKey(url);
  const rules = options.rules && Number(options.rules);
  url.pathname = ADMIN_PATH + options.game;

  const ask = async (fields) => {
    const { status, body } = await post(url, key, JSON.stringify({ ...fields, rules }));
    if (status === 200) return JSON.parse(body);
    if (status === 401) throw new Problem(`${url.origin} refused the key: it's another one, or the server has none`);
    if (status === 404) throw new Problem(`${url.origin} doesn't keep scores for ${options.game}`);
    throw new Problem(`${url.origin} answered with status ${status}`);
  };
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

/** @returns {URL} one that the key can be sent to: encrypted, or on this machine */
function readAddress(server) {
  const url = URL.parse(server);
  if (url?.protocol === "https:" || (url?.protocol === "http:" && THIS_MACHINE.includes(url.hostname))) return url;
  throw new Problem(`${server} must start with https://, or the key could be read on its way. Only localhost can do without.`);
}

/** @param {URL} url */
function readKey(url) {
  let key = process.env.ADMIN_KEY;
  if (!key && url.protocol === "http:") {
    try {
      key = parseEnv(readFileSync(".dev.vars", "utf8")).ADMIN_KEY;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  // Only for that server: another one would learn the key
  if (!key && url.origin === ONLINE) key = readOnlineKey();
  if (!key) {
    const hint = url.origin === ONLINE ? "run npm run online-key" : "set ADMIN_KEY as the README says";
    throw new Problem(`There is no key: ${hint}`);
  }
  return key;
}

/**
 * Sends the key and a request. Not with `fetch`, which can follow a redirect or
 * send what is meant for this machine through a proxy, unencrypted.
 *
 * @returns {Promise<{ status: number, body: string }>}
 */
function post(url, key, body) {
  const [request, agent] = url.protocol === "https:" ? [requestHttps] : [requestHttp, new Agent()];
  // Cloudflare may refuse a client that doesn't say what it is
  const headers = { Authorization: `Bearer ${key}`, "User-Agent": "leaderboard-scores/1.0" };
  return new Promise((resolve, reject) => {
    const sent = request(url, { method: "POST", agent, headers }, async (response) => {
      try {
        let text = "";
        for await (const chunk of response.setEncoding("utf8")) text += chunk;
        resolve({ status: response.statusCode, body: text });
      } catch (error) {
        reject(error);
      }
    });
    sent.on("error", reject).end(body);
  }).catch((error) => {
    const hint = url.protocol === "http:" ? " Is the server running (npm start)?" : "";
    throw new Problem(`Can't reach ${url.origin}: ${error.message || error.code}.${hint}`);
  });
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
