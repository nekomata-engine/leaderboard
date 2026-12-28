# Leaderboard

The server that keeps online leaderboards for games made with
[Nekomata](https://github.com/nekomata-engine/nekomata). Games connect to it with
`net.connect`. It is a [Cloudflare Worker](https://developers.cloudflare.com/workers/)
with one Durable Object for each game, which keeps that game's scores.

It is online at `wss://leaderboard.nekomata-engine.workers.dev`, for the games in
`src/games.js`. You can also run it on your own machine.

## Run it on your machine

You need [Node.js](https://nodejs.org) 22 or later. Install once, then start it:

```sh
npm ci
npm start
```

It listens on `ws://localhost:8787`. Stop it with Ctrl+C. The scores stay in
`.wrangler/`; delete that folder to start again with empty lists.

To put twelve made-up scores in OBSI's list, run this while the server is running:

```sh
npm run fill
```

For another game or port, add them: `npm run fill -- com.example.game 8788`. This
works only on your own machine: the code that takes made-up scores is in `dev/`,
which is never uploaded.

To see everything the server keeps, open
<http://localhost:8787/dev/entries/com.kc00l.obsi>. That address is in `dev/` too.

To use another port for the server, run `npm start -- --port 8788`.

## Add a game

Add a line to `src/games.js` with the game's id, which is the `game_id` in its
`_config`:

```js
"com.example.game": {
  rules: 1, lastStartWave: 1, lastWave: 100, ceiling: { perWave: 10_000, perWaveNumber: 0 }, secondsPerWave: 5,
},
```

`rules` is the game's rules version. Raise it when the scoring changes: scores made
under other rules are kept, but they are in a list of their own. Raise it here before
you publish the game that sends it.

The other numbers stop careless fakes. `lastStartWave` is the last wave that a run can start
from, and `lastWave` the last one that it can have reached. Without them, a claimed wave of
a million would allow any score. A run counts the waves from the one
it started from to the one it reached, both included:

- its highest score is `perWave` for each of them, plus `perWaveNumber` times the number
  of each. From wave 9 to 10, OBSI's is 2 × 30,000 + 600 × (9 + 10) = 71,400.
- its shortest time is `secondsPerWave` for each of them.

Be generous: a real run that is refused is worse than a fake that gets in, and a modified
game can send a believable score anyway. Every rules version uses the same numbers. The log
[shows the numbers](#refusals) of each refused run, so you can see whether one is too low.

The server refuses every game that isn't in this file.

### Where OBSI's numbers come from

**No run by a person was available.** The numbers rest on OBSI's rules, and on simulated
runs that a small program played in the game without a window. Compare them with real runs
once there are some: `too-high`, `too-fast` or `wave` in the log can mean that a number is
wrong.

- **Starts from wave 10 at most.** OBSI unlocks waves up to its first boss, which is
  `Config.WAVES_PER_CYCLE` in its code.
- **Reaches wave 50 at most**, the fifth boss. The best simulated run with a normal ship
  reached wave 5, and wave 13 with a ship that can't be destroyed. No run can have more than
  2,265,000 points this way, the ceiling from wave 1 to 50.

- **30,000 points a wave.** In every wave but a boss's, the rules set a limit. If every
  hit counted for a record combo and a multi-kill, and every enemy dropped a powerup, wave
  9 would give the most, about 17,000 points.
- **600 more for each wave's number.** That is the bonus for clearing a wave in no time:
  200 seconds × the wave × 3.
- **Boss waves have no limit**, because the boss keeps calling enemies and a combo has no
  cap. The simulated player put off beating the boss to collect points, in 14 runs of one
  boss wave each. It made at most 9,586 points in wave 10, 10,924 in wave 20 and 25,840 in
  wave 50, in 7 minutes and 18 seconds or less. A person who does this better, or for much
  longer, could reach the ceiling if they start at the boss.
- **Whole runs stay far below.** In 22 simulated runs with a ship that can't be destroyed,
  the best from wave 1 had 53,455 points on reaching wave 13, where the ceiling is
  444,600. In 40 runs with a normal ship, the best had 9,126, on reaching wave 5.
- **3 seconds a wave.** With every enemy removed as soon as the ship can fire, a wave
  still takes 3.8 seconds or more. The fastest simulated one took 16.6.

### Where mypong's numbers come from

A run is one Match against the CPU opponent. It has no waves, so it always sends wave 1.

- **30 seconds a Match.** Nine Misses end it. Each comes at least 3.6 seconds after the last:
  1 second before the Serve, 1.8 for the Ball to reach a Paddle, and 0.8 after the Miss.
- **20,000 Points.** A Return is worth 10 Points at most, and a Match has no limit, because a
  Rally can go on. In 72 simulated Matches between two CPU opponents, the best had 900 Points,
  and none made more than 3 a second. 20,000 takes 2,000 Returns that all count in full: at
  3 a second, nearly two hours.

## What goes over the connection

A game doesn't have to write this itself: the
[leaderboard library](https://nekomata-engine.github.io/community/libraries/leaderboard.html)
is one Lua file to copy.

A game connects to `/<game id>`, such as `ws://localhost:8787/com.kc00l.obsi`. A
game that isn't listed gets HTTP status 404, so its connection never opens.

The game sends JSON text messages of up to 1024 bytes. Each gets one answer: a text
message of one or more lines, with fields separated by tabs. The first field of a
line says what the line is. A game should skip lines and fields that it doesn't know,
so that later versions of the server can add some.

### Ask for the list

```json
{ "type": "list", "rules": 2 }
```

`rules` is the rules version of the scores that the game wants.

The answer is the line `list`, then a line for each of the ten best scores, best
first: `entry`, the rank, the letters and the score. Of two equal scores, the earlier
one comes first. A list without scores is only the first line.

```text
list
entry	1	NEK	48000
entry	2	OMA	44250
own	37	12000
```

To get the player's own place too, add `player`, their [id](#who-a-player-is). A player
with an entry, in the top 10 or below it, gets the last line: `own`, their rank and
their score.

### Post a score

```json
{
  "type": "post", "rules": 2, "player": "3f9c0d1e5a7b48268c1d2e3f4a5b6c7d", "letters": "NEK",
  "score": 48000, "start_wave": 1, "wave": 14, "seconds": 612
}
```

| Field        | Value                                                |
| ------------ | ---------------------------------------------------- |
| `player`     | the player's [id](#who-a-player-is)                  |
| `letters`    | three letters from A to Z, not on the refused list   |
| `score`      | a whole number from 1 up                             |
| `start_wave` | the wave the run started from, from 1 to the game's `lastStartWave` |
| `wave`       | the wave the run reached, from `start_wave` to the game's `lastWave` |
| `seconds`    | how long the run took, 0 or more                     |

A player has one entry for each rules version: their best score. A score that isn't
better changes nothing, the letters included: to change those, send
[`letters`](#change-the-letters). The answer is the same as for the list,
with `own`.

### Change the letters

```json
{ "type": "letters", "rules": 2, "player": "3f9c0d1e5a7b48268c1d2e3f4a5b6c7d", "letters": "OMA" }
```

This puts other letters on all of the player's entries, those under other rules versions
too. They need to be letters that a post can have. Scores, dates and ranks stay as they
are. The answer is the same as for a post. For a player without an entry it changes
nothing, and the answer has no `own`.

### Remove a player's entries

```json
{ "type": "remove", "rules": 2, "player": "3f9c0d1e5a7b48268c1d2e3f4a5b6c7d" }
```

This deletes all of the player's entries, those under other rules versions too. The answer
is the list, without `own` and with the line `removed` at the end. No other answer has
that line, so a game knows that the entries are gone only when it sees it. The server
never refuses a well-formed removal for good, only with `too-often`. Removing twice does
no harm, so a game that got no answer can send it again. A later post makes a new entry,
whatever its score.

A game that has a removal to send must get its answer before it posts again. Otherwise the
removal deletes the new score too.

### Who a player is

The game makes a random id of 32 characters, `0` to `9` and `a` to `f`, and keeps it.
It works as a password: whoever knows it can change that player's entry. So the server
never sends an id to anyone, stores only its SHA-256 hash, and logs neither.

### Refusals

When the server refuses a message, the answer is `refused` and the reason. The
connection stays open. What a game does next depends on the reason:

- After `letters`, ask the player for others, and never send the refused ones again.
- After `too-often`, keep what was refused and send it later, on a new connection.
- After any other reason, don't send the same message again.

```text
refused	malformed
```

| Reason      | The message                                                         |
| ----------- | ------------------------------------------------------------------- |
| `malformed` | isn't a JSON text message of a known `type`                         |
| `too-long`  | is longer than 1024 bytes                                           |
| `rules`     | has no valid rules version, or one above the game's in `src/games.js` |
| `player`    | has a `player` that isn't an id, or has none and isn't a `list`     |
| `letters`   | has other letters than three from A to Z, or ones on the refused list in `src/letters.js` |
| `score`     | has a score that isn't a whole number from 1 up                     |
| `wave`      | has a `start_wave` or `wave` that can't be right, or is past the game's last ones |
| `seconds`   | has no valid number of seconds                                      |
| `too-high`  | has a score over the game's ceiling for its waves                   |
| `too-fast`  | has a score made in less than the shortest time for its waves       |
| `too-often` | comes from a player or an internet address that [sends too often](#limits-on-sending) |
| `blocked`   | is a post from a player the maintainer [blocked](#look-after-the-scores) |

The server logs each refusal with the game id and the reason. For a run, it adds the
numbers, once it has checked that they are numbers:

```text
Refused a message for com.kc00l.obsi: too-high (score 80000, starting wave 9, wave 10, 95 seconds)
```

A log line never holds an id, an address, letters or any other text that was sent.
Cloudflare keeps these lines for a few days, in the Worker's **Logs**.

### Limits on sending

| Limit                | For                  | Number | In `wrangler.jsonc`  |
| -------------------- | -------------------- | ------ | -------------------- |
| Messages             | a player, 10 seconds | 10     | `PLAYER_LIMIT`       |
| Messages and new connections | an address, 10 seconds | 40 | `ADDRESS_LIMIT`  |
| Messages and new connections | an address, 24 hours without a sleep | 2,000 | `ADDRESS_DAY_LIMIT` |
| Open connections     | an address           | 10     | `CONNECTION_LIMIT`   |

An address is an internet address. For IPv6, one network (`/64`) counts as one address.

Past a limit, a message is refused with `too-often`, and a new connection with HTTP status
429. Only the first refusal of each player or address in a window is logged. A connection
refused because too many are open is always logged, with the reason `too-many`.

The counts and the addresses are only in memory. Neither an address nor anything made from
it, such as a hash, is ever stored or logged. So the server forgets them when it sleeps
(hibernates), once nobody has sent anything for 10 seconds:

- The counts of 10 seconds lose nothing, because they are over by then.
- **The count of 24 hours starts again from zero.** It stops a program that sends without a
  pause, or while others keep the server awake. It doesn't stop someone who waits for a
  quiet moment after every 2,000 messages. [The free plan's limits](#the-free-plans-limits)
  says what they can use up.
- Sleeping forgets which connection comes from which address. So when the server wakes, it
  closes every connection from before, as [idle](#idle-connections). A message sent on one
  gets no answer: send it again on a new connection.

2,000 is generous for a home. OBSI opens a connection and sends a message every 30 seconds
while its High scores screen is open, so even a server that never sleeps lets that screen
stay open for over 8 hours, or 1,000 runs post a score. A school or a phone network where
many players share one address can reach the limit. Their games then keep what they have to
send for later.

### Idle connections

The server closes a connection that sends nothing for 30 seconds, with code 1000 and
the reason `idle`, or sooner if the server slept meanwhile. The time is `IDLE_SECONDS` in
`wrangler.jsonc`. The server uses WebSocket hibernation, so an open connection that says
nothing doesn't keep it running.

## Look after the scores

A command lists a game's scores, deletes one or all of them, or blocks a player. It needs a secret
key that the server has too. A server without a key refuses the command.

For the server on your machine, make a key once, then start the server again:

```sh
node -e 'console.log("ADMIN_KEY=" + crypto.randomBytes(32).toString("hex"))' > .dev.vars
```

Git ignores `.dev.vars`. The server and the command both read the key there.

```sh
npm run scores -- list
npm run scores -- delete 4be19c07d2
npm run scores -- block 4be19c07d2
npm run scores -- unblock 4be19c07d2
npm run scores -- blocked
npm run scores -- clear
```

- `list` shows all the scores under the current rules. The last column is the
  player's **reference**, which the other commands take. It stays the same whatever
  happens to the scores, and nobody can post or change anything with it.
- `delete` removes the player's entry from the list. They can post again.
- `block` removes all of the player's entries, older rules included, and refuses
  their next scores. It works on a player without an entry too. A blocked player can
  still ask for the list, and remove their entry when they stop posting. That doesn't undo
  the block, but the block forgets their letters and score.
- `unblock` lets them post again. It doesn't bring the entries back.
- `blocked` shows who is blocked, with the letters and score they had, or `-` if there are none.
- `clear` shows the list, asks you to type `clear`, then deletes all the scores in it.
  Nobody is blocked, and the scores under older rules stay.

A block is on the player's id. Someone who clears their game's save data gets a new id
and is a new player.

Add `--game com.example.game` for another game, `--rules 1` to list, delete or clear
under older rules, and `--online` for the online server.

### The key of the online server

The online server needs another key. After the [first deploy](#put-it-online), this makes
one and gives it to the server:

```sh
npm run online-key
```

It uses the account that `npx wrangler login` logged in to. Later deploys keep the key.
On this machine it stays in `~/.config/nekomata-leaderboard/admin-key`, which only you can
read. From then on, `--online` is enough:

```sh
npm run scores -- list --online
npm run scores -- clear --online
```

On another machine, set the environment variable `ADMIN_KEY` to that key. Running
`npm run online-key` there works too, but it makes a new key, and the old one stops working
everywhere. To turn the command off, run `npx wrangler secret delete ADMIN_KEY`.

The command sends the key in the `Authorization` header, over HTTPS only. Without
HTTPS it talks to nothing but your own machine. It sends the saved key to the online
server only.

## Tests

```sh
npm test
```

They start the server in Cloudflare's local runtime and talk to it over a WebSocket,
as a game does. They run the maintainer's command on it too. No Cloudflare account is needed.

`test/library.test.js` downloads the
[leaderboard library](https://nekomata-engine.github.io/community/libraries/leaderboard.html)
that games copy, and a released Nekomata, and plays a small game against the server. It
fails when an answer changes in a way that the library can't read. It needs `xvfb-run` and
Linux on x64, and is skipped elsewhere. To try another copy of the library, run
`LIBRARY_FILE=path/to/leaderboard.lua npm test`.

## Put it online

The server runs on a [Cloudflare](https://dash.cloudflare.com) account, on the free
Workers plan. The first time, deploy it from a terminal:

```sh
npm ci
npx wrangler login
npx wrangler deploy
```

`login` opens the browser to allow access to the account. If the account has no
`workers.dev` name yet, `deploy` asks for one. The name becomes part of the address,
`leaderboard.<name>.workers.dev`, and the address ships in every copy of a game. So choose
it before a game is published and don't change it afterwards. To change it, open
[this page of the dashboard](https://dash.cloudflare.com/?to=/:account/workers/subdomain).

### Deploy from GitHub

GitHub can deploy the server after each push to `main`, once the tests pass. Until the two
secrets below exist, it skips that step and says so in the run. Pull requests run the
tests only, without the secrets.

1. Open [Account API tokens](https://dash.cloudflare.com/?to=/:account/api-tokens) and
   select **Create token**. Under **Permission policies**, start from scratch, choose
   **Entire Account**, search for `Workers` and tick **Editor** on the line **Workers**. That
   is enough to deploy a server that exists already. Select **Review token**, then
   **Create token**. Cloudflare shows the token once, so copy it.
2. Give the token to GitHub. The command asks for it, so it stays out of the terminal's
   history:

   ```sh
   gh secret set CLOUDFLARE_API_TOKEN --repo nekomata-engine/leaderboard
   ```

3. Print the account ID with `npx wrangler whoami`, and give it to GitHub the same way:

   ```sh
   gh secret set CLOUDFLARE_ACCOUNT_ID --repo nekomata-engine/leaderboard
   ```

4. Start a first deploy, on `main`:

   ```sh
   gh workflow run CI --repo nekomata-engine/leaderboard
   ```

Without `gh`, add both secrets on
[this page](https://github.com/nekomata-engine/leaderboard/settings/secrets/actions) and
start **CI** from the **Actions** tab. A deploy keeps the scores and `ADMIN_KEY`.

### Check that it's online

The server's address opened in a browser,
`https://leaderboard.nekomata-engine.workers.dev/com.kc00l.obsi`, shows `Connect with a WebSocket`.

This asks for OBSI's list and prints `list`, then the scores if there are any:

```sh
node -e 'const s = new WebSocket(process.argv[1]); s.onopen = () => s.send(`{"type":"list","rules":2}`); s.onmessage = (m) => { console.log(m.data); s.close(); }; s.onerror = () => console.log("no connection")' wss://leaderboard.nekomata-engine.workers.dev/com.kc00l.obsi
```

Desktop and Android games send no `User-Agent`, and Cloudflare can refuse such a client.
On 2026-12-27 it let them in. This connects the way they do:

```sh
curl -i --http1.1 --max-time 5 -H 'User-Agent:' -H 'Accept:' \
  -H 'Connection: Upgrade' -H 'Upgrade: websocket' \
  -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' \
  https://leaderboard.nekomata-engine.workers.dev/com.kc00l.obsi
```

`101 Switching Protocols` means that it got through; curl then stops with a timeout,
which is expected. `403` with error 1010 means that Cloudflare refused it. That check
can't be turned off on a `workers.dev` address.

### The free plan's limits

Each day, starting at midnight UTC, the free plan allows 100,000 requests to the
server, and for the Durable Objects 100,000 requests, 13,000 GB-s of running time,
5 million rows read and 100,000 rows written. Past a limit, Cloudflare answers with an
error until the next day, and nothing is charged. The limits are on Cloudflare's pages for
[Workers](https://developers.cloudflare.com/workers/platform/limits/) and
[Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/).

Measured on the local server, in rows:

| Message                             | Read                              | Written |
| ----------------------------------- | --------------------------------- | ------- |
| the list, without `player`          | 10 or fewer                       | 0       |
| the list, with `player`             | 11 or so, and 1 for each entry above theirs | 0 |
| a player's first post               | the same                          | 3       |
| a better score                      | the same                          | 2       |
| a post or letters that change nothing | the same                        | 0       |

The timer that closes idle connections writes a row too, about once for each connection.

The limits slow down one address, but **one patient address can use up the day's free plan**.
The costliest messages are scores for new players, each lower than the last:

- From an empty list, 2,000 of them read 2.0 million rows and wrote 6,000. That is 40% and 6%
  of the free plan, and all that an address can do while the server stays awake.
- After 10 quiet seconds the address can go on. About 3,150 of these posts read 5 million
  rows, the whole day's. At 40 messages every 10 seconds, that takes about 14 minutes with
  the pause.
- Each entry already in the list, if it's above the new ones, adds a row read to every post.
  From about 1,500 entries on, the first 2,000 messages are enough, without a pause.

The server is then off until midnight UTC. Several addresses together get there sooner.

The limits can't stop someone who only opens connections: a refused one still counts as a
request to the Worker, and 100,000 of them use up the day.

To measure again, use the server on your machine: `http://localhost:8787/dev/usage/com.kc00l.obsi`
shows the rows used since the last time you opened it, without the timer's.

## Where things are

- `src/games.js`: the games and their settings
- `src/worker.js`: hands each connection to its game's leaderboard
- `src/leaderboard.js`: one game's scores and connections
- `src/checks.js`, `src/letters.js`: which scores and letters are refused
- `src/limits.js`: how often someone can send
- `src/hash.js`: the hashes that stand for players' ids
- `src/messages.js`: reads what games send and writes the answers
- `src/admin.js`: checks the maintainer's key and reads what the command asks
- `src/moderation.js`: lists, deletes and blocks
- `bin/scores.js`: the maintainer's command
- `dev/`: made-up scores, and a look at the entries, the rows used and all that is stored, for
  your own machine only
- `test/`: the tests, and `test/server.js`, which starts a server for them

## License

Licensed under either of [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE) at your
option.
