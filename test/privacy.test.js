import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { ADMIN_KEY, GAME, playerId, postOf, RULES, startServer } from "./server.js";

let server;
before(async () => {
  server = await startServer({ keepLog: true });
});
after(() => server.stop());

test("the log says why a message was refused or a score flagged, with the numbers of a run and nothing else that the game sent", async () => {
  const player = playerId("jan");
  const run = "score 1, starting wave 1, wave 10, 600 seconds";
  const refused = [
    ["letters", { letters: "KKK" }, run],
    ["letters", { letters: "typed-letters" }],
    ["score", { score: "typed-score" }],
    ["wave", { wave: "typed-wave" }],
    ["seconds", { seconds: "typed-seconds" }],
    ["player", { player: "typed-player" }],
  ];
  const flagged = [
    ["too-high", { score: 987_654_321 }, "score 987654321, starting wave 1, wave 10, 600 seconds"],
    ["too-fast", { start_wave: 4, wave: 9, seconds: 4.26 }, "score 1, starting wave 4, wave 9, 4 seconds"],
    ["wave", { start_wave: 11, wave: 8765 }, "score 1, starting wave 11, wave 8765, 600 seconds"],
  ];
  const game = await server.connect();
  for (const [, fields] of flagged) assert.match(await game.ask(postOf("jan", fields)), /\nflagged\t/);
  for (const [reason, fields] of refused) {
    assert.equal(await game.ask(postOf("jan", fields)), `refused\t${reason}`);
  }
  assert.equal(await game.ask("typed-text"), "refused\tmalformed");
  assert.match(await game.ask({ type: "list", rules: RULES }), /^list/);
  await game.close();

  await wait(500); // the log arrives a moment later
  const lines = server.log().split("\n").filter((line) => line.includes("Refused"));
  assert.deepEqual(
    lines.map((line) => line.match(/Refused a message for com\.kc00l\.obsi: (.*)$/)?.[1]),
    [...refused.map(([reason, , numbers]) => (numbers ? `${reason} (${numbers})` : reason)), "malformed"],
  );
  const flags = server.log().split("\n").filter((line) => line.includes("Flagged"));
  assert.deepEqual(
    flags.map((line) => line.match(/Flagged a score for com\.kc00l\.obsi: (.*)$/)?.[1]),
    flagged.map(([limit, , numbers]) => `${limit} (${numbers})`),
  );
  assert.doesNotMatch(server.log(), /KKK|typed/);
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

test("no address, nor anything that follows from one, is stored or logged", async () => {
  const guarded = await startServer({ keepLog: true, addressLimit: 6, connectionLimit: 2 });
  const post = postOf("lee", { score: 500 });
  try {
    const first = await guarded.connect(GAME, "203.0.113.80");
    await first.ask(post);
    const { connections, ...before } = await guarded.stored();
    assert.deepEqual(Object.keys(before).sort(), ["blocks", "entries", "flagged", "recordings", "reference_key", "values"]);
    assert.equal(before.entries.length, 1);

    // The same post from elsewhere changes no score, so any change would come from the address
    for (const address of ["203.0.113.81", "2001:db8:0:5::1"]) {
      const game = await guarded.connect(GAME, address);
      await guarded.connect(GAME, address);
      await assert.rejects(guarded.connect(GAME, address), /refused/, "one connection too many");
      for (let i = 0; i < 3; i++) assert.match(await game.ask(post), /^list/);
      assert.equal(await game.ask(post), "refused\ttoo-often");
    }
    await wait(1500); // in case something is stored or logged a moment later
    const { connections: open, ...later } = await guarded.stored();
    assert.deepEqual(later, before);
    assert.equal(open.length, 5);
    for (const carried of [...connections, ...open]) assert.deepEqual(Object.keys(carried), ["closeAt"]);

    const refusals = [...guarded.log().matchAll(/Refused.*/g)].map(([line]) => line);
    const each = [`Refused a connection for ${GAME}: too-many`, `Refused a message for ${GAME}: too-often`];
    assert.deepEqual(refusals, [...each, ...each]);
    assert.doesNotMatch(guarded.log(), /203\.0\.113|2001:/);
  } finally {
    await guarded.stop();
  }
});
