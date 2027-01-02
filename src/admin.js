/** What the maintainer's command (`bin/scores.js`) and the daily job (`bin/replays.js`) ask of a leaderboard, and who may ask. */
import { GAMES, isListed } from "./games.js";

export const ADMIN_PATH = "/admin/";

/** A shorter key counts as none, so that a careless one can't be guessed. */
const MIN_KEY_LENGTH = 32;

export const REFERENCE_LENGTH = 10;

/** How a reference looks (`Moderation.reference`). */
export const REFERENCE = new RegExp(`^[0-9a-f]{${REFERENCE_LENGTH}}$`);

/**
 * @typedef {object} Fields
 * @property {string} action a key of ACTIONS
 * @property {number} rules whose list it's about, the current one unless the request says so
 * @property {string} [reference] of a player. The actions in WITHOUT_REFERENCE do without it.
 * @property {EntryKey} [entry] of theirs that is meant. When they have replaced it, nothing happens
 *
 * @typedef {{ score: number, date: number }} EntryKey what tells an entry from the player's earlier and later ones
 */

/**
 * What can be asked. Each gets the game's moderation and the fields of the request.
 *
 * @type {Record<string, (moderation: import("./moderation.js").Moderation, fields: Fields) => unknown>}
 */
const ACTIONS = {
  list: (moderation, { rules }) => moderation.list(rules),
  flagged: (moderation, { rules }) => moderation.listFlagged(rules),
  accept: (moderation, { reference, rules, entry }) => moderation.accept(reference, rules, entry),
  reject: (moderation, { reference, rules, entry }) => moderation.reject(reference, rules, entry),
  delete: (moderation, { reference, rules, entry }) => moderation.delete(reference, rules, entry),
  block: (moderation, { reference }) => moderation.block(reference),
  unblock: (moderation, { reference }) => moderation.unblock(reference),
  blocked: (moderation) => moderation.blocked(),
  waiting: (moderation, { rules }) => moderation.waiting(rules),
  recording: (moderation, { reference, rules, entry }) => moderation.recording(reference, rules, entry),
  confirm: (moderation, { reference, rules, entry }) => moderation.confirm(reference, rules, entry),
};

const WITHOUT_REFERENCE = ["list", "flagged", "blocked", "waiting"];
const WITH_ENTRY = ["accept", "reject", "recording", "confirm"];

/**
 * Answers a request to `/admin/<game id>`. Without the right key the answer is
 * the same whatever was asked, so it says nothing about the server.
 */
export async function answerAdmin(request, env) {
  if (!(await hasKey(request, env.ADMIN_KEY))) return new Response("Refused\n", { status: 401 });
  const game = new URL(request.url).pathname.slice(ADMIN_PATH.length);
  if (!isListed(game)) return new Response("Unknown game\n", { status: 404 });
  if (request.method !== "POST") return new Response("Send a POST\n", { status: 405, headers: { Allow: "POST" } });

  const fields = readFields(await request.text(), GAMES[game].rules);
  if (!fields) return new Response("Malformed\n", { status: 400 });
  return Response.json(await env.LEADERBOARDS.getByName(game).moderate(fields));
}

/** @param {Fields} fields that `readFields` returned */
export function moderate(moderation, { action, ...fields }) {
  return ACTIONS[action](moderation, fields);
}

/** @param {string | undefined} key the server's own key. Without one, nobody has it. */
async function hasKey(request, key) {
  if (typeof key !== "string" || key.length < MIN_KEY_LENGTH) return false;
  const given = request.headers.get("Authorization") ?? "";
  // Hashes have the same length whatever was sent, which the comparison needs
  const [a, b] = await Promise.all([given, `Bearer ${key}`].map(sha256));
  return crypto.subtle.timingSafeEqual(a, b);
}

function sha256(text) {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
}

/** @returns {Fields | undefined} nothing when something is wrong in it */
function readFields(body, currentRules) {
  let fields;
  try {
    fields = JSON.parse(body);
  } catch {
    return undefined;
  }
  const { action, rules = currentRules, reference, entry } = fields ?? {};
  if (typeof action !== "string" || !Object.hasOwn(ACTIONS, action)) return undefined;
  if (!Number.isSafeInteger(rules) || rules < 1) return undefined;
  if (!WITHOUT_REFERENCE.includes(action) && !(typeof reference === "string" && REFERENCE.test(reference))) return undefined;
  if (entry === undefined ? WITH_ENTRY.includes(action) : !isEntryKey(entry)) return undefined;
  return { action, rules, reference, entry };
}

function isEntryKey(value) {
  return Number.isSafeInteger(value?.score) && Number.isSafeInteger(value.date);
}
