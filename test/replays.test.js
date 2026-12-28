/** The daily job, from a recording that a small game made to what happens to its score. */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { connect } from "../bin/client.js";
import { DEV_GAMES } from "../dev/games.js";
import { collect } from "../replays/collect.js";
import { downloadEngine } from "../replays/downloads.js";
import { replay } from "../replays/replay.js";
import { settle } from "../replays/settle.js";
import { GAMES } from "../src/games.js";
import { ADMIN_KEY, playerId, postOf, startServer } from "./server.js";

const run = promisify(execFile);

const [REPORTS, DELETES] = Object.keys(DEV_GAMES);
const REPLAY_GAME = fileURLToPath(new URL("replay-game", import.meta.url));

const canReplay = process.platform === "linux" && process.arch === "x64" && existsSync("/usr/bin/bwrap");
const options = canReplay ? {} : { skip: "it needs Linux on x64 and bubblewrap" };

let server, about, temporary;
before(async () => {
  temporary = mkdtempSync(join(tmpdir(), "replays-"));
  server = await startServer({ adminKey: ADMIN_KEY });
  process.env.ADMIN_KEY = ADMIN_KEY;
  about = connect({ server: server.origin }).about;
});
after(async () => {
  await server.stop();
  rmSync(temporary, { recursive: true });
});

/** Puts the small game in a git repository, as if it was on GitHub. */
async function publishGame(host) {
  const folder = join(host, "example/replay-game");
  cpSync(REPLAY_GAME, folder, { recursive: true });
  const git = async (...args) => (await run("git", ["-C", folder, "-c", "user.name=Test", "-c", "user.email=test@example.com", ...args])).stdout;
  await git("init", "--quiet");
  await git("add", ".");
  await git("commit", "--quiet", "--no-gpg-sign", "-m", "The game");
  return (await git("rev-parse", "HEAD")).trim();
}

/** The made-up games, with their versions at a commit that exists. */
function gamesAt(commit) {
  const games = structuredClone(DEV_GAMES);
  for (const { replays } of Object.values(games)) {
    for (const version of Object.values(replays.versions)) version.commit = commit;
  }
  return games;
}

/** @returns {Promise<Record<string, string>>} what the maintainer's list says of each entry's replay, by letters */
async function states(game) {
  const { out } = await server.scores("list", "--game", game);
  assert.match(out, /REPLAY\n/);
  const lines = out.trim().split("\n").slice(1).map((line) => line.trim().split(/ {2,}/));
  return Object.fromEntries(lines.map((columns) => [columns[1], columns.at(-1)]));
}

