# Leaderboard

The server that keeps online leaderboards for games made with
[Nekomata](https://github.com/nekomata-engine/nekomata). Games connect to it with
`net.connect`. It is a [Cloudflare Worker](https://developers.cloudflare.com/workers/)
with one Durable Object for each game, which keeps that game's scores.

It isn't online yet. For now it runs on your own machine.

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
"com.example.game": { rules: 1 },
```

`rules` is the game's rules version. Raise it when the scoring changes: scores made
under other rules are kept, but they are in a list of their own. Raise it here before
you publish the game that sends it.

The server refuses every game that isn't in this file.

## What goes over the connection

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
| `letters`    | three letters from A to Z                            |
| `score`      | a whole number from 1 up                             |
| `start_wave` | the wave the run started from, a whole number from 1 |
| `wave`       | the wave the run reached, `start_wave` or later      |
| `seconds`    | how long the run took, 0 or more                     |

A player has one entry for each rules version: their best score. A score that isn't
better changes nothing, the letters included. The answer is the same as for the list,
with `own`.

### Who a player is

The game makes a random id of 32 characters, `0` to `9` and `a` to `f`, and keeps it.
It works as a password: whoever knows it can change that player's entry. So the server
never sends an id to anyone, and stores and logs only its SHA-256 hash.

### Refusals

When the server refuses a message, the answer is `refused` and the reason. The
connection stays open.

```text
refused	malformed
```

| Reason      | The message                                                         |
| ----------- | ------------------------------------------------------------------- |
| `malformed` | isn't a JSON text message of a known `type`                         |
| `too-long`  | is longer than 1024 bytes                                           |
| `rules`     | has no valid rules version, or one above the game's in `src/games.js` |
| `player`    | has a `player` that isn't an id, or a post without one              |
| `letters`   | has other letters than three from A to Z                            |
| `score`     | has a score that isn't a whole number from 1 up                     |
| `wave`      | has a `start_wave` or `wave` that can't be right                    |
| `seconds`   | has no valid number of seconds                                      |

### Idle connections

The server closes a connection that sends nothing for 30 seconds, with code 1000 and
the reason `idle`. The time is `IDLE_SECONDS` in `wrangler.jsonc`. The server uses
WebSocket hibernation, so an open connection that says nothing doesn't keep it running.

## Tests

```sh
npm test
```

They start the server in Cloudflare's local runtime and talk to it over a WebSocket,
as a game does. No Cloudflare account is needed.

## Where things are

- `src/games.js`: the games and their settings
- `src/worker.js`: hands each connection to its game's leaderboard
- `src/leaderboard.js`: one game's scores and connections
- `src/messages.js`: reads what games send and writes the answers
- `dev/`: made-up scores and a look at the entries, for your own machine only

## License

Licensed under either of [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE) at your
option.
