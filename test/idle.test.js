import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { RULES, startServer } from "./server.js";

const LIST = { type: "list", rules: RULES };
const IDLE = { code: 1000, reason: "idle", wasClean: true };

let server;
before(async () => {
  server = await startServer({ idleSeconds: 2 });
});
after(() => server.stop());

test("a connection that stops asking is closed, and one that asks stays open", async () => {
  const quiet = await server.connect();
  const busy = await server.connect();
  let quietClose;
  quiet.closed.then((close) => (quietClose = close));

  await quiet.ask(LIST);
  for (let i = 0; i < 6; i++) {
    await wait(700);
    assert.match(await busy.ask(LIST), /^list/);
  }
  assert.deepEqual(quietClose, IDLE);

  assert.deepEqual(await busy.closed, IDLE, "once it stops asking");
});

// The server says it closes after 2 seconds, but the local runtime takes 10 more to
// end a connection that never sent anything, and Node waits for that.
test("a connection that never asks is closed", { timeout: 20_000 }, async () => {
  const silent = await server.connect();
  assert.deepEqual(await silent.closed, IDLE);
});
