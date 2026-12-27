/**
 * @typedef {object} Game
 * @property {number} rules the current rules version. Raise it when the scoring changes, so that
 *   scores made under different rules are never in one list
 * @property {number} lastStartWave the last wave that a run can start from
 * @property {number} lastWave the last wave that a run can claim to have reached
 * @property {{ perWave: number, perWaveNumber: number }} ceiling the most points that a run can make:
 *   `perWave` for each wave it reached, plus `perWaveNumber` times that wave's number
 * @property {number} secondsPerWave the least time that each wave takes, the one reached included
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
  // A run is a Match, which counts as one wave
  "com.kc00l.mypong": {
    rules: 1, lastStartWave: 1, lastWave: 1, ceiling: { perWave: 20_000, perWaveNumber: 0 }, secondsPerWave: 30,
  },
};

/** @param {string} id */
export function isListed(id) {
  return Object.hasOwn(GAMES, id);
}
