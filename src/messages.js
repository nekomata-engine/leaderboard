/** What games send and what they get back. The README describes both. */

const MAX_BYTES = 1024;

export class Refusal extends Error {}

/**
 * @param {string | ArrayBuffer} message
 * @param {number} currentRules the game's current rules version
 * @returns {{ type: "list", rules: number }}
 * @throws {Refusal} with the reason, one word
 */
export function readRequest(message, currentRules) {
  if (typeof message !== "string") throw new Refusal("malformed");
  // A string's bytes are never fewer than its length, so this measures only short ones
  if (message.length > MAX_BYTES || new TextEncoder().encode(message).length > MAX_BYTES) {
    throw new Refusal("too-long");
  }

  let request;
  try {
    request = JSON.parse(message);
  } catch {
    throw new Refusal("malformed");
  }
  if (request?.type !== "list") throw new Refusal("malformed");

  const { type, rules } = request;
  if (!Number.isInteger(rules) || rules < 1 || rules > currentRules) throw new Refusal("rules");
  return { type, rules };
}

/** @param {{ letters: string, score: number }[]} entries best first */
export function listAnswer(entries) {
  return ["list", ...entries.map(({ letters, score }, i) => `entry\t${i + 1}\t${letters}\t${score}`)].join("\n");
}

/** @param {string} reason */
export function refusedAnswer(reason) {
  return `refused\t${reason}`;
}
