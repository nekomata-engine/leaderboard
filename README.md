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

The other numbers find careless fakes. A score past them is [flagged](#scores-past-the-limits): it stays out of the
list until you accept it. `lastStartWave` is the last wave that a run can start
from, and `lastWave` the last one that it can have reached. Without them, a claimed wave of
a million would allow any score. A run counts the waves from the one
it started from to the one it reached, both included:

- its highest score is `perWave` for each of them, plus `perWaveNumber` times the number
  of each. From wave 9 to 10, OBSI's is 2 × 30,000 + 600 × (9 + 10) = 71,400.
- its shortest time is `secondsPerWave` for each of them.

Be generous: a real run that has to wait is worse than a fake that gets in, and a modified
game can send a believable score anyway. Every rules version uses the same numbers. The log
[shows the numbers](#refusals) of each flagged run, so you can see whether one is too low.

The server refuses every game that isn't in this file.

A game can also have its best scores
[checked by replaying them](#check-scores-by-replaying-them).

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

Rules 1 are those of version 1.1.1 and before. Rules 2 add Pick-ups, which put a second Ball in play or
make a Rally last longer, for example. The numbers were checked again for them, and didn't have to change.
They come from the game's rules and from simulated Matches between two CPU opponents: no Match by a person
was measured.

- **30 seconds a Match.** Nine Misses end it. Each comes at least 3.6 seconds after the last:
  1 second before the Serve, 1.8 for the Ball to reach a Paddle, and 0.8 after the Miss. Pick-ups make none
  of it shorter: the first appears after six Returns, and losing one of two Balls isn't a Miss. The shortest
  simulated Match took 129 seconds.
- **20,000 Points.** A Return is worth 10 Points at most, and an Ace or the loss of one of two Balls gives 50. A
  Match has no limit, because a Rally can go on. In at least 1,500 simulated Matches with Pick-ups, the best had
  1,615 Points, and none made more than 4.7 a second. Without them, the best had 1,225. At 4.7 a second, 20,000
  takes 70 minutes, and the longest simulated Match took 12. People can play longer Rallies than
  that, so the room is meant for them.

### Where Tsuki Defender's numbers come from

A run is two legs: Blockade, with five formations, then the Moon leg, with five waves. The game sends
as the wave how many of these the run reached, so 10 at most, always from the first. These numbers
follow from its rules, so no run can go past them. Raise them here before a version with more legs,
formations, waves or points is published.

Rules 1 are those of version 0.6, which had only the Moon leg. Rules 2 were never released. Under rules 3
a run starts with Blockade, a lost leg can be tried again, and an invader hit by one that counts also
counts. A retry takes the leg's points back, and its time is added to the run's.

- **3,750 points a formation or wave.** That is the best formation: three invaders of 250 points, at
  five times their value, the most that a chain gives. All five give at most 13,500, and a win of
  Blockade adds 4,000 for a rat that was never hurt. The Moon leg gives at most 10,800: 5,800 for its
  invaders, and 50 for each of the 100 points of integrity the Moon can have left. So the most is
  28,300, where the ceiling is 37,500.
- **2.5 seconds a formation or wave.** The first formation arrives after 4.15 seconds, and each later one at
  least 3.4 seconds after the one before. So the Moon leg, the sixth step, starts after 17.75
  seconds at the soonest, where the least is 15. The Moon leg's first invader arrives 5.25 seconds after
  it starts, and each of its waves but the last is followed by a pause of 4 seconds or more.

### Where ASGAR's numbers come from

A run is always sent as starting at wave 1, and reaches one more at each *Sanctum door* that the player doesn't
leave through. A door comes once 20 more obstacles are cleared, and leaving through it ends the run and doubles
its score. **No run by a person was available.** The numbers were compared with runs that simulated players made
in the game's own rules: 89 that left through the first, second, fifth or eleventh door, and 3 that were stopped
after an hour. Compare them with real runs once there are some.

- **60,000 points a wave.** The best run that left had 281,531 points at the eleventh door, which is 25,594 a
  wave. With every glowing sign taken, the best would have had 27,424. Those were with one limb left, which multiplies
  the score by 2.5, the most there is. By a rough estimate, the luckiest wave can't go past 50,000. The rest is
  for the hidden moves, which will add points.
- **3 seconds a wave.** The quickest run starts with one limb, and the first obstacle hits it: it ends after
  8.2 seconds, with 594 points. The quickest wave that ended at a door took 49 seconds.
- **Reaches wave 100 at most.** At the top speed a wave takes about 55 seconds on average, so that is an hour
  and a half without a break. The score of a run that goes on past it is flagged.

## What goes over the connection

A game doesn't have to write this itself: the
[leaderboard library](https://nekomata-engine.github.io/community/libraries/leaderboard.html)
is one Lua file to copy.

A game connects to `/<game id>`, such as `ws://localhost:8787/com.kc00l.obsi`. A
game that isn't listed gets HTTP status 404, so its connection never opens.

The game sends JSON text messages of up to 1024 bytes, or 128 KB (131,072 bytes) for a post
with a [recording](#check-scores-by-replaying-them). Each gets one answer: a text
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
with an entry, in the top 10 or below it, gets one more line: `own`, their rank and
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
| `recording`  | how the run was played, as text. Only for a game and rules that [need it](#check-scores-by-replaying-them) |
| `version`    | the version of the game that made the recording, one of those in `src/games.js` |

Under rules that need no recording, the server ignores the last two.

A score [past the game's limits](#scores-past-the-limits) isn't in the list. The answer then ends with the line
`flagged` and the player's best such score, and so does each later answer to this player, until the maintainer decides. Their earlier entry stays.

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
| `too-long`  | is longer than 1024 bytes, or 128 KB for a post with a recording    |
| `rules`     | has no valid rules version, or one above the game's in `src/games.js` |
| `player`    | has a `player` that isn't an id, or has none and isn't a `list`     |
| `letters`   | has other letters than three from A to Z, or ones on the refused list in `src/letters.js` |
| `score`     | has a score that isn't a whole number from 1 up                     |
| `wave`      | has a `start_wave` or `wave` that can't be right, or is a post with a recording and is past the game's last ones |
| `seconds`   | has no valid number of seconds                                      |
| `too-high`  | is a post with a recording and a score over the game's ceiling for its waves |
| `too-fast`  | is a post with a recording and a score made in less than the shortest time for its waves |
| `recording` | is a post without a recording, under rules that need one            |
| `version`   | is a post with a recording from a version of the game that isn't in `src/games.js` |
| `too-often` | comes from a player or an internet address that [sends too often](#limits-on-sending) |
| `blocked`   | is a post from a player the maintainer [blocked](#look-after-the-scores) |

The server logs each refusal and each flagged score with the game id and the reason. For a run, it adds the
numbers, once it has checked that they are numbers:

```text
Refused a message for com.kc00l.obsi: letters (score 48000, starting wave 9, wave 10, 95 seconds)
Flagged a score for com.kc00l.obsi: too-high (score 80000, starting wave 9, wave 10, 95 seconds)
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
npm run scores -- flagged
npm run scores -- accept 4be19c07d2 80000
npm run scores -- reject 4be19c07d2 80000
npm run scores -- block 4be19c07d2
npm run scores -- unblock 4be19c07d2
npm run scores -- blocked
npm run scores -- clear
```

- `list` shows all the scores under the current rules. The last column is the
  player's **reference**, which the other commands take. It stays the same whatever
  happens to the scores, and nobody can post or change anything with it. For a game with
  recordings, one more column says how each [replay](#check-scores-by-replaying-them) went:
  `checked`, `waiting` or `no recording`.
- `delete` removes the player's entry from the list. They can post again.
- `flagged`, `accept` and `reject` are for [scores past the limits](#scores-past-the-limits).
- `block` removes all of the player's entries and flagged scores, older rules included, and refuses
  their next scores. It works on a player without an entry too. A blocked player can
  still ask for the list, and remove their entry when they stop posting. That doesn't undo
  the block, but the block forgets their letters and score.
- `unblock` lets them post again. It doesn't bring the entries back.
- `blocked` shows who is blocked, with the letters and score they had, or `-` if there are none.
- `clear` shows the list, asks you to type `clear`, then deletes all the scores in it.
  Nobody is blocked, and the scores under older rules stay.

A block is on the player's id. Someone who clears their game's save data gets a new id
and is a new player.

Add `--game com.example.game` for another game, `--rules 1` for
older rules, and `--online` for the online server.

### Scores past the limits

A score past one of the [game's limits](#add-a-game) is kept, but it is in no list. Look for them now and then, because
the server sends no message:

- `flagged` shows them, with the limit: `too-high`, `too-fast` or `wave`, for a wave past the game's last ones.
- `accept` puts the score in the list, unless the player has a better one there by now.
- `reject` deletes it. The player can post again.

Both take the score too, so that they never touch one that the player has sent since you looked.

A player has one flagged score for each rules version, their best. It goes away when they remove their entries. If
an honest run is flagged, raise that limit. Scores that come with a [recording](#check-scores-by-replaying-them)
are refused instead: the replay is their check.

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

## Check scores by replaying them

A modified game can send a believable fake. To find those, a game can send a recording
of each run. Once a day, a GitHub job (`.github/workflows/replays.yml`) plays the
recordings behind the game's top 10 again, with the game's own code:

- **The same score, waves and duration**: the entry is marked as checked, and its
  recording is deleted.
- **Something else**, or a replay that gives no result, or that twice fails or takes more than
  2 minutes: a mismatch. The job reports it, or also deletes the entry.
- **It couldn't be tried**, because a download failed or 90 minutes were over for example: the entry waits for the
  next day, and the job fails, so that GitHub sends the maintainer an email.

The job's summary lists all of them. A replay only proves that the recording leads to the
score. It doesn't catch a bot, or a run played in slow motion.

### Opt in

Add `replays` to the game in `src/games.js`, and raise `rules`:

```js
"com.example.game": {
  rules: 2, /* and the other numbers */
  replays: {
    since: 2,
    mismatches: "report",
    versions: {
      "1.4.0": { repository: "example/game", commit: "<full SHA>", engine: "4.2.0", script: "replay.lua" },
    },
  },
},
```

- `since` is the first rules version that needs recordings. Under it and later ones, a post
  without a recording is refused. Under older rules nothing changes, so older copies of the
  game keep posting to their own list. Take a new rules version: entries that are in a list
  already have no recording, and can't be checked.
- `mismatches` is `"report"` or `"delete"`. Start with `"report"`, for about two weeks. If
  every mismatch was a fake, change it to `"delete"`. A player whose entry is deleted isn't
  blocked.
- `versions` holds each version of the game that can post: its public GitHub repository, the
  exact commit, the Nekomata release that runs it, and the replay script. Add a new version
  here before you publish it. Keep the older ones for as long as copies of them are played. The job
  doesn't fetch git submodules.

With the [leaderboard library](https://nekomata-engine.github.io/community/libraries/leaderboard.html),
the game passes its `version` to `setup` and a `recording` to each `post`.

The server keeps a recording until its score is checked, the player beats it, or the entry
goes away. Only the best 100 entries under each rules version keep one, so that nobody can
fill the storage.

### The replay script

The job runs the script with `nekomata check`. The script is in the repository's top
folder, so it can `require` the game's modules. It reads the recording from the file that the
environment variable `REPLAY_RECORDING` names, plays it, prints one line and quits:

```text
replayed	<score>	<starting wave>	<wave reached>	<seconds>
```

The fields are separated by tabs. The numbers have to be the ones that the game posted; the
seconds can differ by less than 0.001. A game without waves prints 1 for both.

```lua
local Game = require("game")

function _init()
  local file = assert(io.open(os.getenv("REPLAY_RECORDING"), "rb"))
  State = { game = Game.from_recording(file:read("a")) }
  file:close()
end

function _update()
  for _ = 1, 10000 do -- steps
    if not Game.replay_step(State.game) then
      local run = Game.result(State.game)
      print(("replayed\t%d\t%d\t%d\t%.17g"):format(run.score, run.start_wave, run.wave, run.seconds))
      neko.quit()
      return
    end
  end
end
```

`nekomata check` stops an `_init` or an `_update` that takes 10 seconds, so a long run is
spread over several updates. The script can use 2 GB of memory. `test/replay-game/` holds a whole example.

To try it on your machine: `REPLAY_RECORDING=run.txt nekomata check replay.lua --frames 1000000`.

**Treat a recording as data from a stranger.** Read numbers from it with
`string.match` or `string.unpack`. Never pass it to `load`, to `os.execute` or to anything
else that runs it.

### What the game must do

A replay has to go through exactly the same run, on another machine:

- **Fixed steps.** The game advances by the same time in each step, whatever the frame rate,
  and the recording holds the input of each step. Count the steps to get the seconds.
- **A seed for each run.** Call `math.randomseed` when the run starts, and put the seed in the
  recording.
- **Nothing else changes the run**: not the clock, the save, the settings or the window's
  size. If one does, such as an upgrade bought earlier, put it in the recording.
- **No random numbers from the run's sequence while drawing**, or in effects that depend on
  the frame rate. Give those their own random numbers.
- **A sine and cosine in plain arithmetic**, where they change the run. `math.sin` and
  `math.cos` can differ in the last bits between computers. `math.sqrt` was the same on Linux
  and in Chromium.

Windows, macOS, Android and browsers other than Chromium haven't been compared yet. That is
one more reason to start with `"report"`.

### The job's key

The job needs [the online server's key](#the-key-of-the-online-server), as a secret of this
repository. Without a game that opted in, it does nothing and needs no key.

```sh
gh secret set ADMIN_KEY --repo nekomata-engine/leaderboard < ~/.config/nekomata-leaderboard/admin-key
```

Do it again after each `npm run online-key`, because the old key stops working.

To start the job by hand, run
`gh workflow run Replays --repo nekomata-engine/leaderboard`.

**GitHub switches a schedule off after 60 days without activity in a public repository.** It
sends an email first. To switch it on again:
`gh workflow enable Replays --repo nekomata-engine/leaderboard`.

Only the steps that get the scores and deal with the results get the key. The one between them
runs the games in a sandbox ([bubblewrap](https://github.com/containers/bubblewrap)), without
a network, a secret or any file but the engine, the game, the recording and the system's
programs. The job's log is public, so it never shows a recording or anything that stands for a
player.

To look at a mismatch, get the recordings to your own machine:

```sh
node bin/replays.js collect /tmp/replays --online
```

`waiting.json` in that folder names each entry's recording. Delete the folder afterwards.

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

`test/replays.test.js` runs the daily job's steps on the small game in `test/replay-game/`. It
needs [bubblewrap](https://github.com/containers/bubblewrap) (`sudo apt install bubblewrap`) and
Linux on x64, and is mostly skipped elsewhere.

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

After each deploy from GitHub, `bin/check-live.js` posts a score of 1 to each game's list as a made-up player `TST`, looks
for it and removes it. If that fails, so does the run, and GitHub sends an email. The new version stays online. Run
it yourself with `node bin/check-live.js`, or for your own machine with `node bin/check-live.js http://localhost:8787`.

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
| a post with a recording that is kept | up to about 250 more             | 2 to 4 more |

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
- `src/checks.js`, `src/letters.js`: which scores are flagged, and which letters are refused
- `src/flagged.js`: the scores past the limits, until the maintainer decides
- `src/limits.js`: how often someone can send
- `src/hash.js`: the hashes that stand for players' ids
- `src/messages.js`: reads what games send and writes the answers
- `src/admin.js`: checks the maintainer's key and reads what the command asks
- `src/moderation.js`: lists, deletes, blocks, and which scores wait for a replay
- `src/recordings.js`: keeps the recordings that wait for a replay
- `bin/scores.js`: the maintainer's command
- `bin/replays.js`, `replays/`: the daily job that replays the best scores
- `bin/check-live.js`: the check of the online server after each deploy
- `dev/`: made-up scores and games, and a look at the entries, the rows used and all that is stored, for
  your own machine only
- `test/`: the tests, and `test/server.js`, which starts a server for them

## License

Licensed under either of [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE) at your
option.
