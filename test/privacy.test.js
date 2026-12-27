import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { playerId, postOf, RULES, startServer } from "./server.js";

let server;
before(async () => {
  server = await startServer({ keepLog: true });
});
after(() => server.stop());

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
