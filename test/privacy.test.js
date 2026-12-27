import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { playerId, postOf, RULES, startServer } from "./server.js";

let server;
before(async () => {
  server = await startServer({ keepLog: true });
});
after(() => server.stop());

test("the log says why a score was refused, and nothing that the game sent", async () => {
  const player = playerId("jan");
  const game = await server.connect();
  const refused = {
    "too-high": { score: 987_654_321 }, "too-fast": { wave: 8765, seconds: 4 }, letters: { letters: "KKK" },
    score: { score: "typed-score" }, wave: { wave: "typed-wave" }, seconds: { seconds: "typed-seconds" },
    player: { player: "typed-player" },
  };
  for (const [reason, fields] of Object.entries(refused)) {
    assert.equal(await game.ask(postOf("jan", fields)), `refused\t${reason}`);
  }
  assert.equal(await game.ask("typed-text"), "refused\tmalformed");
  assert.match(await game.ask({ type: "list", rules: RULES }), /^list/);
  await game.close();

  await wait(500); // the log arrives a moment later
  const lines = server.log().split("\n").filter((line) => line.includes("Refused"));
  assert.deepEqual(
    lines.map((line) => line.match(/Refused a message for com\.kc00l\.obsi: ([a-z-]+)$/)?.[1]),
    [...Object.keys(refused), "malformed"],
  );
  assert.doesNotMatch(server.log(), /987654321|8765|KKK|typed/);
  assert.doesNotMatch(server.log(), new RegExp(player));
});

test("no answer, log or entry holds a player's id", async () => {
  const player = playerId("ivy");
  const list = { type: "list", rules: RULES, player };
  const messages = [
    postOf("ivy", { score: 500 }), postOf("ivy", { score: 400 }), list,
    postOf("ivy", { score: -1 }), postOf("ivy", { letters: player }), postOf("ivy", { rules: player }),
    { ...list, type: "letters", letters: "NEW" }, { ...list, type: "letters", letters: player },
    { ...list, rules: 99 }, { ...list, type: player }, { ...list, player: `${player}0` }, `{"player":"${player}"`, player,
    { ...list, type: "remove" }, postOf("ivy", { score: 300 }),
  ];
  const game = await server.connect();
  for (const message of messages) {
    assert.doesNotMatch(await game.ask(message), new RegExp(player), JSON.stringify(message));
  }
  await game.close();

  await wait(500); // the log arrives a moment later
  assert.match(server.log(), /101 Switching Protocols/, "the log is kept");
  assert.doesNotMatch(server.log(), new RegExp(player));
  assert.doesNotMatch(JSON.stringify(await server.entries()), new RegExp(player));
});
