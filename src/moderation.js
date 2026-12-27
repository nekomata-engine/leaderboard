import { hex } from "./hex.js";

/** `REFERENCE` in `admin.js` says the same. */
const REFERENCE_LENGTH = 10;

/**
 * @typedef {object} Block
 * @property {string} reference of the player
 * @property {string | null} letters of their entry under the newest rules when they were blocked, if they had one
 * @property {number | null} score of that entry
 * @property {number} date in milliseconds since 1970
 */

/** Looks after one game's entries for the maintainer. */
export class Moderation {
  /** @param {SqlStorage} sql with the table `entries` */
  constructor(sql) {
    this.sql = sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS reference_key (id INTEGER PRIMARY KEY, key BLOB NOT NULL);
      INSERT INTO reference_key SELECT 1, randomblob(32) WHERE NOT EXISTS (SELECT 1 FROM reference_key);
      CREATE TABLE IF NOT EXISTS blocks (
        reference TEXT PRIMARY KEY,
        letters TEXT,
        score INTEGER,
        date INTEGER NOT NULL
      );
    `);
  }

  /** @param {number} rules */
  async list(rules) {
    const entries = this.sql
      .exec(
        `SELECT player, letters, score, start_wave AS startWave, wave, seconds, date
         FROM entries WHERE rules = ? ORDER BY score DESC, date, player`,
        rules,
      )
      .toArray();
    return Promise.all(
      entries.map(async ({ player, ...entry }, i) => ({ rank: i + 1, ...entry, reference: await this.reference(player) })),
    );
  }

  /**
   * @param {string} reference
   * @param {number} rules
   * @returns the entry that is gone, or null when the player has none under these rules
   */
  async delete(reference, rules) {
    const player = await this.find(reference);
    return (
      this.sql
        .exec("DELETE FROM entries WHERE player = ? AND rules = ? RETURNING letters, score, rules", player ?? null, rules)
        .toArray()[0] ?? null
    );
  }

  /**
   * Removes a player's entries under all rules and refuses their next scores.
   * The block is kept by reference, not with an entry, so it needs none.
   *
   * @param {string} reference
   * @returns {Promise<Block & { entries: number }>} with how many entries are gone
   */
  async block(reference) {
    // Before looking for the entries: a score that arrives meanwhile is refused already
    this.sql.exec("INSERT OR IGNORE INTO blocks (reference, date) VALUES (?, ?)", reference, Date.now());
    const player = (await this.find(reference)) ?? null;
    const gone = this.sql
      .exec("DELETE FROM entries WHERE player = ? RETURNING letters, score, rules", player)
      .toArray()
      .sort((a, b) => b.rules - a.rules);
    if (gone.length > 0) {
      this.sql.exec("UPDATE blocks SET letters = ?, score = ? WHERE reference = ?", gone[0].letters, gone[0].score, reference);
    }
    return { ...this.sql.exec("SELECT * FROM blocks WHERE reference = ?", reference).one(), entries: gone.length };
  }

  /** @returns {Block | null} the block that is undone, or null when there was none */
  unblock(reference) {
    return this.sql.exec("DELETE FROM blocks WHERE reference = ? RETURNING *", reference).toArray()[0] ?? null;
  }

  /** @returns {Block[]} the latest first */
  blocked() {
    return this.sql.exec("SELECT * FROM blocks ORDER BY date DESC").toArray();
  }

  /** @param {string} reference */
  isBlocked(reference) {
    return this.sql.exec("SELECT 1 FROM blocks WHERE reference = ?", reference).toArray().length > 0;
  }

  /** @returns {Promise<string | undefined>} the hash of the player's id, if they have an entry under any rules */
  async find(reference) {
    const players = this.sql.exec("SELECT DISTINCT player FROM entries").toArray().map(({ player }) => player);
    const references = await Promise.all(players.map((player) => this.reference(player)));
    return players[references.indexOf(reference)];
  }

  /**
   * The short name the maintainer uses for a player. It follows from the player
   * alone, so it stays the same whatever happens to the entries. It's made with a
   * random key that never leaves this storage: without it, nobody can work out a
   * reference from an id, or check a guessed id against a reference.
   *
   * @param {string} player hash of the player's id
   */
  async reference(player) {
    this.key ??= crypto.subtle.importKey(
      "raw", this.sql.exec("SELECT key FROM reference_key").one().key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
    );
    const bytes = await crypto.subtle.sign("HMAC", await this.key, new TextEncoder().encode(player));
    return hex(bytes).slice(0, REFERENCE_LENGTH);
  }
}
