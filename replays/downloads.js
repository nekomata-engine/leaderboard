/** Gets what a replay needs: a released engine, and a game at an exact commit. */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

const RELEASES = "https://github.com/nekomata-engine/nekomata/releases/download";

// curl rather than fetch: it uses the machine's proxy settings
const download = (url, file) => run("curl", ["-fsSL", "--retry", "3", "-o", file, url]);

/**
 * Downloads a release of Nekomata for Linux on x64, and checks its SHA-256.
 *
 * @param {string} version such as "4.2.0"
 * @param {string} folder a new one
 * @returns {Promise<string>} the binary
 */
export async function downloadEngine(version, folder) {
  const name = `nekomata-${version}-linux-x86_64.tar.gz`;
  const url = `${RELEASES}/v${version}/${name}`;
  mkdirSync(folder, { recursive: true });
  const archive = join(folder, name);
  await Promise.all([download(url, archive), download(`${url}.sha256`, `${archive}.sha256`)]);
  const expected = readFileSync(`${archive}.sha256`, "utf8").trim().split(/\s+/)[0];
  const actual = createHash("sha256").update(readFileSync(archive)).digest("hex");
  if (actual !== expected) throw new Error(`the SHA-256 of ${name} is ${actual}, not ${expected}`);
  await run("tar", ["-xf", archive, "-C", folder]);
  return join(folder, "nekomata");
}

/**
 * Downloads a game's files, without its submodules.
 *
 * @param {string} url of a git repository
 * @param {string} commit its full SHA, which git checks the files against
 * @param {string} folder a new one
 */
export async function downloadGame(url, commit, folder) {
  mkdirSync(folder, { recursive: true });
  // Nobody is there to type a password, which GitHub asks for when a repository doesn't exist
  const git = (...args) => run("git", ["-C", folder, ...args], { env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  await git("init", "--quiet");
  await git("fetch", "--quiet", "--depth", "1", url, commit);
  await git("-c", "advice.detachedHead=false", "checkout", "--quiet", "FETCH_HEAD");
}
