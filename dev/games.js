/**
 * Made-up games that need recordings, for your own machine and the tests. Both are the small
 * game in `test/replay-game/`, and its tests put it in a repository of their own. They differ in
 * what happens to a score that its replay doesn't confirm.
 */

const REPOSITORY = "example/replay-game";
const COMMIT = "0".repeat(40);

/** @returns {import("../src/games.js").GameVersion} */
const version = (script) => ({ repository: REPOSITORY, commit: COMMIT, engine: "4.2.0", script });

/** @returns {import("../src/games.js").Game} */
const replayGame = (mismatches) => ({
  rules: 3, lastStartWave: 5, lastWave: 10, ceiling: { perWave: 2000, perWaveNumber: 0 }, secondsPerWave: 0,
  replays: {
    since: 2,
    mismatches,
    versions: {
      "1.0.0": version("replay.lua"), nosy: version("nosy.lua"), silent: version("silent.lua"), greedy: version("greedy.lua"),
      lost: version("lost.lua"),
    },
  },
});

export const DEV_GAMES = {
  "com.nekomata.replay-report": replayGame("report"),
  "com.nekomata.replay-delete": replayGame("delete"),
};