test("a real recording confirms its score, and what a recording doesn't confirm is reported or deleted", options, async () => {
  const commit = await publishGame(temporary);
  const games = gamesAt(commit);
  const engine = await downloadEngine("4.2.0", join(temporary, "engine"));
  const { stdout } = await run(engine, ["check", REPLAY_GAME]);
  const played = JSON.parse(stdout.match(/^played\t(\{[^]*?\n\})/m)[1]);
  const real = { rules: 3, version: "1.0.0", ...played };
  const secret = join(temporary, "secret");
  cpSync(join(REPLAY_GAME, "main.lua"), secret);

  const posts = {
    [REPORTS]: {
      ANN: real,
      BOB: { ...real, score: real.score + 1 },
      CAT: { ...real, wave: real.wave - 1 },
      DAN: { ...real, seconds: real.seconds + 1 },
      EVE: { ...real, recording: "return os.exit(0) -- no recording" },
      FAY: { ...real, recording: "7 1 999999999999" },
      GUS: { ...real, version: "silent" },
      JOY: { ...real, version: "greedy" },
      HAL: { ...real, version: "lost" },
      IVY: { ...real, version: "nosy", recording: `${secret}\n/home\n/etc/passwd\n`, score: 10, start_wave: 1, wave: 3, seconds: 60 },
    },
    [DELETES]: {
      ANN: real,
      BOB: { ...real, score: real.score + 1 },
      CAT: { ...real, score: real.score - 1 },
      DAN: { ...real, score: real.score - 2 },
      EVE: { ...real, recording: "nothing" },
    },
  };
  for (const [game, players] of Object.entries(posts)) {
    const connection = await server.connect(game);
    for (const [letters, fields] of Object.entries(players)) {
      assert.match(await connection.ask(postOf(letters, { ...fields, letters })), /^list/, letters);
    }
    await connection.close();
  }

  const folder = join(temporary, "job");
  mkdirSync(folder);
  const { waiting } = await collect(games, about, folder);
  assert.equal(waiting.length, 15);
  await replay(games, folder, { host: temporary, seconds: 5 });

  // While the job runs, two players beat their score and one removes theirs
  const connection = await server.connect(DELETES);
  await connection.ask(postOf("ANN", { ...real, letters: "ANN", score: real.score + 10 }));
  await connection.ask(postOf("CAT", { ...real, letters: "CAT", score: real.score + 11 }));
  await connection.ask({ type: "remove", rules: 3, player: playerId("DAN") });

  const said = [];
  const { untried } = await settle(games, about, folder, (line) => said.push(line));
  const summary = said.join("\n");
  const lineOf = (game, letters) => said.find((line) => line.startsWith(game) && line.includes(` ${letters} `));

  assert.equal(untried, 1);
  assert.deepEqual(await states(REPORTS), {
    ANN: "checked", BOB: "waiting", CAT: "waiting", DAN: "waiting", EVE: "waiting", FAY: "waiting", GUS: "waiting",
    HAL: "waiting", IVY: "checked", JOY: "waiting",
  }, summary);
  assert.match(lineOf(REPORTS, "BOB"), new RegExp(`MISMATCH, only reported .*score ${real.score + 1}.*score ${real.score},`));
  assert.match(lineOf(REPORTS, "EVE"), /MISMATCH.*failed/);
  assert.match(lineOf(REPORTS, "FAY"), /MISMATCH.*too long/);
  assert.match(lineOf(REPORTS, "GUS"), /MISMATCH.*0 results/);
  assert.match(lineOf(REPORTS, "JOY"), /MISMATCH.*failed/);
  assert.match(lineOf(REPORTS, "HAL"), /couldn't be tried.*lost\.lua/);
  const kept = await server.recordings(REPORTS);
  assert.equal(kept.length, 8, "the recordings of checked entries are gone");

  assert.deepEqual(await states(DELETES), { ANN: "waiting", CAT: "waiting" }, summary);
  assert.match(lineOf(DELETES, "BOB"), /MISMATCH, deleted/);
  for (const letters of ["ANN", "CAT", "DAN"]) assert.match(lineOf(DELETES, letters), /left alone/);
  assert.match(await connection.ask(postOf("BOB", { ...real, letters: "BOB" })), /\tBOB\t/, "not blocked");
  await connection.close();

  for (const { player, recording } of kept) {
    assert.ok(!summary.includes(player) && !summary.includes(recording), "a player's hash or a recording in the log");
  }
  for (const { reference } of waiting) assert.ok(!summary.includes(reference), "a reference in the log");

  // Next time, only what is still open
  const next = join(temporary, "next");
  mkdirSync(next);
  const letters = (await collect(games, about, next)).waiting.map((entry) => entry.letters).sort();
  assert.deepEqual(letters, ["ANN", "BOB", "BOB", "CAT", "CAT", "DAN", "EVE", "FAY", "GUS", "HAL", "JOY"]);
});

test("when a download fails, nothing is held against the score", options, async () => {
  const game = await server.connect(DELETES);
  await game.ask(postOf("tom", { rules: 3, wave: 3, score: 3000, letters: "TOM", recording: "1 1 1", version: "1.0.0" }));
  await game.close();
  const folder = join(temporary, "offline");
  mkdirSync(folder);
  const { waiting } = await collect(gamesAt("1".repeat(40)), about, folder);
  await replay(gamesAt("1".repeat(40)), folder, { host: join(temporary, "nowhere") });
  const said = [];
  const { untried } = await settle(gamesAt("1".repeat(40)), about, folder, (line) => said.push(line));
  assert.equal(untried, waiting.length);
  assert.match(said.join("\n"), /TOM 3000: couldn't be tried \(no example\/replay-game/);
  assert.equal((await states(DELETES)).TOM, "waiting");
});

test("replays that stopped halfway, or had no time left, are tried again", options, async () => {
  const games = gamesAt("1".repeat(40));
  const folder = join(temporary, "halfway");
  mkdirSync(folder);
  const { waiting } = await collect(games, about, folder);
  const lines = async () => {
    const said = [];
    assert.equal((await settle(games, about, folder, (line) => said.push(line))).untried, waiting.length);
    return said;
  };
  assert.ok(waiting.length > 0);
  for (const line of await lines()) assert.match(line, /couldn't be tried \(the replays stopped before it\)/);
  await replay(games, folder, { host: "nowhere", secondsInAll: -1 });
  for (const line of await lines()) assert.match(line, /couldn't be tried \(no time was left\)/);
});

test("a recording is only given for the entry it belongs to", async () => {
  const game = await server.connect(REPORTS);
  const post = postOf("uma", { rules: 3, wave: 3, score: 2900, letters: "UMA", recording: "first", version: "1.0.0" });
  await game.ask(post);
  const ask = about(REPORTS);
  const { reference, score, date } = (await ask({ action: "waiting" })).find(({ letters }) => letters === "UMA");
  const recording = { action: "recording", reference, entry: { score, date } };
  assert.equal(await ask(recording), "first");
  await game.ask({ ...post, score: 2901, recording: "second" });
  assert.equal(await ask(recording), null);
  await assert.rejects(ask({ ...recording, entry: undefined }), /status 400/);
  await assert.rejects(ask({ ...recording, action: "confirm", entry: { score } }), /status 400/);
  await game.close();
});

test("only the ten best scores under the current rules are checked, and those without a recording are pointed out", async () => {
  const entries = Array.from({ length: 11 }, (_, i) => ({ player: `best-${i}`, rules: 4, score: 5000 - i }));
  await server.fill(entries, REPORTS);
  const games = { [REPORTS]: { ...DEV_GAMES[REPORTS], rules: 4 } };
  const folder = join(temporary, "unrecorded");
  mkdirSync(folder);
  const { waiting, notes } = await collect(games, about, folder);
  assert.deepEqual(waiting, []);
  assert.equal(notes.length, 10);
  assert.match(notes[0], /rank 1, AAA 5000: has no recording/);
});

test("without a game that needs recordings, nothing asks the server or downloads", async () => {
  const folder = join(temporary, "nothing");
  mkdirSync(folder);
  const plain = Object.fromEntries(Object.entries(GAMES).map(([id, game]) => [id, { ...game, replays: undefined }]));
  const early = { [REPORTS]: { ...DEV_GAMES[REPORTS], rules: 1 } };
  const { waiting, notes } = await collect({ ...plain, ...early }, () => assert.fail("asked the server"), folder);
  assert.deepEqual([waiting, notes], [[], []]);
  await replay(plain, folder, { host: "nowhere" });
  assert.deepEqual(readdirSync(join(folder, "downloads")), []);
});

test("in the workflow, the step that runs games gets no secret", () => {
  const workflow = readFileSync(new URL("../.github/workflows/replays.yml", import.meta.url), "utf8");
  const [head, ...steps] = workflow.split(/\n {6}- /);
  assert.doesNotMatch(head, /secrets/);
  const withKey = steps.filter((step) => step.includes("secrets."));
  assert.deepEqual(withKey.map((step) => step.match(/bin\/replays\.js (\w+)/)?.[1]), ["collect", "settle"]);
  assert.equal(steps.filter((step) => step.includes("bin/replays.js replay")).length, 1);
});
