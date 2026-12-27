/**
 * The games this server keeps scores for, by game id (`game_id` in the game's
 * `_config`). It refuses every other id.
 *
 * `rules` is the game's current rules version. Raise it when the scoring
 * changes, so that scores made under different rules are never in one list.
 *
 * @type {Record<string, { rules: number }>}
 */
export const GAMES = {
  "com.kc00l.obsi": { rules: 2 },
};

/** @param {string} id */
export function isListed(id) {
  return Object.hasOwn(GAMES, id);
}
