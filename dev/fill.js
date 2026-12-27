/**
 * Puts twelve made-up entries in a game's list, on the server on this machine:
 * node dev/fill.js [game id] [port]
 */
import { GAMES, isListed } from "../src/games.js";

const [game = "com.kc00l.obsi", port = "8787"] = process.argv.slice(2);
if (!isListed(game)) {
  console.error(`${game} isn't in src/games.js`);
  process.exit(1);
}

const LETTERS = ["NEK", "OMA", "TAK", "CAT", "ZAP", "ACE", "BOB", "KIT", "SUN", "FOX", "OWL", "JET"];
const entries = LETTERS.map((letters, i) => ({
  player: `made-up-${i}`,
  rules: GAMES[game].rules,
  letters,
  score: 48_000 - i * 3_750,
  startWave: 1,
  wave: 14 - i,
  seconds: 600 - i * 40,
  date: Date.now(),
}));

const url = `http://127.0.0.1:${port}/dev/entries/${game}`;
try {
  const response = await fetch(url, { method: "POST", body: JSON.stringify(entries) });
  if (!response.ok) throw new Error(`the server answered ${response.status}`);
  console.log(`${entries.length} made-up entries are in the list of ${game}`);
} catch (error) {
  console.error(`Can't fill the list: ${error.cause?.message ?? error.message}. Is the server running (npm start)?`);
  process.exitCode = 1;
}
