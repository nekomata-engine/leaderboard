import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { postOf, startServer } from "./server.js";

let server, game;
before(async () => {
  server = await startServer();
  game = await server.connect();
});
after(async () => {
  await game.close();
  await server.stop();
});

test("a score over the ceiling for its waves is refused", async () => {
  // OBSI: 30000 points a wave, and 600 more for each wave before it and itself
  const ceilings = [
    { start_wave: 1, wave: 1, score: 30_600 },
    { start_wave: 1, wave: 3, score: 93_600 },
    { start_wave: 9, wave: 10, score: 71_400 },
  ];
  for (const { score, ...waves } of ceilings) {
    const message = `waves ${waves.start_wave} to ${waves.wave}`;
    assert.equal(await game.ask(postOf("max", { ...waves, score: score + 1 })), "refused\ttoo-high", message);
    assert.match(await game.ask(postOf(message, { ...waves, score })), /^list/, message);
  }
  assert.equal(await game.ask(postOf("max", { wave: 12, score: 999_999_999 })), "refused\ttoo-high");
});

test("a score made faster than its waves can be played is refused", async () => {
  // OBSI: 3 seconds a wave, counting the one reached
  for (const { seconds, ...waves } of [
    { start_wave: 1, wave: 1, seconds: 3 },
    { start_wave: 4, wave: 9, seconds: 18 },
  ]) {
    const message = `waves ${waves.start_wave} to ${waves.wave}`;
    assert.equal(await game.ask(postOf("tim", { ...waves, seconds: seconds - 0.5 })), "refused\ttoo-fast", message);
    assert.match(await game.ask(postOf("tim", { ...waves, seconds })), /^list/, message);
  }
});

test("a refused score isn't in the list", async () => {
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
