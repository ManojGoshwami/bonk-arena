# BONK ARENA

A browser party game for 1–8 players. Bonk your friends off a shrinking arena — last ball rolling scores a point, first to 5 wins.

## Run it

Requires [Node.js](https://nodejs.org) (no `npm install` needed — zero dependencies).

```
node server.js
```

Or on Windows, double-click `start.bat`.

- Open **http://localhost:3000**
- Friends on the same Wi-Fi open the LAN address printed in the console (also shown in the game lobby). Allow Node.js through the firewall if Windows asks.

## How to play

| Action | Mouse | Keyboard | Phone |
| --- | --- | --- | --- |
| Move | Ball rolls toward the cursor | WASD / Arrow keys | Drag on the left side |
| Dash | Left click | Space | Tap the right side |
| Start game (lobby) | Enter | Start button |
| Mute | M | 🔊 button |

**Power-ups**
- **BIG** — huge and heavy, hard to push
- **SPEED** — faster movement
- **SHOCK** — blasts nearby players away

Short on players? Add bots from the lobby.

## Files

- `server.js` — HTTP + WebSocket server and authoritative game simulation
- `public/index.html` — page and UI
- `public/client.js` — rendering, input, sound
