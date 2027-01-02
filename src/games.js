/**
 * @typedef {object} Game
 * @property {number} rules the current rules version. Raise it when the scoring changes, so that
 *   scores made under different rules are never in one list
 * @property {number} lastStartWave the last wave that a run can start from
 * @property {number} lastWave the last wave that a run can claim to have reached
 * @property {{ perWave: number, perWaveNumber: number }} ceiling the most points that a run can make:
 *   `perWave` for each wave it reached, plus `perWaveNumber` times that wave's number
 * @property {number} secondsPerWave the least time that each wave takes, the one reached included
 * @property {Replays} [replays] only for a game whose posts need a recording, which a daily job replays
 *
 * @typedef {object} Replays
 * @property {number} since the first rules version under which every post needs a recording
 * @property {"report" | "delete"} mismatches what happens to a score that its replay doesn't confirm
 * @property {Record<string, GameVersion>} versions the versions of the game that can post
 *
 * @typedef {object} GameVersion where to get what made a recording
 * @property {string} repository a public one on GitHub, such as "example/game"
 * @property {string} commit its full SHA
 * @property {string} engine the Nekomata release, such as "4.2.0"
 * @property {string} script the replay script, in the repository's top folder
 */

/**
 * The games this server keeps scores for, by game id (`game_id` in the game's
 * `_config`). It refuses every other id. The README says where the numbers come from.
 *
 * @type {Record<string, Game>}
 */
export const GAMES = {
  "com.kc00l.obsi": {
    rules: 2, lastStartWave: 10, lastWave: 50, ceiling: { perWave: 30_000, perWaveNumber: 600 }, secondsPerWave: 3,
  },
  // A run is a Match, which counts as one wave. Rules 1 are those of 1.1.1 and before, without Pick-ups
  "com.kc00l.mypong": {
    rules: 2, lastStartWave: 1, lastWave: 1, ceiling: { perWave: 20_000, perWaveNumber: 0 }, secondsPerWave: 30,
  },
  // Rules 1 are those of the released 0.6. A wave is also a formation of Blockade, a cargo of Rescue,
  // or an act of Debris Field
  "com.kc00l.tsuki-defender": {
    rules: 5, lastStartWave: 1, lastWave: 17, ceiling: { perWave: 3_750, perWaveNumber: 0 }, secondsPerWave: 2,
  },
  // A wave ends at each Sanctum door that the player doesn't leave through
  "com.kc00l.asgar": {
    rules: 1, lastStartWave: 1, lastWave: 100, ceiling: { perWave: 60_000, perWaveNumber: 0 }, secondsPerWave: 3,
  },
};

/**
 * @param {Game} game
 * @param {number} rules
 */
export function needsRecording(game, rules) {
  return game.replays !== undefined && rules >= game.replays.since;
}

/** @param {string} id */
export function isListed(id) {
  return Object.hasOwn(GAMES, id);
}
