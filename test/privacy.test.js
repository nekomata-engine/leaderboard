import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { ADMIN_KEY, GAME, playerId, postOf, RULES, startServer } from "./server.js";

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

test("with limits, blocks and the command together, nothing holds an id, its hash or an address", async () => {
  const guarded = await startServer({ keepLog: true, adminKey: ADMIN_KEY, playerLimit: 6, addressLimit: 12 });
  const address = "203.0.113.77";
  const player = playerId("kim");
  const said = [];
  try {
    const game = await guarded.connect(GAME, address);
    const ask = async (message) => said.push(await game.ask(message));
    const command = async (...args) => {
      const { out, err } = await guarded.scores(...args);
      said.push(out, err);
      return out;
    };
    const post = postOf("kim", { letters: "KIM", score: 500 });
    const change = { rules: RULES, player };
    await ask(post);
    const [{ player: hash }] = await guarded.entries();
    const reference = (await command("list")).match(/[0-9a-f]{10}$/m)[0];
    await ask({ ...change, type: "letters", letters: "KKK" });
    await command("delete", reference);
    await command("delete", reference);
    await ask(post);
    await command("block", reference);
    await ask(post);
    await ask({ ...change, type: "remove" });
    await command("blocked");
    await command("unblock", reference);
    for (let i = 0; i < 6; i++) await ask({ ...change, type: "remove" });
    await assert.rejects(guarded.connect(GAME, address));
    await game.close();

    await wait(500); // the log arrives a moment later
    const refusals = [...guarded.log().matchAll(/Refused a (\w+ for \S+: [a-z-]+)/g)].map(([, refusal]) => refusal);
    assert.deepEqual(refusals, [
      `message for ${GAME}: letters`, `message for ${GAME}: blocked`, `message for ${GAME}: too-often`,
      `connection for ${GAME}: too-often`,
    ]);
    for (const secret of [player, hash, address]) {
      assert.ok(!said.join("\n").includes(secret), "an answer or the command");
      assert.ok(!guarded.log().includes(secret), "the log");
    }
    assert.ok(!said.join("\n").includes(ADMIN_KEY) && !guarded.log().includes(ADMIN_KEY), "the key");
    assert.ok(!guarded.log().includes(reference), "a reference in the log");
  } finally {
    await guarded.stop();
  }
});
