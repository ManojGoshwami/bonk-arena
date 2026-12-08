# Game Arcade

Three browser party games you can play with friends on the same Wi-Fi or over a public link — no installs for players, just a link. Pick a game from the home page:

- **Bonk Arena** (2–8 players) — bump friends off a shrinking arena; last ball rolling scores a point, first to 5 wins.
- **Raja Mantri Chor Sipahi** (4 players) — the classic Indian guessing game; the Sipahi hunts the hidden Chor.
- **Quiz Battle** (1–8 players) — multiplayer GK & government-exam-prep quiz; answer fast and correct to top the leaderboard.

## Run it

Requires [Node.js](https://nodejs.org). The game server itself has zero dependencies — just run it. (`npm install` is only needed for the optional public-link sharing below.)

```
node server.js
```

Or on Windows, double-click `start.bat`.

- Open **http://localhost:3000** and choose a game.
- Friends on the same Wi-Fi open the LAN address printed in the console (also shown in each game's lobby). Allow Node.js through the firewall if Windows asks.

### Playing together with a room code

Each game now uses **private rooms with a 4-letter code**:

1. One player clicks **Create new room** — the lobby shows a code like `ABCD` (with a "Copy invite link" button).
2. Everyone else enters that code on the game's start screen and clicks **Join room** — they land in the same room.
3. Opening a shared link such as `.../quiz.html?code=ABCD` pre-fills the code automatically.

Different codes are completely separate games, so many groups can play at once on the same server.

## Play with someone on another network (free public link)

Double-click **`share.bat`** (Windows). It starts the server and opens a free [Cloudflare quick tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/), then prints a public link like `https://something-random.trycloudflare.com`. Share that link with anyone, anywhere — they just click it and play, with **no reminder page or password**. No account or sign-up needed.

Notes:
- Keep the window open while playing; closing it stops the link.
- The link is new each time you run it (quick tunnels are temporary), so resend the current one.
- `share.bat` needs `tools/cloudflared.exe`. Download it once from the [cloudflared releases](https://github.com/cloudflare/cloudflared/releases/latest) (`cloudflared-windows-amd64.exe`) and save it as `tools/cloudflared.exe`.
- Want a short, memorable name instead (e.g. `khel-time.loca.lt`)? Run `npm install` then `npx lt --port 3000 --subdomain khel-time` — but localtunnel shows each visitor a one-time reminder page. For a permanent, gate-free link, use Render below.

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

## Quiz Battle

A live multiplayer quiz for both fun and serious prep:

- **Time-pass topics:** General Knowledge, Sports, Movies & TV, Science & Nature, Space & Astronomy, Food & Drink, Animals, Mythology.
- **Exam-prep topics (SSC/UPSC/Banking/Railways style):** Indian Polity, History, Geography, Economy, General Science, Static GK, Reasoning, Quant Aptitude, World GK, Computers & IT, English.
- **Pick any mix of topics** — one, several (e.g. Sports + Movies), a whole group, or all of them.
- **Difficulty:** Easy / Medium / Hard / Mixed. Pick 5, 10 or 15 questions per game.
- Everyone answers the same question at once; **faster correct answers score more**, with a streak bonus. Live leaderboard and a winner at the end. Empty seats can be filled with bots.
- Answer with the mouse or keys **1–4 / A–D**. Questions live in `public/questions.json` — add your own there.

## Permanent free link (deploy to Render)

Host the game in the cloud so it has a stable link with **no reminder page**, reachable from any laptop or phone even when your PC is off.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/ManojGoshwami/bonk-arena)

1. Sign up at [render.com](https://render.com) (free) — the fastest is **Sign in with GitHub**.
2. Click the **Deploy to Render** button above (or **New ▸ Blueprint**, pick this repo). Render reads `render.yaml` automatically; click **Apply**. (Manual alternative — **New ▸ Web Service**: Build `npm install --omit=dev`, Start `node server.js`, Instance type **Free**.)
3. Wait ~2 minutes for the first build. Your permanent link appears as `https://<service-name>.onrender.com` — share it with anyone, on any device. Rename the service to change the name.

The free instance sleeps after ~15 minutes idle, so the first visit after a quiet spell takes ~30–60 seconds to wake, then it's fast.

## Files

- `server.js` — HTTP + WebSocket server hosting all three games
- `public/index.html` — game chooser (home page)
- `public/bonk.html`, `public/client.js` — Bonk Arena
- `public/raja.html`, `public/raja.js` — Raja Mantri Chor Sipahi
- `public/quiz.html`, `public/quiz.js`, `public/questions.json` — Quiz Battle
- `render.yaml` — one-click Render deploy config
- `test/client.test.js` — headless client tests (`npm test`)
