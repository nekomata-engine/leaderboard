/** Asks the server what only the maintainer can, for the commands in this folder. */
import { readFileSync } from "node:fs";
import { request as requestHttp, Agent } from "node:http";
import { request as requestHttps } from "node:https";
import { parseEnv } from "node:util";
import { ADMIN_PATH } from "../src/admin.js";
import { ONLINE, readOnlineKey } from "./online.js";

const THIS_MACHINE = ["localhost", "127.0.0.1", "[::1]"];

/** Something to tell the maintainer without a stack trace. */
export class Problem extends Error {}

/**
 * @typedef {(fields: Partial<import("../src/admin.js").Fields>) => Promise<any>} Ask gives the server's answer
 */

/**
 * Finds the server that the options name, and its key.
 *
 * @param {{ online?: boolean, server?: string }} options the server on this machine without either
 * @returns {{ about: (game: string) => Ask }}
 */
export function connect({ online, server }) {
  const url = readAddress(online ? ONLINE : (server ?? "http://localhost:8787"));
  const key = readKey(url);
  return {
    about: (game) => async (fields) => {
      const { status, body } = await post(new URL(ADMIN_PATH + game, url), key, JSON.stringify(fields));
      if (status === 200) return JSON.parse(body);
      if (status === 401) throw new Problem(`${url.origin} refused the key: it's another one, or the server has none`);
      if (status === 404) throw new Problem(`${url.origin} doesn't keep scores for ${game}`);
      throw new Problem(`${url.origin} answered with status ${status}`);
    },
  };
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
