import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { GAME, playerId, postOf, RULES, startServer } from "./server.js";

const LIST = { type: "list", rules: RULES };
const TOO_OFTEN = "refused\ttoo-often";
const WINDOW = 10_000;
/** The server sleeps after 10 seconds in which nobody sends anything. */
const SLEEP = 13_000;

let server;
before(async () => {
  server = await startServer({ playerLimit: 3, addressLimit: 8, keepLog: true });
});
after(() => server.stop());

/** Waits until the counts of the tests before are over. Someone else sends meanwhile, or the server would sleep. */
async function nextWindow() {
  await wait(WINDOW / 2);
  const other = await server.connect(GAME, "192.0.2.99");
  await other.ask(LIST);
  await other.close();
  await wait(WINDOW / 2 + 200);
}

test("a player who sends too often is refused from every address, and others aren't", async () => {
  const game = await server.connect(GAME, "192.0.2.1");
  const elsewhere = await server.connect(GAME, "192.0.2.2");
  for (const score of [100, 200, 300]) assert.match(await game.ask(postOf("ann", { score })), /^list/);
  assert.equal(await game.ask(postOf("ann", { score: 400 })), TOO_OFTEN);
  assert.equal(await elsewhere.ask({ ...LIST, player: playerId("ann") }), TOO_OFTEN);
  assert.match(await elsewhere.ask(postOf("ben", { score: 50 })), /\t300\n/, "the refused score isn't in the list");

  const removal = { type: "remove", rules: RULES, player: playerId("ann") };
  assert.equal(await elsewhere.ask(removal), TOO_OFTEN);

  await nextWindow();
  assert.match(await game.ask(postOf("ann", { score: 400 })), /\nown\t1\t400$/, "later");
  assert.doesNotMatch(await elsewhere.ask(removal), /own|400/, "the removal, later");
  await Promise.all([game.close(), elsewhere.close()]);
});

test("an address that sends too often is refused, whoever it says it is", async () => {
  await nextWindow();
  const address = "198.51.100.7";
  const game = await server.connect(GAME, address);
  for (let i = 0; i < 6; i++) assert.match(await game.ask(postOf(`many ${i}`, { letters: "MNY" })), /^list/);
  assert.equal(await game.ask("not even a request"), "refused\tmalformed");
  assert.equal(await game.ask(postOf("many 7", {})), TOO_OFTEN);
  assert.equal(await game.ask("not even a request"), TOO_OFTEN);
  await assert.rejects(server.connect(GAME, address), /refused/, "a new connection");

  const other = await server.connect(GAME, "198.51.100.8");
  assert.match(await other.ask(LIST), /^list/, "another address");
  await Promise.all([game.close(), other.close()]);
});

test("the addresses of one IPv6 network count as one", async () => {
  await nextWindow();
  const one = await server.connect(GAME, "2001:db8:0:7::1");
  for (let i = 0; i < 7; i++) await one.ask(LIST);
  await assert.rejects(server.connect(GAME, "2001:db8::7:ffff:0:0:2"), /refused/, "the same network");
  const other = await server.connect(GAME, "2001:db8:0:8::1");
  await Promise.all([one.close(), other.close()]);
});

test("a connection is closed once the server slept and forgot its address, and a new one works", { timeout: 40_000 }, async () => {
  const [quiet, sender] = [await server.connect(GAME, "203.0.113.5"), await server.connect(GAME, "203.0.113.5")];
  await sender.ask(LIST);
  await wait(SLEEP);
  await assert.rejects(sender.ask(LIST), /closed/, "a message from before the sleep");
  assert.deepEqual(await sender.closed, { code: 1000, reason: "idle", wasClean: true });
  assert.deepEqual(await quiet.closed, { code: 1000, reason: "idle", wasClean: true });

  const again = await server.connect(GAME, "203.0.113.5");
  assert.match(await again.ask(LIST), /^list/);
  await again.close();
});

test("a flood is logged once, and no address ever is", async () => {
  await wait(500); // the log arrives a moment later
  assert.equal(server.log().match(/Refused a message for com\.kc00l\.obsi: too-often/g).length, 2);
  assert.equal(server.log().match(/Refused a connection for com\.kc00l\.obsi: too-often/g).length, 1);
  assert.doesNotMatch(server.log(), /192\.0\.2|198\.51|203\.0|2001:/);
});

test("an address has a limit for the whole day, until the server sleeps", { timeout: 60_000 }, async () => {
  const guarded = await startServer({ addressDayLimit: 5, keepLog: true });
  const address = "2001:db8:0:9::1";
  try {
    const game = await guarded.connect(GAME, address);
    for (let i = 0; i < 2; i++) assert.match(await game.ask(LIST), /^list/);
    for (let i = 0; i < 2; i++) { // twice 6 seconds: past a window of 10 seconds, without a sleep
      await wait(6000);
      assert.match(await game.ask(LIST), /^list/);
    }
    for (let i = 0; i < 3; i++) assert.equal(await game.ask(LIST), TOO_OFTEN);
    await assert.rejects(guarded.connect(GAME, address), /refused/, "a new connection");
    const other = await guarded.connect(GAME, "2001:db8:0:a::1");
    assert.match(await other.ask(LIST), /^list/, "another address");
    await wait(500); // the log arrives a moment later
    assert.equal(guarded.log().match(/Refused .* too-often/g).length, 1);
    assert.doesNotMatch(guarded.log(), /2001:/);

    await wait(SLEEP);
    const later = await guarded.connect(GAME, address);
    assert.match(await later.ask(LIST), /^list/, "after a sleep");
  } finally {
    await guarded.stop();
  }
});

test("an address can have only so many connections open", async () => {
  const guarded = await startServer({ connectionLimit: 2 });
  const address = "203.0.113.9";
  try {
    const first = await guarded.connect(GAME, address);
    await guarded.connect(GAME, address);
    await assert.rejects(guarded.connect(GAME, address), /refused/, "one too many");
    await guarded.connect(GAME, "203.0.113.10");
    await first.close();
    await guarded.connect(GAME, address);
  } finally {
    await guarded.stop();
  }
});

test("a message that changes nothing writes nothing", async () => {
  const guarded = await startServer();
  try {
    const game = await guarded.connect();
    const post = postOf("ann", { letters: "ANN", score: 500 });
    await game.ask(post);
    assert.ok((await guarded.usage()).written > 0, "a new entry");
    const fake = { ...post, score: 999_999_999 };
    await game.ask(fake);
    await guarded.usage();
    const change = { rules: RULES, player: playerId("ann") };
    const unknown = { rules: RULES, player: playerId("ben") };
    for (const message of [
      post, fake, { ...post, score: 400, letters: "LOW" }, { ...change, type: "letters", letters: "ANN" },
      { ...unknown, type: "letters", letters: "BEN" }, { ...unknown, type: "remove" }, { ...change, type: "list" },
    ]) {
      await game.ask(message);
      assert.equal((await guarded.usage()).written, 0, JSON.stringify(message));
    }
    await game.close();
  } finally {
    await guarded.stop();
  }
});
