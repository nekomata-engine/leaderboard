/** Limits on how often someone can send. They are in memory only: nothing here is stored or logged. */
import { Refusal } from "./messages.js";

// The server can sleep, and forget all counts, once nobody has sent anything for
// 10 seconds. Short windows are over by then, but a day's count starts again too early.
export const SHORT = 10_000;
export const DAY = 24 * 60 * 60 * 1000;

export class TooOften extends Refusal {
  /** @param {boolean} first whether it's the first time in this window, the only one worth logging */
  constructor(first) {
    super("too-often");
    this.first = first;
  }
}

/** Counts in windows of a fixed length. The first count after a window starts the next one. */
export class Limits {
  counts = new Map();
  windowEnd = 0;

  /** @param {number} duration of a window, in milliseconds */
  constructor(duration) {
    this.duration = duration;
  }

  /**
   * Counts one more message or connection.
   *
   * @param {string} source who it's from
   * @param {number} limit how many one source can send in a window
   * @throws {TooOften}
   */
  count(source, limit) {
    const now = Date.now();
    if (now >= this.windowEnd) {
      this.counts.clear();
      this.windowEnd = now + this.duration;
    }
    const count = (this.counts.get(source) ?? 0) + 1;
    this.counts.set(source, count);
    if (count > limit) throw new TooOften(count === limit + 1);
  }
}

/**
 * What an address counts as. A home usually has a whole IPv6 network, so for IPv6
 * it's the network: the first four of the address's eight groups.
 *
 * @param {string} address
 */
export function network(address) {
  if (!address.includes(":")) return address;
  const [start, end] = address.split("::").map((part) => part.split(":").filter(Boolean));
  const zeros = end ? Array(Math.max(8 - start.length - end.length, 0)).fill("0") : [];
  return [...start, ...zeros, ...(end ?? [])].slice(0, 4).join(":");
}
