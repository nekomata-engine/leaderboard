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
| `blocked`   | is a post from a player the maintainer [blocked](#look-after-the-scores) |

### Idle connections

The server closes a connection that sends nothing for 30 seconds, with code 1000 and
the reason `idle`. The time is `IDLE_SECONDS` in `wrangler.jsonc`. The server uses
WebSocket hibernation, so an open connection that says nothing doesn't keep it running.

## Look after the scores

A command lists a game's scores, deletes one, or blocks a player. It needs a secret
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
```

- `list` shows all the scores under the current rules. The last column is the
  player's **reference**, which the other commands take. It stays the same whatever
  happens to the scores, and nobody can post or change anything with it.
- `delete` removes the player's entry from the list. They can post again.
- `block` removes all of the player's entries, older rules included, and refuses
  their next scores. It works on a player without an entry too.
- `unblock` lets them post again. It doesn't bring the entries back.
- `blocked` shows who is blocked, with the letters and score they had.

A block is on the player's id. Someone who clears their game's save data gets a new id
and is a new player.

Add `--game com.example.game` for another game, `--rules 1` to list or delete under
older rules, and `--server` for another address.

### The key of the online server

Make another key for it, of 32 characters or more: the server ignores a shorter one.
This prints one. Keep it in a password manager, never in a file of this repository.

```sh
node -p 'crypto.randomBytes(32).toString("hex")'
```

Give it to the server after the [first deploy](#put-it-online). The second command
asks for the key, so it stays out of the terminal's history. Later deploys keep it.

```sh
npx wrangler login
npx wrangler secret put ADMIN_KEY
```

To use the command, put the key in the environment of one terminal. `read` waits for
you to paste it, and doesn't show it:

```sh
read -rs ADMIN_KEY && export ADMIN_KEY
npm run scores -- list --server https://leaderboard.<name>.workers.dev
```

The command sends the key in the `Authorization` header, over HTTPS only. Without
HTTPS it talks to nothing but your own machine. To change the key, run
`npx wrangler secret put ADMIN_KEY` again: the old one stops working. To turn the
command off, run `npx wrangler secret delete ADMIN_KEY`.

## Tests

```sh
npm test
```

They start the server in Cloudflare's local runtime and talk to it over a WebSocket,
as a game does. They run the maintainer's command on it too. No Cloudflare account is needed.

## Put it online

GitHub deploys the server to Cloudflare after each push to `main`, once the tests
pass. Until the two secrets below exist, it skips that step and says so in the run.
Pull requests run the tests only, without the secrets.

Do these steps once:

1. Create a [Cloudflare](https://dash.cloudflare.com) account and stay on the free
   Workers plan.
2. In the dashboard, open **Workers & Pages** and choose the account's `workers.dev`
   name, next to **Your subdomain**. Do this before the first deploy. The name becomes
   part of the address, `leaderboard.<name>.workers.dev`, and the address ships in
   every copy of a game, so don't change it afterwards.
3. Open **Manage account > Account API tokens** and create a token. Under
   **Permission policies**, open **Custom** and select **Edit Cloudflare Workers**.
   Limit it to this account. Cloudflare shows the token once, so copy it.
4. Copy the account ID too: in the list of accounts, open the menu at the end of the
   account's row and select **Copy Account ID**.
5. On GitHub, open this repository's **Settings > Secrets and variables > Actions** and
   add two repository secrets: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
6. Open **Actions > CI**, select **Run workflow** and run it on `main`.

If the first deploy is refused because of permissions, give the token the **Workers
Admin** role for all Workers: Cloudflare's pages disagree on whether the template can
create a new Worker.

### Check that it's online

Put the account's name in place of `<name>`. The server's address opened in a browser,
`https://leaderboard.<name>.workers.dev/com.kc00l.obsi`, shows `Connect with a WebSocket`.

This asks for OBSI's list and prints `list`, then the scores if there are any:

```sh
node -e 'const s = new WebSocket(process.argv[1]); s.onopen = () => s.send(`{"type":"list","rules":2}`); s.onmessage = (m) => { console.log(m.data); s.close(); }; s.onerror = () => console.log("no connection")' wss://leaderboard.<name>.workers.dev/com.kc00l.obsi
```

Desktop and Android games send no `User-Agent`, and Cloudflare may refuse such a
client. This connects the way they do:

```sh
curl -i --http1.1 --max-time 5 -H 'User-Agent:' -H 'Accept:' \
  -H 'Connection: Upgrade' -H 'Upgrade: websocket' \
  -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' \
  https://leaderboard.<name>.workers.dev/com.kc00l.obsi
```

`101 Switching Protocols` means that it got through; curl then stops with a timeout,
which is expected. `403` with error 1010 means that Cloudflare refused it. That check
can't be turned off on a `workers.dev` address.

### The free plan's limits

Each day, starting at midnight UTC, the free plan allows 100,000 requests to the
server, and for the Durable Objects 100,000 requests, 13,000 GB-s of running time,
5 million rows read and 100,000 rows written. Past a limit, Cloudflare answers with an
error until the next day. The limits are on Cloudflare's pages for
[Workers](https://developers.cloudflare.com/workers/platform/limits/) and
[Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/).

## Where things are

- `src/games.js`: the games and their settings
- `src/worker.js`: hands each connection to its game's leaderboard
- `src/leaderboard.js`: one game's scores and connections
- `src/messages.js`: reads what games send and writes the answers
- `src/admin.js`: checks the maintainer's key and reads what the command asks
- `src/moderation.js`: lists, deletes and blocks
- `bin/scores.js`: the maintainer's command
- `dev/`: made-up scores and a look at the entries, for your own machine only

## License

Licensed under either of [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE) at your
option.
