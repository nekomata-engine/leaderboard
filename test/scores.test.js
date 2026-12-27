import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { ADMIN_KEY, playerId, postOf, RULES, runScores, startServer } from "./server.js";

let server;
before(async () => {
  server = await startServer({ adminKey: ADMIN_KEY });
});
after(() => server.stop());

/** @returns {Promise<string[][]>} the columns of each entry that the command lists */
async function listed(...args) {
  const { code, out, err } = await server.scores("list", ...args);
  assert.equal(code, 0, err);
  return out.trim().split("\n").slice(1).map((line) => line.trim().split(/ {2,}/));
}

test("the list shows every entry with its details, best first", async () => {
  const date = Date.UTC(2026, 11, 27, 9, 5);
  await server.fill([
    { letters: "LOW", score: 900, startWave: 1, wave: 3, seconds: 61.4, date },
    { letters: "TOP", score: 48_000, startWave: 4, wave: 14, seconds: 612, date },
    { letters: "OLD", score: 5, rules: 1, date },
    ...Array.from({ length: 10 }, (_, i) => ({ player: `more-${i}`, score: 100 - i })),
  ]);
  const { out } = await server.scores("list");
  assert.match(out, /^RANK +LETTERS +SCORE +START WAVE +WAVE REACHED +SECONDS +DATE \(UTC\) +REFERENCE\n/);

  const entries = await listed();
  assert.equal(entries.length, 12);
  assert.deepEqual(entries[0].slice(0, 7), ["1", "TOP", "48000", "4", "14", "612", "2026-12-27 09:05"]);
  assert.deepEqual(entries[1].slice(0, 7), ["2", "LOW", "900", "1", "3", "61", "2026-12-27 09:05"]);
  assert.equal(entries[11][0], "12");
  for (const entry of entries) assert.match(entry[7], /^[0-9a-f]{10}$/);
  assert.equal(new Set(entries.map((entry) => entry[7])).size, 12, "each has its own reference");

  assert.deepEqual((await listed("--rules", "1")).map((entry) => entry[1]), ["OLD"]);
});

/** @returns {Promise<string>} the reference of the entry with these letters */
async function referenceOf(letters, ...args) {
  return (await listed(...args)).find((entry) => entry[1] === letters)[7];
}

test("a deleted entry is gone, and the ranks below move up", async () => {
  const game = await server.connect();
  await game.ask(postOf("ann", { letters: "ANN", score: 300_000 }));
  await game.ask(postOf("ben", { letters: "BEN", score: 290_000 }));
  await game.ask(postOf("ann", { letters: "ANN", score: 300_000, rules: 1 }));
  const [ann, ben] = [await referenceOf("ANN"), await referenceOf("BEN")];

  const { code, out } = await server.scores("delete", ann);
  assert.equal(code, 0);
  assert.match(out, /ANN.*300000/, "it says what it deleted");
  assert.match(
    await game.ask({ type: "list", rules: RULES, player: playerId("ben") }),
    /^list\nentry\t1\tBEN\t290000\n[^]*\nown\t1\t290000$/,
  );
  assert.equal(await referenceOf("BEN"), ben, "a reference stays valid while other entries change");
  assert.equal(await referenceOf("ANN", "--rules", "1"), ann, "the entry under other rules stays");

  const again = await server.scores("delete", ann);
  assert.equal(again.code, 1);
  assert.match(again.err, new RegExp(`${ann}`));
  assert.equal((await server.scores("delete", ann, "--rules", "1")).code, 0);

  assert.match(await game.ask(postOf("ann", { letters: "ANN", score: 280_000 })), /\nown\t2\t280000$/, "not blocked");
  assert.equal(await referenceOf("ANN"), ann, "the same player has the same reference");
  await game.close();
});

