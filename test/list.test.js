import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { GAME, RULES, startServer } from "./server.js";

const LIST = { type: "list", rules: RULES };

let server;
before(async () => {
  server = await startServer();
});
after(() => server.stop());

test("a list without scores is empty", async () => {
  const game = await server.connect();
  assert.equal(await game.ask({ type: "list", rules: 1 }), "list");
  await game.close();
});

test("the list holds the ten best scores, and the earlier of two equal ones first", async () => {
  const scores = [50, 900, 20, 300, 300, 80, 70, 60, 40, 30, 10, 1000];
  const letters = [..."ABCDEFGHIJKL"].map((letter) => letter.repeat(3));
  // The first of the two scores of 300 to arrive is the later one by date
  const dates = scores.map((_, i) => (i === 3 ? 2000 : 1000));
  await server.fill(scores.map((score, i) => ({ score, letters: letters[i], date: dates[i] })));

  const game = await server.connect();
  assert.deepEqual((await game.ask(LIST)).split("\n"), [
    "list",
    "entry\t1\tLLL\t1000",
    "entry\t2\tBBB\t900",
    "entry\t3\tEEE\t300",
    "entry\t4\tDDD\t300",
    "entry\t5\tFFF\t80",
    "entry\t6\tGGG\t70",
    "entry\t7\tHHH\t60",
    "entry\t8\tAAA\t50",
    "entry\t9\tIII\t40",
    "entry\t10\tJJJ\t30",
  ]);
  await game.close();
});

test("scores made under other rules aren't in the list", async () => {
  await server.fill([{ player: "old-rules", rules: 1, letters: "OLD", score: 5 }]);
  const game = await server.connect();
  assert.equal(await game.ask({ type: "list", rules: 1 }), "list\nentry\t1\tOLD\t5");
  assert.doesNotMatch(await game.ask(LIST), /OLD/);
  await game.close();
});

test("a message that isn't a request is refused, and the connection goes on", async () => {
  const other = await server.connect();
  const game = await server.connect();
  const refused = {
    malformed: ["", "list", "{", "null", "[]", "7", "{}", { type: "drop" }, new Uint8Array([1, 2, 3])],
    "too-long": ["x".repeat(1025), "é".repeat(600), { ...LIST, extra: "x".repeat(100_000) }],
    rules: [{ type: "list" }, ...[0, -1, 1.5, "2", null, RULES + 1].map((rules) => ({ type: "list", rules }))],
  };
  for (const [reason, messages] of Object.entries(refused)) {
    for (const message of messages) {
      assert.equal(await game.ask(message), `refused\t${reason}`, JSON.stringify(message).slice(0, 60));
    }
  }
  assert.match(await game.ask(LIST), /^list/);
  assert.match(await other.ask(LIST), /^list/, "another connection");
  await Promise.all([game.close(), other.close()]);
});

test("a game that isn't in the settings is refused", async () => {
  for (const path of ["com.example.other", "", `${GAME}/more`, "toString", "__proto__"]) {
    await assert.rejects(server.connect(path), /refused/, path);
    assert.equal((await server.get(path)).status, 404, path);
  }
});

test("a listed game's address asks a browser for a WebSocket", async () => {
  assert.equal((await server.get(GAME)).status, 426);
});

test("the server answers a close", async () => {
  const game = await server.connect();
  assert.deepEqual(await game.close(), { code: 1000, reason: "", wasClean: true });
});
