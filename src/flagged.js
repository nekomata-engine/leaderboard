/**
 * @typedef {import("./leaderboard.js").Entry & { passed: string }} FlaggedEntry `passed` is the limit that it's past
 */

/** One game's scores that are past its limits. They are in no list until the maintainer accepts them. */
export class Flagged {
  /** @param {SqlStorage} sql */
  constructor(sql) {
    this.sql = sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS flagged (
        player TEXT NOT NULL,
        rules INTEGER NOT NULL,
        letters TEXT NOT NULL,
        score INTEGER NOT NULL,
        start_wave INTEGER NOT NULL,
        wave INTEGER NOT NULL,
        seconds REAL NOT NULL,
        date INTEGER NOT NULL,
        passed TEXT NOT NULL,
        PRIMARY KEY (player, rules)
      );
    `);
  }

  /**
   * @param {import("./leaderboard.js").Entry} entry counts only when it beats the player's flagged score under the same rules
   * @param {string} passed
   */
  save({ player, rules, letters, score, startWave, wave, seconds, date }, passed) {
    this.sql.exec(
      `INSERT INTO flagged (player, rules, letters, score, start_wave, wave, seconds, date, passed)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (player, rules) DO UPDATE SET
         letters = excluded.letters, score = excluded.score, start_wave = excluded.start_wave,
         wave = excluded.wave, seconds = excluded.seconds, date = excluded.date, passed = excluded.passed
       WHERE excluded.score > flagged.score`,
      player, rules, letters, score, startWave, wave, seconds, date, passed,
    );
  }

  /** @returns {number | undefined} the player's flagged score, if there is one */
  score(player, rules) {
    return this.sql.exec("SELECT score FROM flagged WHERE player = ? AND rules = ?", player, rules).toArray()[0]?.score;
  }

  /** @returns {FlaggedEntry[]} best first */
  list(rules) {
    return this.sql
      .exec(
        `SELECT player, rules, letters, score, start_wave AS startWave, wave, seconds, date, passed
         FROM flagged WHERE rules = ? ORDER BY score DESC, date, player`,
        rules,
      )
      .toArray();
  }

  /**
   * @param {string} player
   * @param {number} rules
   * @param {import("./admin.js").EntryKey} entry
   * @returns {FlaggedEntry | null} the player's flagged score, which is gone from here, or null when it isn't this one any more
   */
  take(player, rules, { score, date }) {
    return (
      this.sql
        .exec(
          `DELETE FROM flagged WHERE player = ? AND rules = ? AND score = ? AND date = ?
           RETURNING player, rules, letters, score, start_wave AS startWave, wave, seconds, date, passed`,
          player, rules, score, date,
        )
        .toArray()[0] ?? null
    );
  }

  /** Puts other letters on a player's flagged scores, under all rules. */
  sign(player, letters) {
    this.sql.exec("UPDATE flagged SET letters = ? WHERE player = ? AND letters <> ?", letters, player, letters);
  }

  /** Removes a player's flagged scores, under all rules. */
  remove(player) {
    this.sql.exec("DELETE FROM flagged WHERE player = ?", player);
  }
}
