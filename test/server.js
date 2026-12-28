import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { unstable_startWorker } from "wrangler";

// Wrangler would ask a Cloudflare server where this machine is
process.env.CLOUDFLARE_CF_FETCH_ENABLED = "false";

export const GAME = "com.kc00l.obsi";
export const RULES = 2;

/** A made-up key, for the servers that the tests start. */
export const ADMIN_KEY = "made-up-key-for-the-tests-0123456789";

const SCORES = fileURLToPath(new URL("../bin/scores.js", import.meta.url));

/** @param {string} name of a made-up player, whose id follows from it */
export const playerId = (name) => Buffer.from(name.padEnd(16, "-")).toString("hex");

/**
 * What a game sends to post a run's score.
 *
 * @param {string} name of a made-up player
 * @param {object} fields only the ones that matter to the test
 */
export const postOf = (name, fields) => ({
  type: "post", rules: RULES, player: playerId(name), letters: "AAA", score: 1, start_wave: 1, wave: 10, seconds: 600,
  ...fields,
});

/**
 * Starts the server in Cloudflare's local runtime, with empty lists.
 *
 * @param {object} [options]
 * @param {number} [options.idleSeconds]
 * @param {boolean} [options.keepLog] makes `log()` return what the server logs
 * @param {string} [options.adminKey] the server has none without it
 * @param {string} [options.folder] where to keep the scores, so that another server can go on with them
 * @param {number} [options.playerLimit] without it, tests can send as often as they like
 * @param {number} [options.addressLimit]
 * @param {number} [options.addressDayLimit]
 * @param {number} [options.connectionLimit]
 */
export async function startServer({
  idleSeconds = 30, keepLog = false, adminKey, folder, playerLimit = 1e6, addressLimit = 1e6,
  addressDayLimit = 1e6, connectionLimit = 1e6,
} = {}) {
  const log = keepLog ? captureOutput() : undefined;
  const worker = await unstable_startWorker({
    config: "wrangler.jsonc",
    entrypoint: "dev/worker.js",
    // A file that does not exist, or wrangler reads the key in .dev.vars. An empty list does not stop it.
    envFiles: ["test/none.env"],
    bindings: {
      IDLE_SECONDS: { type: "json", value: idleSeconds },
      PLAYER_LIMIT: { type: "json", value: playerLimit },
      ADDRESS_LIMIT: { type: "json", value: addressLimit },
      ADDRESS_DAY_LIMIT: { type: "json", value: addressDayLimit },
      CONNECTION_LIMIT: { type: "json", value: connectionLimit },
      ...(adminKey !== undefined && { ADMIN_KEY: { type: "secret_text", value: adminKey } }),
    },
    dev: { server: { port: 0 }, inspector: false, persist: folder ?? false, logLevel: keepLog ? "log" : "error", watch: false },
  });
  const url = await worker.url;

  return {
    stop: () => worker.dispose(),

    log: () => log.join(""),

    /** @param {string} [address] the internet address that the connection seems to come from */
    connect: (path = GAME, address = undefined) => connect(new URL(path, url), address),

    /** @param {object[]} entries only the fields that matter to the test */
    async fill(entries, game = GAME) {
      const whole = entries.map((entry, i) => ({
        player: `player-${i}`, rules: RULES, letters: "AAA", score: 1, startWave: 1, wave: 1, seconds: 60, date: i,
        ...entry,
      }));
      const response = await fetch(new URL(`dev/entries/${game}`, url), { method: "POST", body: JSON.stringify(whole) });
      if (!response.ok) throw new Error(`filling the list: ${response.status}`);
    },

    /** @returns {Promise<object[]>} every entry, with all its fields */
    entries: async (game = GAME) => (await fetch(new URL(`dev/entries/${game}`, url))).json(),

    /** @returns {Promise<{ player: string, rules: number, version: string, recording: string }[]>} every recording that is kept */
    recordings: async (game = GAME) => (await fetch(new URL(`dev/recordings/${game}`, url))).json(),

    /** @returns {Promise<{ read: number, written: number }>} rows that the server used since the last time */
    usage: async () => (await fetch(new URL(`dev/usage/${GAME}`, url))).json(),

    /** @returns {Promise<Record<string, any[]>>} all that the server stores, by table */
    stored: async () => (await fetch(new URL(`dev/stored/${GAME}`, url))).json(),

    get: (path) => fetch(new URL(path, url)),

    /** Runs the maintainer's command on this server, with the right key. */
    scores: (...args) => runScores([...args, "--server", url.origin], { ADMIN_KEY: adminKey }),

    /** Runs its `clear`, and types an answer to its question. */
    clear: (typed, ...args) =>
      runScores(["clear", ...args, "--server", url.origin], { ADMIN_KEY: adminKey }, undefined, typed),

    origin: url.origin,
  };
}

/**
 * Runs the maintainer's command, away from this repository's `.dev.vars`.
 *
 * @param {string[]} args
 * @param {Record<string, string>} env all that the command gets
 * @param {string} [cwd]
 * @param {string} [typed] what it reads, which then ends
 * @returns {Promise<{ code: number, out: string, err: string }>}
 */
export function runScores(args, env = {}, cwd = tmpdir(), typed = "") {
  return new Promise((resolve) => {
    const command = execFile(process.execPath, [SCORES, ...args], { env, cwd }, (error, out, err) => {
      resolve({ code: error ? error.code : 0, out, err });
    });
    command.stdin.on("error", () => {}); // it can end before it reads
    command.stdin.end(typed);
  });
}

/** @returns {string[]} what this process prints from now on: wrangler prints the server's log here */
function captureOutput() {
  const printed = [];
  for (const stream of [process.stdout, process.stderr]) {
    const write = stream.write;
    stream.write = (chunk, ...rest) => {
      printed.push(String(chunk));
      return write.call(stream, chunk, ...rest);
    };
  }
  return printed;
}

/** @returns {Promise<{ ask, close, closed }>} rejects when the server refuses the connection */
async function connect(url, address) {
  url.protocol = "ws:";
  // Cloudflare sets this header itself online, whatever the client sends
  const socket = new WebSocket(url, { headers: address ? { "CF-Connecting-IP": address } : {} });
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error("connection refused"));
  });
  const closed = new Promise((resolve) => {
    socket.onclose = ({ code, reason, wasClean }) => resolve({ code, reason, wasClean });
  });
  return {
    closed,
    close: () => {
      socket.close(1000);
      return closed;
    },
    /** Sends a string or bytes as they are and anything else as JSON, and waits for the answer. */
    ask: (message) =>
      new Promise((resolve, reject) => {
        socket.onmessage = ({ data }) => resolve(data);
        closed.then(() => reject(new Error("closed without an answer")));
        const raw = typeof message === "string" || message instanceof Uint8Array;
        socket.send(raw ? message : JSON.stringify(message));
      }),
  };
}
