import { unstable_startWorker } from "wrangler";

// Wrangler would ask a Cloudflare server where this machine is
process.env.CLOUDFLARE_CF_FETCH_ENABLED = "false";

export const GAME = "com.kc00l.obsi";
export const RULES = 2;

/** @param {string} name of a made-up player, whose id follows from it */
export const playerId = (name) => Buffer.from(name.padEnd(16, "-")).toString("hex");

/**
 * What a game sends to post a run's score.
 *
 * @param {string} name of a made-up player
 * @param {object} fields only the ones that matter to the test
 */
export const postOf = (name, fields) => ({
  type: "post", rules: RULES, player: playerId(name), letters: "AAA", score: 1, start_wave: 1, wave: 1, seconds: 60,
  ...fields,
});

/**
 * Starts the server in Cloudflare's local runtime, with empty lists.
 *
 * @param {{ idleSeconds?: number, keepLog?: boolean }} [options] `keepLog` makes `log()` return what the server logs
 */
export async function startServer({ idleSeconds = 30, keepLog = false } = {}) {
  const log = keepLog ? captureOutput() : undefined;
  const worker = await unstable_startWorker({
    config: "wrangler.jsonc",
    entrypoint: "dev/worker.js",
    bindings: { IDLE_SECONDS: { type: "json", value: idleSeconds } },
    dev: { server: { port: 0 }, inspector: false, persist: false, logLevel: keepLog ? "log" : "error", watch: false },
  });
  const url = await worker.url;

  return {
    stop: () => worker.dispose(),

    log: () => log.join(""),

    connect: (path = GAME) => connect(new URL(path, url)),

    /** @param {object[]} entries only the fields that matter to the test */
    async fill(entries) {
      const whole = entries.map((entry, i) => ({
        player: `player-${i}`, rules: RULES, letters: "AAA", score: 1, startWave: 1, wave: 1, seconds: 60, date: i,
        ...entry,
      }));
      const response = await fetch(new URL(`dev/entries/${GAME}`, url), { method: "POST", body: JSON.stringify(whole) });
      if (!response.ok) throw new Error(`filling the list: ${response.status}`);
    },

    /** @returns {Promise<object[]>} everything the server keeps */
    entries: async () => (await fetch(new URL(`dev/entries/${GAME}`, url))).json(),

    get: (path) => fetch(new URL(path, url)),
  };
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
async function connect(url) {
  url.protocol = "ws:";
  const socket = new WebSocket(url);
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
