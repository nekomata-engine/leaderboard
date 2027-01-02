import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { playerId, postOf, startServer } from "./server.js";

let server, game;
before(async () => {
  server = await startServer();
  game = await server.connect();
});
after(async () => {
  await game.close();
  await server.stop();
});

let posts = 0;
/** Posts a run of a new player, and checks that it's past a limit: the player hears so, and has no place in the list. */
async function assertFlagged(connection, { score = 1, ...fields }, message) {
  const answer = await connection.ask(postOf(`flagged-${posts++}`, { ...fields, score }));
  assert.match(answer, new RegExp(`\\nflagged\\t${score}$`), message);
  assert.doesNotMatch(answer, /\nown/, message);
}

test("a score over the ceiling for its waves is flagged", async () => {
  // OBSI: 30000 points a wave, and 600 more for each wave before it and itself
  const ceilings = [
    { start_wave: 1, wave: 1, score: 30_600 },
    { start_wave: 1, wave: 3, score: 93_600 },
    { start_wave: 9, wave: 10, score: 71_400 },
  ];
  for (const { score, ...waves } of ceilings) {
    const message = `waves ${waves.start_wave} to ${waves.wave}`;
    await assertFlagged(game, { ...waves, score: score + 1 }, message);
    assert.match(await game.ask(postOf(message, { ...waves, score })), /^list/, message);
  }
  await assertFlagged(game, { wave: 12, score: 999_999_999 });
});

test("no claimed wave lets an absurd score in", async () => {
  // OBSI unlocks waves 1 to 10 to start from, and the server takes runs up to wave 50
  for (const waves of [
    { start_wave: 1_700_000, wave: 1_700_000 }, { start_wave: 11, wave: 12 }, { start_wave: 1, wave: 51 },
    { start_wave: 1, wave: 2000 }, { start_wave: 2 ** 52, wave: 2 ** 52 },
  ]) {
    await assertFlagged(game, { ...waves, score: 999_999_999, seconds: 1e9 }, JSON.stringify(waves));
  }
  const longest = { start_wave: 1, wave: 50, seconds: 3600 };
  await assertFlagged(game, { ...longest, score: 2_265_001 });
  assert.match(await game.ask(postOf("max", { ...longest, score: 2_265_000 })), /\t2265000\n/);
  assert.match(await game.ask(postOf("ten", { start_wave: 10, wave: 10, score: 36_000 })), /^list/, "the last wave to start from");
});

test("a score made faster than its waves can be played is flagged", async () => {
  // OBSI: 3 seconds a wave, counting the one reached
  for (const { seconds, ...waves } of [
    { start_wave: 1, wave: 1, seconds: 3 },
    { start_wave: 4, wave: 9, seconds: 18 },
  ]) {
    const message = `waves ${waves.start_wave} to ${waves.wave}`;
    await assertFlagged(game, { ...waves, seconds: seconds - 0.5 }, message);
    assert.match(await game.ask(postOf("tim", { ...waves, seconds })), /^list/, message);
  }
});

test("a flagged score isn't in the list", async () => {
  await game.ask(postOf("bad", { letters: "BAD", score: 999_999_999 }));
  await game.ask(postOf("bad", { letters: "BAD", score: 20_000, seconds: 0 }));
  assert.ok((await server.entries()).every(({ letters }) => letters !== "BAD"));
});

test("letters on the refused list are refused, and the same player can send others", async () => {
  for (const letters of ["KKK", "FUK", "CUM"]) {
    assert.equal(await game.ask(postOf("rob", { letters, score: 700 })), "refused\tletters", letters);
  }
  assert.match(await game.ask(postOf("rob", { letters: "ROB", score: 700 })), /\tROB\t700\n/);
});

test("mypong's Matches count as one wave, with a ceiling and a shortest time of their own", async () => {
  const mypong = await server.connect("com.kc00l.mypong");
  const match = { rules: 2, wave: 1, seconds: 30 };
  await assertFlagged(mypong, { ...match, score: 20_001 });
  await assertFlagged(mypong, { ...match, seconds: 29, score: 900 });
  await assertFlagged(mypong, { ...match, wave: 2, score: 900 });
  assert.match(await mypong.ask(postOf("pon", { ...match, score: 20_000 })), /\nown\t1\t20000$/);
  await mypong.close();
});

test("mypong 1.1.1 still posts, in the list of its own rules", async () => {
  const mypong = await server.connect("com.kc00l.mypong");
  const match = { wave: 1, seconds: 240 };
  const old = await mypong.ask(postOf("old", { ...match, rules: 1, letters: "OLD", score: 900 }));
  assert.equal(old, "list\nentry\t1\tOLD\t900\nown\t1\t900");
  const now = await mypong.ask(postOf("old", { ...match, rules: 2, letters: "OLD", score: 700 }));
  assert.match(now, /\tOLD\t700\n/);
  assert.doesNotMatch(now, /\t900/);
  assert.equal(await mypong.ask({ type: "list", rules: 1, player: playerId("old") }), old);
  await mypong.close();
});

test("Tsuki Defender's best possible run is taken, and no more than its ceiling", async () => {
  const tsuki = await server.connect("com.kc00l.tsuki-defender");
  const run = { rules: 5, start_wave: 1, wave: 17, seconds: 180 };
  await assertFlagged(tsuki, { ...run, score: 63_751 });
  await assertFlagged(tsuki, { ...run, seconds: 33, score: 900 });
  await assertFlagged(tsuki, { ...run, wave: 18, score: 900 });
  assert.match(await tsuki.ask(postOf("tsu", { ...run, score: 49_485 })), /\nown\t1\t49485$/);
  await tsuki.close();
});

test("Tsuki Defender 0.6 still posts, in the list of its own rules", async () => {
  const tsuki = await server.connect("com.kc00l.tsuki-defender");
  const run = { start_wave: 1, wave: 5, seconds: 90 };
  const old = await tsuki.ask(postOf("old", { ...run, rules: 1, letters: "OLD", score: 9_000 }));
  assert.equal(old, "list\nentry\t1\tOLD\t9000\nown\t1\t9000");
  assert.doesNotMatch(await tsuki.ask(postOf("new", { ...run, rules: 5, letters: "NEW", score: 5_000 })), /OLD/);
  assert.equal(await tsuki.ask({ type: "list", rules: 1, player: playerId("old") }), old);
  await tsuki.close();
});

test("ASGAR's simulated runs are taken, and no more than its ceiling", async () => {
  const asgar = await server.connect("com.kc00l.asgar");
  const run = { rules: 1, start_wave: 1 };
  // Simulated runs: one limb and the first obstacle, the first and the eleventh way out with one limb, and an hour
  for (const [player, real] of Object.entries({
    quick: { wave: 1, seconds: 8.17, score: 594 },
    first: { wave: 1, seconds: 79.35, score: 23_261 },
    eleventh: { wave: 11, seconds: 689.57, score: 281_531 },
    long: { wave: 63, seconds: 3600, score: 811_981 },
  })) {
    assert.match(await asgar.ask(postOf(player, { ...run, ...real })), new RegExp(`\nown\t1\t${real.score}$`), player);
  }
  assert.match(await asgar.ask(postOf("max", { ...run, wave: 100, seconds: 300, score: 6_000_000 })), /\nown\t1\t6000000$/);
  await assertFlagged(asgar, { ...run, wave: 100, seconds: 300, score: 6_000_001 });
  await assertFlagged(asgar, { ...run, wave: 2, seconds: 5, score: 900 });
  await assertFlagged(asgar, { ...run, wave: 101, seconds: 9000, score: 900 });
  await asgar.close();
});
