# Game Arcade

Two browser party games you can play with friends on the same Wi-Fi — no installs for players, just a link. Pick a game from the home page:

- **Bonk Arena** (2–8 players) — bump friends off a shrinking arena; last ball rolling scores a point, first to 5 wins.
- **Raja Mantri Chor Sipahi** (4 players) — the classic Indian guessing game; the Sipahi hunts the hidden Chor.

## Run it

Requires [Node.js](https://nodejs.org). The game server itself has zero dependencies — just run it. (`npm install` is only needed for the optional public-link sharing below.)

```
node server.js
```

Or on Windows, double-click `start.bat`.

- Open **http://localhost:3000** and choose a game.
- Friends on the same Wi-Fi open the LAN address printed in the console (also shown in each game's lobby). Everyone must open the **same** game to play together. Allow Node.js through the firewall if Windows asks.

## Play with someone on another network (free public link)

One-time setup: run `npm install` (installs [localtunnel](https://github.com/localtunnel/localtunnel), used only for sharing — the game server itself still has no dependencies).

Then double-click **`share.bat`** (Windows). It starts the server and opens a free public link with a short, memorable name:

```
https://khel-time.loca.lt
```

Share it with anyone, anywhere — no account or sign-up needed. Change the name by editing the `--subdomain khel-time` part of `share.bat`.

Notes:
- Keep the window open while playing; closing it stops the link.
- First-time visitors see a localtunnel reminder page: they type the IP number shown on that page and click **Continue** (once per person every 7 days), then the game loads.
- If the chosen name is already in use when you start, localtunnel gives a random one instead and prints it — share that address.

## Bonk Arena

| Action | Mouse | Keyboard | Phone |
| --- | --- | --- | --- |
| Move | Ball rolls toward the cursor | WASD / Arrow keys | Drag on the left side |
| Dash | Left click | Space | Tap the right side |
| Start game (lobby) | — | Enter | Start button |
| Mute | — | M | 🔊 button |

**Power-ups:** **BIG** (huge & heavy), **SPEED** (faster), **SHOCK** (blasts nearby players away). Short on players? Add bots from the lobby.

## Raja Mantri Chor Sipahi

Each round, four folded chits are shuffled and laid face-down — **every player taps one to grab their own secret role**, just like the real game. Empty seats fill with bots, so you can start with any number of people.

| Role | Points |
| --- | --- |
| 👑 Raja | 1000 |
| 🧔 Mantri | 800 |
| 👮 Sipahi | 500 if the guess is right, else 0 |
| 🥷 Chor | 0 if caught, else steals the Sipahi's 500 |

After everyone has picked, the Raja is revealed and the Sipahi must tap whichever remaining player they think is the Chor. Highest total after 8 rounds wins.

## Permanent free link (deploy to Render)

Host the game in the cloud so it has a stable link with **no reminder page**, reachable even when your PC is off.

1. Sign up at [render.com](https://render.com) (free) and connect your GitHub account.
2. **New ▸ Blueprint**, pick this repo, and approve the `render.yaml` it finds. (Or **New ▸ Web Service**: Build `npm install --omit=dev`, Start `node server.js`, Instance type **Free**.)
3. Deploy. Your link will be `https://<service-name>.onrender.com` — rename the service to change it.

The free instance sleeps after ~15 minutes idle, so the first visit after a quiet spell takes ~30–60 seconds to wake, then it's fast.

## Files

- `server.js` — HTTP + WebSocket server hosting both games
- `public/index.html` — game chooser (home page)
- `public/bonk.html`, `public/client.js` — Bonk Arena
- `public/raja.html`, `public/raja.js` — Raja Mantri Chor Sipahi
