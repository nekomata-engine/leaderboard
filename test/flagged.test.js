/** Scores past a game's limits: kept and flagged, and in the list only once the maintainer accepts them. */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { ADMIN_KEY, playerId, postOf, RULES, startServer } from "./server.js";

let server, game;
before(async () => {
  server = await startServer({ adminKey: ADMIN_KEY });
  game = await server.connect();
});
after(async () => {
  await game.close();
  await server.stop();
});

const listFor = (name, rules = RULES) => game.ask({ type: "list", rules, player: playerId(name) });

/** @returns {Promise<string[][]>} the columns of each flagged score */
async function flagged(...args) {
  const { code, out, err } = await server.scores("flagged", ...args);
  assert.equal(code, 0, err);
  return out.trim().split("\n").slice(1).map((line) => line.trim().split(/ {2,}/));
}

/** @returns {Promise<string>} the reference of the player whose flagged score has these letters */
const referenceOf = async (letters) => (await flagged()).find((row) => row[0] === letters).at(-1);

test("a flagged score is kept for the maintainer, and only its player hears of it", async () => {
  await game.ask(postOf("ann", { letters: "ANN", score: 1000 }));
  assert.equal(
    await game.ask(postOf("ann", { letters: "ANN", wave: 1, score: 30_601 })),
    "list\nentry\t1\tANN\t1000\nown\t1\t1000\nflagged\t30601",
    "the score in the list stays",
  );
  assert.match(await listFor("ann"), /\nflagged\t30601$/);
  assert.equal(await listFor("ben"), "list\nentry\t1\tANN\t1000");
  const [row, ...others] = await flagged();
  assert.deepEqual([row.slice(0, 6), others], [["ANN", "30601", "too-high", "1", "1", "600"], []]);
});

test("a player has one flagged score for each rules version: the best", async () => {
  await game.ask(postOf("bob", { letters: "BOB", wave: 51, score: 500 }));
  await game.ask(postOf("bob", { letters: "BOB", wave: 51, score: 400 }));
  await game.ask(postOf("bob", { letters: "BOB", wave: 51, score: 600 }));
  await game.ask(postOf("bob", { letters: "OLD", wave: 51, score: 900, rules: 1 }));
  assert.deepEqual((await flagged()).filter(([letters]) => letters === "BOB").map((row) => row.slice(0, 3)), [["BOB", "600", "wave"]]);
  assert.deepEqual((await flagged("--rules", "1")).map((row) => row[0]), ["OLD"]);
});

test("an accepted score goes into the list", async () => {
  await game.ask(postOf("cat", { letters: "CAT", seconds: 1, score: 200_000 }));
  const { code, out } = await server.scores("accept", await referenceOf("CAT"), "200000");
  assert.equal(code, 0);
  assert.match(out, /CAT 200000/);
  assert.match(await listFor("cat"), /^list\nentry\t1\tCAT\t200000\n[^]*\nown\t1\t200000$/);
});

test("accepting a score that the player has beaten since changes nothing in the list", async () => {
  await game.ask(postOf("dan", { letters: "DAN", seconds: 1, score: 2000 }));
  await game.ask(postOf("dan", { letters: "DAN", score: 3000 }));
  const { out } = await server.scores("accept", await referenceOf("DAN"), "2000");
  assert.match(out, /DAN has a better score in the list/);
  assert.match(await listFor("dan"), /\nown\t\d\t3000$/);
});

test("a rejected score is gone, and the player can go on posting", async () => {
  await game.ask(postOf("eve", { letters: "EVE", score: 999_999_999 }));
  const reference = await referenceOf("EVE");
  const { code, out } = await server.scores("reject", reference, "999999999");
  assert.equal(code, 0);
  assert.match(out, /EVE 999999999/);
  assert.doesNotMatch(await listFor("eve"), /flagged|own/);
  for (const action of ["accept", "reject"]) {
    const again = await server.scores(action, reference, "999999999");
    assert.equal(again.code, 1, action);
    assert.match(again.err, new RegExp(`${reference} has no flagged score of 999999999`));
  }
  assert.match(await game.ask(postOf("eve", { letters: "EVE", score: 50 })), /\nown\t\d\t50$/);
});

test("only the score that the maintainer has seen is accepted or rejected, not one that replaced it", async () => {
  await game.ask(postOf("gus", { letters: "GUS", seconds: 1, score: 2000 }));
  const reference = await referenceOf("GUS");
  await game.ask(postOf("gus", { letters: "GUS", score: 999_999_999 }));
  for (const action of ["accept", "reject"]) assert.equal((await server.scores(action, reference, "2000")).code, 1, action);
  assert.equal((await server.scores("accept", reference)).code, 1, "without a score");
  assert.match(await listFor("gus"), /\d\nflagged\t999999999$/);
  assert.doesNotMatch(await listFor("gus"), /own|GUS/);
});

test("other letters, a removal and a block reach a flagged score too", async () => {
  const post = postOf("fay", { letters: "FAY", score: 999_999_999 });
  const { player, rules } = post;
  await game.ask(post);
  await game.ask({ type: "letters", player, rules, letters: "NEW" });
  const reference = await referenceOf("NEW");
  assert.equal((await game.ask({ type: "remove", player, rules })).includes("flagged"), false);
  assert.equal((await flagged()).some((row) => row.at(-1) === reference), false, "removed");

  await game.ask(post);
  assert.equal((await server.scores("block", reference)).code, 0);
  assert.equal((await flagged()).some((row) => row.at(-1) === reference), false, "blocked");
  assert.equal(await game.ask(post), "refused\tblocked");
});
