# Game Arcade

Two browser party games you can play with friends on the same Wi-Fi — no installs for players, just a link. Pick a game from the home page:

- **Bonk Arena** (2–8 players) — bump friends off a shrinking arena; last ball rolling scores a point, first to 5 wins.
- **Raja Mantri Chor Sipahi** (4 players) — the classic Indian guessing game; the Sipahi hunts the hidden Chor.

## Run it

Requires [Node.js](https://nodejs.org) (no `npm install` needed — zero dependencies).

```
node server.js
```

Or on Windows, double-click `start.bat`.

- Open **http://localhost:3000** and choose a game.
- Friends on the same Wi-Fi open the LAN address printed in the console (also shown in each game's lobby). Everyone must open the **same** game to play together. Allow Node.js through the firewall if Windows asks.

## Play with someone on another network (free public link)

Double-click **`share.bat`** (Windows). It starts the server and opens a free [Cloudflare quick tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/), then prints a public link like `https://something.trycloudflare.com`. Share that link with anyone, anywhere — no account or sign-up needed.

Notes:
- Keep the window open while playing; closing it stops the link.
- The link is new each time you run it (quick tunnels are temporary).
- `share.bat` needs `tools/cloudflared.exe`. Download it once from the [cloudflared releases](https://github.com/cloudflare/cloudflared/releases/latest) (`cloudflared-windows-amd64.exe`) and save it as `tools/cloudflared.exe`.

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

## Files

- `server.js` — HTTP + WebSocket server hosting both games
- `public/index.html` — game chooser (home page)
- `public/bonk.html`, `public/client.js` — Bonk Arena
- `public/raja.html`, `public/raja.js` — Raja Mantri Chor Sipahi
