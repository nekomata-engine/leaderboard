import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { runScores } from "./server.js";

const ONLINE_KEY = fileURLToPath(new URL("../bin/online-key.js", import.meta.url));

let home, keyFile;
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "leaderboard-"));
  keyFile = join(home, ".config", "nekomata-leaderboard", "admin-key");
});
afterEach(() => rm(home, { recursive: true }));

/** Runs the command with a stand-in for wrangler, which writes down what it gets and ends with a code. */
async function makeKey(wranglerCode) {
  await writeFile(join(home, "wrangler"), `#!/bin/sh\necho "$@" > "$HOME/args"\ncat > "$HOME/given"\nexit ${wranglerCode}\n`, { mode: 0o755 });
  const env = { HOME: home, PATH: [home, "/usr/bin", "/bin"].join(delimiter) };
  return new Promise((resolve) => {
    execFile(process.execPath, [ONLINE_KEY], { env }, (error, out, err) => resolve({ code: error?.code ?? 0, out, err }));
  });
}

test("the server gets a new key, and only this user can read the copy", async () => {
  const { code, out, err } = await makeKey(0);
  assert.equal(code, 0, err);
  const key = (await readFile(keyFile, "utf8")).trim();
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal(await readFile(join(home, "given"), "utf8"), key);
  assert.equal(await readFile(join(home, "args"), "utf8"), "secret put ADMIN_KEY\n", "the key isn't an argument");
  assert.equal((await stat(keyFile)).mode & 0o777, 0o600);
  assert.ok(!(out + err).includes(key), "it isn't printed");

  await makeKey(0);
  assert.notEqual((await readFile(keyFile, "utf8")).trim(), key, "each run makes another one");
});

test("when the server doesn't take the new key, the saved one stays", async () => {
  await makeKey(0);
  const saved = await readFile(keyFile, "utf8");
  const { code, err } = await makeKey(1);
  assert.equal(code, 1);
  assert.match(err, /wrangler login/);
  assert.equal(await readFile(keyFile, "utf8"), saved);
});

test("the saved key is for the online server only", async () => {
  await mkdir(dirname(keyFile), { recursive: true });
  await writeFile(keyFile, "saved\n");
  for (const server of ["https://127.0.0.1:1", "http://127.0.0.1:1", "https://leaderboard.nekomata-engine.workers.dev:444"]) {
    const { code, err } = await runScores(["list", "--server", server], { HOME: home });
    assert.equal(code, 1, server);
    assert.match(err, /There is no key/, server);
  }
});

test("without a saved key, --online says how to make one", async () => {
  const { code, err } = await runScores(["list", "--online"], { HOME: home });
  assert.equal(code, 1);
  assert.match(err, /npm run online-key/);
});
