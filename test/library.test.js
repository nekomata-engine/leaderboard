/** The `leaderboard` library that games copy, in a released Nekomata, against this server. */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { GAME, RULES, startServer } from "./server.js";

const run = promisify(execFile);

const ENGINE = "4.2.0";
const ARCHIVE = `nekomata-${ENGINE}-linux-x86_64.tar.gz`;
const RELEASE = `https://github.com/nekomata-engine/nekomata/releases/download/v${ENGINE}/${ARCHIVE}`;
const LIBRARY =
  "https://raw.githubusercontent.com/nekomata-engine/nekomata/main/site/community/libraries/leaderboard/leaderboard.lua";

// curl rather than fetch: it uses the machine's proxy settings
const download = (url, file) => run("curl", ["-fsSL", "--retry", "3", "-o", file, url]);

/** Puts the released engine in a folder. */
async function downloadEngine(folder) {
  const archive = join(folder, ARCHIVE);
  await Promise.all([download(RELEASE, archive), download(`${RELEASE}.sha256`, `${archive}.sha256`)]);
  const expected = readFileSync(`${archive}.sha256`, "utf8").trim().split(/\s+/)[0];
  assert.equal(createHash("sha256").update(readFileSync(archive)).digest("hex"), expected, "the engine's SHA-256");
  await run("tar", ["-xf", archive, "-C", folder]);
  return join(folder, "nekomata");
}

const options = process.platform === "linux" && process.arch === "x64" ? {} : { skip: "it needs Linux on x64" };

test("the library that games copy posts a score, changes the letters and removes the entry", options, async (t) => {
  const engine = mkdtempSync(join(tmpdir(), "library-engine-"));
  const game = mkdtempSync(join(tmpdir(), "library-game-"));
  const server = await startServer();
  t.after(async () => {
    await server.stop();
    for (const folder of [engine, game]) rmSync(folder, { recursive: true });
  });
  // LIBRARY_FILE tries a copy that isn't on `main` yet
  const library = join(game, "leaderboard.lua");
  if (process.env.LIBRARY_FILE) copyFileSync(process.env.LIBRARY_FILE, library);
  else await download(LIBRARY, library);
  copyFileSync(fileURLToPath(new URL("library-game/main.lua", import.meta.url)), join(game, "main.lua"));
  const address = server.origin.replace(/^http/, "ws");
  writeFileSync(join(game, "settings.lua"), `return { server = "${address}", game_id = "${GAME}", rules = ${RULES} }\n`);

  const binary = await downloadEngine(engine);
  // Its saves go with the game's folder, away from this machine's own
  const env = { ...process.env, XDG_DATA_HOME: game, LIBGL_ALWAYS_SOFTWARE: "1" };
  const { stdout } = await run("xvfb-run", ["-a", binary, "run", game], { env, timeout: 60_000 });
  assert.match(stdout, /^all steps passed$/m, stdout);
  assert.deepEqual(await server.entries(), [], "the entries left");
});
