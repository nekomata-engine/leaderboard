import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { ADMIN_KEY, GAME, postOf, runScores, startServer } from "./server.js";

const COMMANDS = [["list"], ["blocked"], ["clear"], ["delete", "0123456789"], ["block", "0123456789"], ["unblock", "0123456789"]];
const WRONG_KEYS = [`${ADMIN_KEY}0`, ADMIN_KEY.slice(1), ADMIN_KEY.toUpperCase(), "wrong"];

let server;
before(async () => {
  server = await startServer({ adminKey: ADMIN_KEY, keepLog: true });
});
after(() => server.stop());

/** What the server at an address answers to a request that the command would send. */
const send = (origin, headers, path = GAME) =>
  fetch(new URL(`/admin/${path}`, origin), { method: "POST", headers, body: '{"action":"list"}' });

test("without the right key, every command is refused and changes nothing", async () => {
  const game = await server.connect();
  await game.ask(postOf("gil", { letters: "GIL", score: 10 }));
  const reference = (await server.scores("list")).out.match(/[0-9a-f]{10}$/m)[0];
  for (const [action, given] of COMMANDS) {
    const { code, out, err } = await runScores(
      [action, ...(given ? [reference] : []), "--server", server.origin], { ADMIN_KEY: WRONG_KEYS[0] },
    );
    assert.equal(code, 1, action);
    assert.equal(out, "", action);
    assert.match(err, /refused the key/, action);
  }
  assert.match((await server.scores("list")).out, /GIL/);
  assert.match(await game.ask(postOf("gil", { score: 11 })), /\nown\t1\t11$/);
  await game.close();
});

test("a wrong key, or none, gets the same answer whatever it asks", async () => {
  const headers = [{}, { Authorization: "" }, { Authorization: ADMIN_KEY }, { Authorization: "Bearer " }, { Authorization: "Bearer undefined" }];
  for (const given of [...headers, ...WRONG_KEYS.map((key) => ({ Authorization: `Bearer ${key}` }))]) {
    for (const path of [GAME, "com.example.other", ""]) {
      const answer = await send(server.origin, given, path);
      assert.equal(answer.status, 401, JSON.stringify([given, path]));
      assert.equal(await answer.text(), "Refused\n");
    }
  }
  const inAddress = await send(server.origin, {}, `${GAME}?key=${"x".repeat(40)}`);
  assert.equal(inAddress.status, 401);
});

test("a server without a key, or with a short one, refuses everyone", async () => {
  for (const adminKey of [undefined, "", "short"]) {
    const keyless = await startServer({ adminKey });
    try {
      for (const key of [undefined, "", "undefined", "short", ADMIN_KEY]) {
        const answer = await send(keyless.origin, key === undefined ? {} : { Authorization: `Bearer ${key}` });
        assert.equal(answer.status, 401, `the server has ${adminKey}, the request ${key}`);
      }
      assert.equal((await runScores(["list", "--server", keyless.origin], { ADMIN_KEY })).code, 1);
    } finally {
      await keyless.stop();
    }
  }
});

test("a request with the key that makes no sense is refused", async () => {
  const headers = { Authorization: `Bearer ${ADMIN_KEY}` };
  const url = new URL(`/admin/${GAME}`, server.origin);
  const bodies = [
    "", "null", "{", "{}", '{"action":"toString"}', '{"action":"list","rules":0}', '{"action":"delete"}',
    '{"action":"block","reference":"%"}', '{"action":"block","reference":["0123456789"]}',
  ];
  for (const body of bodies) assert.equal((await fetch(url, { method: "POST", headers, body })).status, 400, body);
  assert.equal((await fetch(url, { headers })).status, 405);
  assert.equal((await send(server.origin, headers, "com.example.other")).status, 404);
});

test("the key and the references are in no log", async () => {
  const { out } = await server.scores("list");
  await server.scores("block", out.match(/[0-9a-f]{10}$/m)[0]);
  await wait(500); // the log arrives a moment later
  assert.match(server.log(), /POST \/admin\//, "the log is kept");
  for (const secret of [ADMIN_KEY, WRONG_KEYS[1], out.match(/[0-9a-f]{10}$/m)[0]]) {
    assert.ok(!server.log().includes(secret));
  }
});

test("the command never sends the key unencrypted to another machine", async () => {
  for (const address of [
    "http://leaderboard.example.workers.dev", "http://localhost.example.com", "http://localhost@example.com",
    "http://127.0.0.1.example.com", "http://192.168.1.5:8787", "http://0.0.0.0:8787", "ws://example.com", "ftp://localhost", "localhost:8787", "nonsense",
  ]) {
    const { code, err } = await runScores(["list", "--server", address], { ADMIN_KEY });
    assert.equal(code, 1, address);
    assert.match(err, /https:/, address);
    assert.ok(!err.includes(ADMIN_KEY));
  }
});

test("the command doesn't follow a redirect or use a proxy for this machine", async () => {
  const seen = [];
  const other = createServer((request, response) => {
    seen.push(request.url);
    response.end("[]");
  }).listen(0, "127.0.0.1");
  const redirecting = createServer((_, response) => {
    response.writeHead(307, { Location: `http://127.0.0.1:${other.address().port}/` }).end();
  }).listen(0, "127.0.0.1");
  await wait(50);
  try {
    const proxy = `http://127.0.0.1:${other.address().port}`;
    const env = { ADMIN_KEY, NODE_USE_ENV_PROXY: "1", HTTP_PROXY: proxy, http_proxy: proxy };
    const address = `http://127.0.0.1:${redirecting.address().port}`;
    const { code, err } = await runScores(["list", "--server", address], env);
    assert.equal(code, 1);
    assert.match(err, /307/);
    assert.deepEqual(seen, []);
  } finally {
    other.close();
    redirecting.close();
  }
});

test("the command reads this machine's key from .dev.vars, and never sends that one elsewhere", async () => {
  const folder = await mkdtemp(join(tmpdir(), "leaderboard-"));
  try {
    await writeFile(join(folder, ".dev.vars"), `ADMIN_KEY=${ADMIN_KEY}\n`);
    assert.equal((await runScores(["list", "--server", server.origin], {}, folder)).code, 0);
    const online = await runScores(["list", "--server", "https://127.0.0.1:1"], {}, folder);
    assert.equal(online.code, 1);
    assert.match(online.err, /ADMIN_KEY/);
  } finally {
    await rm(folder, { recursive: true });
  }
});

test("a mistake in the command explains itself", async () => {
  const env = { ADMIN_KEY };
  const at = ["--server", server.origin];
  for (const args of [[], ["help"], ["toString"], ["delete"], ["block", "xyz"], ["list", "extra"], ["list", "--key", "k"], ["list", "--rules", "two"], ["clear", "0123456789"], ["list", "--online"]]) {
    const { code, err } = await runScores([...args, ...at], env);
    assert.equal(code, 1, args.join(" "));
    assert.match(err, /npm run scores -- list/, args.join(" "));
    assert.doesNotMatch(err, /\n +at /, "no stack trace");
  }
  assert.match((await runScores(["list", "--game", "com.example.other", ...at], env)).err, /com\.example\.other/);
  assert.match((await runScores(["list", "--server", "http://127.0.0.1:1"], env)).err, /npm start/);
});
