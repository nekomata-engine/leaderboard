/** Makes a new key for the online server, gives it to the server and keeps it on this machine. */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { KEY_FILE, saveOnlineKey } from "./online.js";

const key = randomBytes(32).toString("hex");
// npm puts wrangler on the PATH. It reads the key from its input, so the key is in no list of processes.
const { status } = spawnSync("wrangler secret put ADMIN_KEY", {
  shell: true,
  input: key,
  stdio: ["pipe", "inherit", "inherit"],
});
if (status === 0) {
  saveOnlineKey(key);
  console.log(`The server has a new key, and the old one stopped working. This machine keeps it in ${KEY_FILE}`);
} else {
  console.error("Cloudflare didn't take the key, so nothing is saved. If you aren't logged in, run: npx wrangler login");
  process.exitCode = 1;
}
