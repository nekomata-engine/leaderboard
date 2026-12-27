import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { playerId, postOf, RULES, startServer } from "./server.js";

let server;
before(async () => {
  server = await startServer();
});
after(() => server.stop());

test("a posted score is in the list, and the answer says the player's own rank", async () => {
  const game = await server.connect();
  assert.equal(await game.ask(postOf("ada", { letters: "ADA", score: 1200 })), "list\nentry\t1\tADA\t1200\nown\t1\t1200");
  await game.close();
});

test("a player has one entry, their best", async () => {
  const game = await server.connect();
  const best = { letters: "BEA", score: 5000, start_wave: 1, wave: 7, seconds: 300 };
  await game.ask(postOf("bea", { ...best, score: 3000 }));
  assert.match(await game.ask(postOf("bea", best)), /\tBEA\t5000\n/);

  for (const score of [4999, 5000]) {
    const answer = await game.ask(postOf("bea", { letters: "LOW", score, start_wave: 4, wave: 4 }));
    assert.match(answer, /\tBEA\t5000\n/, `after ${score}`);
    assert.match(answer, /\nown\t1\t5000$/, `after ${score}`);
    assert.doesNotMatch(answer, /LOW/, `after ${score}`);
  }
  assert.equal((await game.ask(postOf("bea", best))).match(/BEA/g).length, 1);
  await game.close();
});

test("two players with the same letters have their own entries", async () => {
  const game = await server.connect();
  await game.ask(postOf("cat 1", { letters: "CAT", score: 700 }));
  assert.match(await game.ask(postOf("cat 2", { letters: "CAT", score: 600 })), /\tCAT\t700\n.*\tCAT\t600\n/);
  await game.close();
});

test("a player below the top 10 gets their own rank with the list and with a post", async () => {
  await server.fill(Array.from({ length: 12 }, (_, i) => ({ player: `strong-${i}`, score: 90_000 + i })));
  const game = await server.connect();
  const rank = async (message) => (await game.ask(message)).match(/\nown\t.*$/)?.[0];
  assert.equal(await rank(postOf("dan", { score: 89_000 })), "\nown\t13\t89000");
  assert.equal(await rank(postOf("eve", { score: 89_000 })), "\nown\t14\t89000", "the later of two equal scores");
  assert.equal(await rank({ type: "list", rules: RULES, player: playerId("dan") }), "\nown\t13\t89000");
  assert.equal(await rank({ type: "list", rules: RULES, player: playerId("nobody") }), undefined, "without an entry");
  assert.equal(await rank({ type: "list", rules: RULES }), undefined, "without an id");
  await game.close();
});

test("each rules version has its own list", async () => {
  const game = await server.connect();
  const old = "list\nentry\t1\tFAY\t9999999\nown\t1\t9999999";
  assert.equal(await game.ask(postOf("fay", { rules: 1, letters: "FAY", score: 9_999_999 })), old);
  assert.doesNotMatch(await game.ask({ type: "list", rules: RULES, player: playerId("fay") }), /FAY|own/);
  assert.match(await game.ask(postOf("fay", { letters: "FAY", score: 95_000 })), /^list\nentry\t1\tFAY\t95000\n/);
  assert.equal(await game.ask({ type: "list", rules: 1, player: playerId("fay") }), old);
  await game.close();
});

test("an entry keeps how the run went, and only a hash of the player's id", async () => {
  const before = Date.now();
  const game = await server.connect();
  await game.ask(postOf("gus", { letters: "GUS", score: 100, start_wave: 4, wave: 6, seconds: 95 }));
  const { player, date, ...entry } = (await server.entries()).find(({ letters }) => letters === "GUS");
  assert.deepEqual(entry, { rules: RULES, letters: "GUS", score: 100, startWave: 4, wave: 6, seconds: 95 });
  assert.ok(date >= before && date <= Date.now(), `date ${date}`);
  assert.match(player, /^[0-9a-f]{64}$/);
  await game.close();
});

test("a post with something wrong in it is refused, and changes nothing", async () => {
  const game = await server.connect();
  const list = await game.ask({ type: "list", rules: RULES });
  const wrong = {
    player: [undefined, null, 7, "", "short", "G".repeat(32), "a".repeat(33)].map((player) => ({ player })),
    letters: [undefined, 5, "", "AB", "ABCD", "abc", "A\tB", "ÀBC", "ABC\n"].map((letters) => ({ letters })),
    score: [undefined, "5", 0, -1, 1.5, 1e300].map((score) => ({ score })),
    wave: [{ start_wave: 0 }, { start_wave: 3, wave: 2 }, { wave: "3" }, { start_wave: null }],
    seconds: [undefined, "60", -1].map((seconds) => ({ seconds })),
    rules: [{ rules: RULES + 1 }],
  };
  for (const [reason, cases] of Object.entries(wrong)) {
    for (const fields of cases) {
      const answer = await game.ask(postOf("hal", { score: 999_999, ...fields }));
      assert.equal(answer, `refused\t${reason}`, JSON.stringify(fields));
    }
  }
  assert.equal(await game.ask({ type: "list", rules: RULES, player: "me" }), "refused\tplayer");
  assert.equal(await game.ask({ type: "list", rules: RULES }), list);
  await game.close();
});
