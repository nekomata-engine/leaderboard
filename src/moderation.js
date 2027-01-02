import { REFERENCE_LENGTH } from "./admin.js";
import { KeyedHash } from "./hash.js";
import { LIST_SIZE } from "./messages.js";

/**
 * @typedef {object} Block
 * @property {string} reference of the player
 * @property {string | null} letters of their entry under the newest rules when they were blocked, if they had one.
 *   Forgotten when the player removes their entry
 * @property {number | null} score of that entry
 * @property {number} date in milliseconds since 1970
 *
 * @typedef {object} Listed
 * @property {number} rank
 * @property {string} letters
 * @property {number} score
 * @property {number} startWave
 * @property {number} wave
 * @property {number} seconds
 * @property {number} date in milliseconds since 1970
 * @property {string | null} version of the game, in an entry that came with a recording
 * @property {"checked" | "waiting" | "no recording"} state
 * @property {string} reference of the player
 */

/** Looks after one game's entries for the maintainer. */
export class Moderation {
  /**
   * @param {SqlStorage} sql with the tables `entries` and `recordings`
   * @param {import("./flagged.js").Flagged} flagged
   * @param {(entry: import("./leaderboard.js").Entry) => boolean} save puts an entry in the list, and returns false when the player has a better one
   */
  constructor(sql, flagged, save) {
    this.sql = sql;
    this.flagged = flagged;
    this.save = save;
    this.keyedHash = new KeyedHash(sql);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS blocks (
        reference TEXT PRIMARY KEY,
        letters TEXT,
        score INTEGER,
        date INTEGER NOT NULL
      );
    `);
  }

  /**
   * @param {number} rules
   * @param {number} [limit] how many of the best, all without it
   * @returns {Promise<Listed[]>} best first
   */
  async list(rules, limit = -1) {
    const entries = this.sql
      .exec(
        `SELECT player, letters, score, start_wave AS startWave, wave, seconds, date, version, CASE
           WHEN version IS NULL THEN 'no recording' WHEN recording IS NULL THEN 'checked' ELSE 'waiting'
         END AS state
         FROM entries LEFT JOIN recordings USING (player, rules)
         WHERE rules = ? ORDER BY score DESC, date, player LIMIT ?`,
        rules, limit,
      )
      .toArray();
    return Promise.all(
      entries.map(async ({ player, ...entry }, i) => ({ rank: i + 1, ...entry, reference: await this.reference(player) })),
    );
  }

  /** @returns {Promise<(Omit<import("./flagged.js").FlaggedEntry, "player"> & { reference: string })[]>} best first */
  async listFlagged(rules) {
    return Promise.all(
      this.flagged.list(rules).map(async ({ player, ...entry }) => ({ ...entry, reference: await this.reference(player) })),
    );
  }

  /** @returns whose flagged score it was, and whether it's in the list now, or null when it isn't the same any more */
  async accept(reference, rules, entry) {
    const taken = this.flagged.take(await this.find(reference), rules, entry);
    return taken && { letters: taken.letters, listed: this.save(taken) };
  }

  /** @returns whose flagged score is gone, or null when it isn't the same any more */
  async reject(reference, rules, entry) {
    const taken = this.flagged.take(await this.find(reference), rules, entry);
    return taken && { letters: taken.letters };
  }

  /** @returns {Promise<Listed[]>} the entries in the list that games show which no replay has confirmed */
  async waiting(rules) {
    return (await this.list(rules, LIST_SIZE)).filter(({ state }) => state !== "checked");
  }

  /**
   * @param {string} reference
   * @param {number} rules
   * @param {import("./admin.js").EntryKey} entry
   * @returns {Promise<string | null>} null when it's gone, or belongs to another entry by now
   */
  async recording(reference, rules, { score, date }) {
    const player = await this.find(reference);
    return (
      this.sql
        .exec(
          `SELECT recording FROM recordings JOIN entries USING (player, rules)
           WHERE player = ? AND rules = ? AND score = ? AND date = ?`,
          player, rules, score, date,
        )
        .toArray()[0]?.recording ?? null
    );
  }

  /**
   * Marks an entry as checked, which its recording isn't needed for any more.
   *
   * @param {string} reference
   * @param {number} rules
   * @param {import("./admin.js").EntryKey} entry
   * @returns {Promise<boolean>} false when the entry isn't the same any more
   */
  async confirm(reference, rules, { score, date }) {
    const player = await this.find(reference);
    return (
      this.sql
        .exec(
          `UPDATE recordings SET recording = NULL WHERE player = ? AND rules = ?
             AND EXISTS (SELECT 1 FROM entries WHERE player = ? AND rules = ? AND score = ? AND date = ?)
           RETURNING 1`,
          player, rules, player, rules, score, date,
        )
        .toArray().length > 0
    );
  }

  /**
   * @param {string} reference
   * @param {number} rules
   * @param {import("./admin.js").EntryKey} [entry] deletes that entry only, not one that has replaced it
   * @returns the entry that is gone, or null when there was none
   */
  async delete(reference, rules, entry) {
    const player = await this.find(reference);
    const { score = null, date = null } = entry ?? {};
    return (
      this.sql
        .exec(
          `DELETE FROM entries WHERE player = ? AND rules = ? AND score = ifnull(?, score) AND date = ifnull(?, date)
           RETURNING letters, score, rules`,
          player, rules, score, date,
        )
        .toArray()[0] ?? null
    );
  }

  /**
   * Removes a player's entries and flagged scores under all rules and refuses their next scores.
   * The block is kept by reference, not with an entry, so it needs none.
   *
   * @param {string} reference
   * @returns {Promise<Block & { entries: number }>} with how many entries are gone
   */
  async block(reference) {
    // Before looking for the entries: a score that arrives meanwhile is refused already
    this.sql.exec("INSERT OR IGNORE INTO blocks (reference, date) VALUES (?, ?)", reference, Date.now());
    const player = await this.find(reference);
    this.flagged.remove(player);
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

  /** Keeps a block, if there is one, but not what the player's entry was. */
  forgetEntry(reference) {
    this.sql.exec("UPDATE blocks SET letters = NULL, score = NULL WHERE reference = ? AND score IS NOT NULL", reference);
  }

  /** @returns {Promise<string | null>} the hash of the player's id, or null when they have neither an entry nor a flagged score */
  async find(reference) {
    const players = this.sql.exec("SELECT player FROM entries UNION SELECT player FROM flagged").toArray().map(({ player }) => player);
    const references = await Promise.all(players.map((player) => this.reference(player)));
    return players[references.indexOf(reference)] ?? null;
  }

  /**
   * The short name the maintainer uses for a player. It follows from the player
   * alone, so it stays the same whatever happens to the entries.
   *
   * @param {string} player hash of the player's id
   */
  async reference(player) {
    return (await this.keyedHash.of(player)).slice(0, REFERENCE_LENGTH);
  }
}
