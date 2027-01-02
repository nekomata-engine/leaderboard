/**
 * Checks that a server takes, lists and removes scores, by doing that as a made-up player of each game:
 * node bin/check-live.js [server] [--tries <number>]
 * Without a server it's the online one, where GitHub runs this after each deploy.
 */
import { randomBytes } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { parseArgs } from "node:util";
import { GAMES, needsRecording } from "../src/games.js";
import { ONLINE } from "./online.js";

const PATIENCE = 15_000;
const PAUSE = 10_000;

/** The lowest score there is, so that it's in nobody's way for the moment that it's in the list. */
const SCORE = 1;
const OWN_PLACE = new RegExp(`^own\\t\\d+\\t${SCORE}$`, "m");

const { values, positionals } = parseArgs({ options: { tries: { type: "string", default: "6" } }, allowPositionals: true });
const server = (positionals[0] ?? ONLINE).replace(/^http/, "ws");

const results = await Promise.all(Object.entries(GAMES).map(([id, game]) => check(id, game, Number(values.tries))));
if (results.includes(false)) process.exitCode = 1;

/** A deploy closes connections and takes a moment to arrive everywhere, so this tries again. Each try also removes what an earlier one left. */
async function check(id, game, tries) {
  const player = randomBytes(16).toString("hex");
  for (let left = tries - 1; ; left--) {
    try {
      await play(id, game, player);
      console.log(`${id}: ok`);
      return true;
    } catch (error) {
      if (left <= 0) {
        console.error(`${id}: ${error.message}`);
        return false;
      }
      await wait(PAUSE);
    }
  }
}

/** Posts a score, looks for it and removes it. For a game that needs recordings, it only asks for the list. */
async function play(id, { rules, secondsPerWave, ...game }, player) {
  const { ask, close } = await connect(`${server}/${id}`);
  const list = () => ask({ type: "list", rules, player });
  try {
    if (needsRecording(game, rules)) return expect("the list", await list(), /^list/);
    const run = { letters: "TST", score: SCORE, start_wave: 1, wave: 1, seconds: secondsPerWave };
    expect("a post", await ask({ type: "post", rules, player, ...run }), OWN_PLACE);
    expect("the list after a post", await list(), OWN_PLACE);
    expect("a removal", await ask({ type: "remove", rules, player }), /^removed$/m);
    expect("the list after a removal", await list(), /^list(?![^]*^own\t)/m);
  } finally {
    close();
  }
}

/** Says what went wrong without the answer, which holds other players' scores. */
function expect(what, answer, pattern) {
  if (pattern.test(answer)) return;
  const reason = answer.startsWith("refused\t") ? answer.replace("\t", ": ") : "not the answer it should be";
  throw new Error(`${what}: ${reason}`);
}

/** @returns {Promise<{ ask: (message: object) => Promise<string>, close: () => void }>} */
function connect(url) {
  const socket = new WebSocket(url);
  const answerTo = (begin, event, problem) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(problem)), PATIENCE);
      const settle = (finish) => (value) => {
        clearTimeout(timer);
        finish(value);
      };
      socket[event] = settle(resolve);
      socket.onerror = socket.onclose = settle(() => reject(new Error(problem)));
      begin();
    });
  return answerTo(() => {}, "onopen", "no connection").then(() => ({
    ask: async (message) => (await answerTo(() => socket.send(JSON.stringify(message)), "onmessage", "no answer")).data,
    close: () => socket.close(),
  }));
}
