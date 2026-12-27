/** The online server, and the maintainer's key for it on this machine. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const ONLINE = "https://leaderboard.nekomata-engine.workers.dev";

/** In the user's own folder, so that it can't be committed. */
export const KEY_FILE = join(homedir(), ".config", "nekomata-leaderboard", "admin-key");

/** @returns {string | undefined} nothing when `npm run online-key` wasn't run on this machine */
export function readOnlineKey() {
  try {
    return readFileSync(KEY_FILE, "utf8").trim();
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

/** @param {string} key */
export function saveOnlineKey(key) {
  mkdirSync(dirname(KEY_FILE), { recursive: true, mode: 0o700 });
  writeFileSync(KEY_FILE, `${key}\n`, { mode: 0o600 });
}
