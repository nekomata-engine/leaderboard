/** The `leaderboard` library that games copy, in a released Nekomata, against this server. */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { DEV_GAMES } from "../dev/games.js";
import { downloadEngine } from "../replays/downloads.js";
import { GAME, RULES, startServer } from "./server.js";

const run = promisify(execFile);

const ENGINE = "4.2.0";
const LIBRARY =
  "https://raw.githubusercontent.com/nekomata-engine/nekomata/main/site/community/libraries/leaderboard/leaderboard.lua";

const options = process.platform === "linux" && process.arch === "x64" ? {} : { skip: "it needs Linux on x64" };

/** What the small game passes to the library's `setup`, and a recording to post if its rules need one. */
const GAMES = {
  "a game without recordings": { game_id: GAME, rules: RULES },
  "a game that needs recordings": { game_id: Object.keys(DEV_GAMES)[0], rules: 3, version: "1.0.0", recording: "7 1 60 60" },
};

test("the library that games copy posts a score, changes the letters and removes the entry", options, async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "library-"));
  const server = await startServer();
  t.after(async () => {
    await server.stop();
    rmSync(folder, { recursive: true });
  });
  // LIBRARY_FILE tries a copy that isn't on `main` yet
  const library = join(folder, "leaderboard.lua");
  if (process.env.LIBRARY_FILE) copyFileSync(process.env.LIBRARY_FILE, library);
  else await run("curl", ["-fsSL", "--retry", "3", "-o", library, LIBRARY]);
  copyFileSync(fileURLToPath(new URL("library-game/main.lua", import.meta.url)), join(folder, "main.lua"));
  const binary = await downloadEngine(ENGINE, join(folder, "engine"));

  for (const [name, settings] of Object.entries(GAMES)) {
    await t.test(name, async () => {
      const fields = { server: server.origin.replace(/^http/, "ws"), ...settings };
      const lua = Object.entries(fields).map(([field, value]) => `${field} = ${JSON.stringify(value)}`);
      writeFileSync(join(folder, "settings.lua"), `return { ${lua.join(", ")} }\n`);
      // Its saves go with the game's folder, away from this machine's own
      const env = { ...process.env, XDG_DATA_HOME: folder, LIBGL_ALWAYS_SOFTWARE: "1" };
      const { stdout } = await run("xvfb-run", ["-a", binary, "run", folder], { env, timeout: 60_000 });
      assert.match(stdout, /^all steps passed$/m, stdout);
      assert.deepEqual(await server.entries(settings.game_id), [], "the entries left");
    });
  }
});
