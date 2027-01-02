/** The check that runs on the online server after each deploy, here on one of the tests. */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { GAMES } from "../src/games.js";
import { GAME, startServer } from "./server.js";

const CHECK = fileURLToPath(new URL("../bin/check-live.js", import.meta.url));

/** @returns {Promise<{ code: number, out: string, err: string }>} */
const check = (...args) =>
  new Promise((resolve) => {
    execFile(process.execPath, [CHECK, ...args], (error, out, err) => resolve({ code: error ? error.code : 0, out, err }));
  });

let server;
before(async () => {
  server = await startServer();
});
after(() => server.stop());

test("it posts and removes scores for every game, and leaves what was there", async () => {
  await server.fill([{ letters: "ANN", score: 1 }, { letters: "BEN", score: 500 }]);
  const entries = await server.entries();
  const { code, out, err } = await check(server.origin);
  assert.equal(code, 0, err);
  for (const game of Object.keys(GAMES)) {
    assert.match(out, new RegExp(`^${game}: ok$`, "m"));
    assert.deepEqual(await server.entries(game), game === GAME ? entries : [], game);
  }
});

test("it fails when a game's server can't be reached", async () => {
  const { code, err } = await check("http://127.0.0.1:1", "--tries", "1");
  assert.equal(code, 1);
  for (const game of Object.keys(GAMES)) assert.match(err, new RegExp(`^${game}: no connection$`, "m"));
});
