import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { playerId, postOf, startServer } from "./server.js";

/** It needs recordings from rules version 2 on. Its current one is 3. */
const RECORDED = "com.nekomata.replay-report";

let server, game;
before(async () => {
  server = await startServer();
  game = await server.connect(RECORDED);
});
after(async () => {
  await game.close();
  await server.stop();
});

/** A post with a recording, by a made-up player. */
const recorded = (name, fields) =>
  postOf(name, { rules: 3, wave: 3, seconds: 60, recording: `recording of ${name}`, version: "1.0.0", ...fields });

/** @returns {Promise<string[]>} the recordings that the server keeps */
const kept = async () => (await server.recordings(RECORDED)).map(({ recording }) => recording).sort();

test("a post with a recording is in the list, and the recording is kept as it was sent", async () => {
  const recording = 'any text: "{\n\t\\ é 猫 \u0001';
  assert.match(await game.ask(recorded("ann", { score: 100, recording })), /\nown\t1\t100$/);
  assert.deepEqual(await kept(), [recording]);
});

test("without a recording, or with an unknown version of the game, a post is refused with its own reason", async () => {
  const before = await kept();
  for (const recording of [undefined, null, "", 7, { a: 1 }]) {
    assert.equal(await game.ask(recorded("bob", { recording })), "refused\trecording", JSON.stringify(recording));
  }
  for (const version of [undefined, null, 1, "", "0.9.0", "toString"]) {
    assert.equal(await game.ask(recorded("bob", { version })), "refused\tversion", JSON.stringify(version));
  }
  assert.equal(await game.ask(recorded("bob", { rules: 2, recording: undefined })), "refused\trecording", "the first rules that need one");
  assert.doesNotMatch(await game.ask({ type: "list", rules: 3 }), /\t2\t/);
  assert.deepEqual(await kept(), before);
});

test("with a recording, a score past the game's limits is refused, not flagged", async () => {
  assert.equal(await game.ask(recorded("bob", { score: 999_999_999 })), "refused\ttoo-high");
  assert.doesNotMatch(await game.ask({ type: "list", rules: 3, player: playerId("bob") }), /flagged/);
});

test("rules before the ones that need a recording, and games without replays, work as before", async () => {
  const before = await kept();
  const plain = postOf("cat", { rules: 1, wave: 3, score: 50 });
  assert.match(await game.ask(plain), /\nown\t1\t50$/);
  assert.match(await game.ask({ ...plain, score: 60, recording: "ignored", version: "none" }), /\nown\t1\t60$/);
  assert.equal(await game.ask({ ...plain, recording: "x".repeat(1024) }), "refused\ttoo-long");
  assert.deepEqual(await kept(), before);

  const other = await server.connect();
  assert.match(await other.ask(postOf("cat", { score: 50, recording: "ignored" })), /\nown\t1\t50$/);
  assert.equal(await other.ask(postOf("cat", { score: 70, recording: "x".repeat(1024) })), "refused\ttoo-long");
  assert.deepEqual(await server.recordings(), []);
  await other.close();
});

test("a post with a recording can have 128 KB, and every other message 1024 bytes", async () => {
  const empty = recorded("dan", { score: 200, recording: "" });
  const most = "é".repeat(100) + "x".repeat(128 * 1024 - 200 - JSON.stringify(empty).length);
  assert.equal(await game.ask({ ...empty, recording: `${most}x` }), "refused\ttoo-long");
  assert.match(await game.ask({ ...empty, recording: most }), /^list/);
  assert.ok((await kept()).includes(most));

  for (const message of [
    { type: "list", rules: 3, recording: "x".repeat(1024) }, recorded("dan", { recording: undefined, more: "x".repeat(1024) }),
    "x".repeat(1025),
  ]) {
    assert.equal(await game.ask(message), "refused\ttoo-long");
  }
});

test("a better score replaces the recording, and any other leaves it", async () => {
  const eve = (score, recording) => game.ask(recorded("eve", { score, recording }));
  await eve(300, "eve's first");
  await eve(300, "eve's equal");
  await eve(299, "eve's lower");
  const mine = async () => (await kept()).filter((recording) => recording.startsWith("eve"));
  assert.deepEqual(await mine(), ["eve's first"]);
  await eve(301, "eve's better");
  assert.deepEqual(await mine(), ["eve's better"]);
});

test("a player who removes their entries removes their recordings, under all rules", async () => {
  const before = await kept();
  const post = recorded("fay", { score: 400 });
  await game.ask(post);
  await game.ask({ ...post, rules: 2 });
  assert.equal((await kept()).length, before.length + 2);
  await game.ask({ type: "remove", rules: 3, player: post.player });
  assert.deepEqual(await kept(), before);
});

test("only the best 100 entries of a list keep their recording", async () => {
  await server.fill(Array.from({ length: 99 }, (_, i) => ({ player: `strong-${i}`, rules: 2, score: 1000 + i })), RECORDED);
  const post = (name, score) => game.ask(recorded(name, { rules: 2, score }));
  const mine = async () => (await kept()).filter((recording) => /of (gus|hal|ivy)$/.test(recording));
  await post("gus", 500);
  assert.deepEqual(await mine(), ["recording of gus"], "the 100th");
  assert.match(await post("hal", 499), /\nown\t101\t499$/);
  assert.deepEqual(await mine(), ["recording of gus"], "the 101st");
  await post("ivy", 501);
  assert.deepEqual(await mine(), ["recording of ivy"], "it pushes another one below the 100th");
});