test("a blocked player's entries are gone and their scores refused, until the block is undone", async () => {
  const game = await server.connect();
  const cheat = postOf("cid", { letters: "CID", score: 330_000 });
  await game.ask(cheat);
  await game.ask({ ...cheat, rules: 1 });
  const reference = await referenceOf("CID");

  const { code, out } = await server.scores("block", reference);
  assert.equal(code, 0);
  assert.match(out, /CID.*330000/, "it says whom it blocked");
  for (const rules of [1, RULES]) {
    assert.equal(await game.ask({ ...cheat, rules }), "refused\tblocked", `rules ${rules}`);
    assert.doesNotMatch(await game.ask({ type: "list", rules, player: playerId("cid") }), /CID|own/, `rules ${rules}`);
  }
  assert.match(await game.ask(postOf("dot", { letters: "CID", score: 329_999 })), /\nown\t1\t/, "another player isn't");

  const blocked = async () => (await server.scores("blocked")).out;
  assert.match(await blocked(), new RegExp(`${reference} +CID +330000 +20`));
  await server.scores("block", reference);
  assert.match(await blocked(), new RegExp(`${reference} +CID +330000 +20`), "blocking again forgets nothing");

  assert.equal((await server.scores("unblock", reference)).code, 0);
  assert.doesNotMatch(await blocked(), new RegExp(reference));
  assert.match(await game.ask(cheat), /\tCID\t330000\n[^]*\nown\t1\t330000$/);
  assert.equal((await server.scores("unblock", reference)).code, 1, "not blocked any more");
  await game.close();
});

test("a blocked player can remove their entry and change letters, which undoes no block", async () => {
  const game = await server.connect();
  const post = postOf("hal", { letters: "HAL", score: 310_000 });
  await game.ask(post);
  const reference = await referenceOf("HAL");
  await server.scores("block", reference);

  const { player, rules } = post;
  for (const change of [{ type: "remove" }, { type: "letters", letters: "NEW" }, { type: "remove" }]) {
    assert.match(await game.ask({ ...change, player, rules }), /^list/, change.type);
  }
  const blocked = async () => (await server.scores("blocked")).out;
  assert.match(await blocked(), new RegExp(`${reference} +- +- +20`), "the block forgets who removed their entry");
  assert.equal(await game.ask(post), "refused\tblocked");
  assert.doesNotMatch((await server.scores("list")).out, /HAL|NEW/);
  await server.scores("block", reference);
  assert.match(await blocked(), new RegExp(`${reference} +- +- +20`), "also when they are blocked again");
  await game.close();
});

test("a player without an entry can be blocked", async () => {
  const game = await server.connect();
  await game.ask(postOf("eli", { letters: "ELI", score: 320_000 }));
  const reference = await referenceOf("ELI");
  await server.scores("delete", reference);

  const { code, out } = await server.scores("block", reference);
  assert.equal(code, 0);
  assert.match(out, /no entry/, "in case the reference is a mistake");
  assert.equal(await game.ask(postOf("eli", { score: 320_000 })), "refused\tblocked");
  assert.match((await server.scores("blocked")).out, new RegExp(reference));
  await game.close();
});

test("all the scores go at once, only after the right answer", async () => {
  await server.fill([{ player: "ivy", letters: "IVY", score: 7 }, { player: "jay", letters: "JAY", score: 6 }, { player: "ivy", letters: "OLD", rules: 1 }]);
  const before = await listed();
  assert.ok(before.length >= 2);
  for (const typed of ["", "\n", "y\n", "no\n"]) {
    const { code, out, err } = await server.clear(typed);
    assert.equal(code, 1, JSON.stringify(typed));
    assert.match(out, /IVY[^]*JAY/, "it shows what would go");
    assert.match(err, /Nothing is deleted/);
  }
  assert.deepEqual(await listed(), before);

  const { code, out } = await server.clear("clear\n");
  assert.equal(code, 0);
  assert.match(out, new RegExp(`Deleted ${before.length}\n$`));
  assert.deepEqual(await listed(), []);
  assert.match((await server.scores("list", "--rules", "1")).out, /OLD/, "the scores under other rules stay");
  assert.match((await server.clear("")).out, /empty already/);
});

test("blocks and references are still there after the server starts again", async () => {
  const folder = await mkdtemp(join(tmpdir(), "leaderboard-"));
  try {
    const post = postOf("flo", { letters: "FLO", score: 5 });
    const first = await startServer({ adminKey: ADMIN_KEY, folder });
    let game = await first.connect();
    await game.ask(post);
    await game.close();
    const reference = (await first.scores("list")).out.match(/[0-9a-f]{10}$/m)[0];
    await first.scores("block", reference);
    await first.stop();

    const second = await startServer({ adminKey: ADMIN_KEY, folder });
    game = await second.connect();
    assert.equal(await game.ask(post), "refused\tblocked");
    await second.scores("unblock", reference);
    await game.ask(post);
    await game.close();
    assert.match((await second.scores("list")).out, new RegExp(`FLO.*${reference}`));
    await second.stop();
  } finally {
    await rm(folder, { recursive: true });
  }
});
