import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { playerId, postOf, RULES, startServer } from "./server.js";

let server;
before(async () => {
  server = await startServer();
});
after(() => server.stop());

const lettersOf = (name, letters) => ({ type: "letters", rules: RULES, player: playerId(name), letters });
const removalOf = (name) => ({ type: "remove", rules: RULES, player: playerId(name) });
const entriesSignedWith = async (letters) => (await server.entries()).filter((entry) => entry.letters === letters);

test("other letters go on the player's entries and change nothing else", async () => {
  const game = await server.connect();
  await game.ask(postOf("ada", { letters: "ADA", score: 900, start_wave: 2, wave: 5, seconds: 200 }));
  await game.ask(postOf("ada", { letters: "ADA", score: 700, rules: 1 }));
  await game.ask(postOf("bea", { letters: "ADA", score: 800 }));
  const before = await entriesSignedWith("ADA");

  const answer = await game.ask(lettersOf("ada", "NEW"));
  assert.equal(answer, "list\nentry\t1\tNEW\t900\nentry\t2\tADA\t800\nown\t1\t900");
  const changed = await entriesSignedWith("NEW");
  assert.deepEqual(changed, before.filter(({ score }) => score !== 800).map((entry) => ({ ...entry, letters: "NEW" })));
  assert.equal(changed.length, 2, "one for each rules version");
  await game.close();
});

test("removing takes away the player's entries, and only theirs", async () => {
  const game = await server.connect();
  await game.ask(postOf("cat", { letters: "CAT", score: 5000 }));
  await game.ask(postOf("cat", { letters: "CAT", score: 4000, rules: 1 }));
  await game.ask(postOf("dan", { letters: "DAN", score: 4500 }));

  const answer = await game.ask(removalOf("cat"));
  assert.match(answer, /^list\nentry\t1\tDAN\t4500\n/);
  assert.doesNotMatch(answer, /CAT|own/);
  assert.match(answer, /\nremoved$/, "the answer says what it answers");
  assert.deepEqual(await entriesSignedWith("CAT"), []);
  await game.close();
});

test("after a removal the next score makes a new entry, even a lower one", async () => {
  const game = await server.connect();
  await game.ask(postOf("eve", { letters: "EVE", score: 9000 }));
  await game.ask(removalOf("eve"));
  assert.match(await game.ask(postOf("eve", { letters: "EVA", score: 10 })), /\nown\t\d+\t10$/);
  assert.equal((await entriesSignedWith("EVA")).length, 1);
  await game.close();
});

test("a player without an entry can send both, and gets the list", async () => {
  const game = await server.connect();
  const list = await game.ask({ type: "list", rules: RULES });
  assert.equal(await game.ask(lettersOf("nobody", "NOB")), list);
  for (let i = 0; i < 2; i++) assert.equal(await game.ask(removalOf("nobody")), `${list}\nremoved`);
  await game.close();
});

test("a change with something wrong in it is refused, and changes nothing", async () => {
  const game = await server.connect();
  await game.ask(postOf("fay", { letters: "FAY", score: 600 }));
  const before = await server.entries();
  for (const [message, reason] of [
    [lettersOf("fay", undefined), "letters"],
    [lettersOf("fay", "fay"), "letters"],
    [lettersOf("fay", "FAYE"), "letters"],
    [lettersOf("fay", "KKK"), "letters"],
    [{ ...lettersOf("fay", "NEW"), player: undefined }, "player"],
    [{ ...lettersOf("fay", "NEW"), rules: RULES + 1 }, "rules"],
    [{ ...removalOf("fay"), player: undefined }, "player"],
    [{ ...removalOf("fay"), player: "fay" }, "player"],
    [{ ...removalOf("fay"), rules: 0 }, "rules"],
  ]) {
    assert.equal(await game.ask(message), `refused\t${reason}`, JSON.stringify(message));
  }
  assert.deepEqual(await server.entries(), before);
  await game.close();
});
