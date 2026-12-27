/** Limits on how often someone can send. Nobody is named here: a source is a hash. */
import { Refusal } from "./messages.js";

// The server can sleep, and forget all counts, once nobody has sent anything for
// 10 seconds. By then these windows are over too, so sleeping gives nothing away.
const WINDOW = 10_000;
const DAY = 24 * 60 * 60 * 1000;
/** How long the day's counts wait to be stored, so that one row holds many messages. */
const STORE_DELAY = 1000;

export class TooOften extends Refusal {
  /** @param {boolean} first whether it's the first time in this window, the only one worth logging */
  constructor(first) {
    super("too-often");
    this.first = first;
  }
}

/** Counts in windows of 10 seconds, in memory only. */
export class Limits {
  counts = new Map();
  windowEnd = 0;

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
      this.windowEnd = now + WINDOW;
    }
    const count = (this.counts.get(source) ?? 0) + 1;
    this.counts.set(source, count);
    if (count > limit) throw new TooOften(count === limit + 1);
  }
}

/**
 * Counts from midnight to midnight UTC, like the free plan. The server sleeps
 * many times in a day, so these counts are stored. Those of an earlier day are
 * deleted with the first count of a new one.
 */
export class DayLimit {
  day = 0;
  /** @type {Map<string, number>} the counts that are known without looking in the storage */
  counts = new Map();
  /** @type {Set<string>} the sources whose count isn't stored yet */
  changed = new Set();
  timer = undefined;

  /** @param {SqlStorage} sql */
  constructor(sql) {
    this.sql = sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS day_counts (
        day INTEGER NOT NULL,
        source TEXT NOT NULL,
        count INTEGER NOT NULL,
        PRIMARY KEY (day, source)
      ) WITHOUT ROWID
    `);
  }

  /**
   * Counts one more message or connection.
   *
   * @param {string} source who it's from
   * @param {number} limit how many one source can send in a day
   * @throws {TooOften}
   */
  count(source, limit) {
    const day = Math.floor(Date.now() / DAY);
    if (day !== this.day) this.start(day);
    const count = (this.counts.get(source) ?? this.stored(source)) + 1;
    if (count > limit + 1) throw new TooOften(false); // more would only cost more rows
    this.counts.set(source, count);
    this.changed.add(source);
    this.timer ??= setTimeout(() => this.store(), STORE_DELAY);
    if (count > limit) throw new TooOften(true);
  }

  start(day) {
    this.day = day;
    this.counts.clear();
    this.changed.clear();
    this.sql.exec("DELETE FROM day_counts WHERE day < ?", day);
  }

  stored(source) {
    return this.sql.exec("SELECT count FROM day_counts WHERE day = ? AND source = ?", this.day, source).toArray()[0]?.count ?? 0;
  }

  store() {
    this.timer = undefined;
    for (const source of this.changed) {
      this.sql.exec("INSERT OR REPLACE INTO day_counts VALUES (?, ?, ?)", this.day, source, this.counts.get(source));
    }
    this.changed.clear();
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
