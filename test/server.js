import { unstable_startWorker } from "wrangler";

// Wrangler would ask a Cloudflare server where this machine is
process.env.CLOUDFLARE_CF_FETCH_ENABLED = "false";

export const GAME = "com.kc00l.obsi";
export const RULES = 2;

/** Starts the server in Cloudflare's local runtime, with empty lists. */
export async function startServer({ idleSeconds = 30 } = {}) {
  const worker = await unstable_startWorker({
    config: "wrangler.jsonc",
    entrypoint: "dev/worker.js",
    bindings: { IDLE_SECONDS: { type: "json", value: idleSeconds } },
    dev: { server: { port: 0 }, inspector: false, persist: false, logLevel: "error", watch: false },
  });
  const url = await worker.url;

  return {
    stop: () => worker.dispose(),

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

    get: (path) => fetch(new URL(path, url)),
  };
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
