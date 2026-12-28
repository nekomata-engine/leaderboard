/** How many entries of each list can keep a recording. It limits what strangers can store. */
const KEPT = 100;

/**
 * The recordings of one game's runs, until a replay has confirmed their scores. A recording is
 * text that the server never looks into. It goes away with its entry.
 */
export class Recordings {
  /** @param {SqlStorage} sql with the table `entries` */
  constructor(sql) {
    this.sql = sql;
    // An entry that passed the check has a row without a recording
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS recordings (
        player TEXT NOT NULL,
        rules INTEGER NOT NULL,
        version TEXT NOT NULL,
        recording TEXT,
        PRIMARY KEY (player, rules),
        FOREIGN KEY (player, rules) REFERENCES entries (player, rules) ON DELETE CASCADE
      );
    `);
  }

  /**
   * Keeps the recording of an entry that has just been saved, in place of the one before.
   *
   * @param {{ player: string, rules: number }} entry
   * @param {import("./messages.js").Recording} [recorded] nothing under rules that don't need one
   */
  replace({ player, rules }, recorded) {
    this.sql.exec("DELETE FROM recordings WHERE player = ? AND rules = ?", player, rules);
    if (!recorded) return;
    this.sql.exec(
      "INSERT INTO recordings (player, rules, version, recording) VALUES (?, ?, ?, ?)",
      player, rules, recorded.version, recorded.recording,
    );
    this.sql.exec(
      `DELETE FROM recordings WHERE rules = ? AND player NOT IN (
         SELECT player FROM entries WHERE rules = ? ORDER BY score DESC, date, player LIMIT ?
       )`,
      rules, rules, KEPT,
    );
  }
}
