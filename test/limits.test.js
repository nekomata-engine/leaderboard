import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { GAME, playerId, postOf, RULES, startServer } from "./server.js";

const LIST = { type: "list", rules: RULES };
const TOO_OFTEN = "refused\ttoo-often";
const WINDOW = 10_000;

let server;
before(async () => {
  server = await startServer({ playerLimit: 3, addressLimit: 8, keepLog: true });
});
after(() => server.stop());

/** Waits until the counts of the tests before are over. */
const nextWindow = () => wait(WINDOW + 200);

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

test("a connection still has a limit after the server slept and forgot its address", { timeout: 40_000 }, async () => {
  const game = await server.connect(GAME, "203.0.113.5");
  await wait(13_000); // it sleeps after 10 seconds in which nobody sends anything
  for (let i = 0; i < 8; i++) assert.match(await game.ask(LIST), /^list/);
  assert.equal(await game.ask(LIST), TOO_OFTEN);
  await game.close();
});

test("a flood is logged once, and no address ever is", async () => {
  await wait(500); // the log arrives a moment later
  assert.equal(server.log().match(/Refused a message for com\.kc00l\.obsi: too-often/g).length, 3);
  assert.equal(server.log().match(/Refused a connection for com\.kc00l\.obsi: too-often/g).length, 1);
  assert.doesNotMatch(server.log(), /192\.0\.2|198\.51|203\.0|2001:/);
});
