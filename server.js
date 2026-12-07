'use strict';
// BONK ARENA — multiplayer server. Zero dependencies: just run `node server.js`.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const PORT = Number(process.env.PORT) || 3000;
const PUB = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function lanIPs() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  }
  return out;
}

// ---------------------------------------------------------------- HTTP
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/info') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ips: lanIPs(), port: PORT }));
  }
  const file = url === '/' ? 'index.html' : url.slice(1);
  const fp = path.normalize(path.join(PUB, file));
  if (!fp.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(fp, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// ---------------------------------------------------------------- Minimal WebSocket
class Conn {
  constructor(socket) {
    this.socket = socket;
    this.buf = Buffer.alloc(0);
    this.open = true;
    this.onmessage = null;
    this.onclose = null;
    socket.on('data', d => this._data(d));
    socket.on('close', () => this._close());
    socket.on('error', () => this._close());
  }
  _close() {
    if (!this.open) return;
    this.open = false;
    try { this.socket.destroy(); } catch (e) { /* ignore */ }
    if (this.onclose) this.onclose();
  }
  _data(d) {
    this.buf = Buffer.concat([this.buf, d]);
    while (this.open) {
      if (this.buf.length < 2) return;
      const op = this.buf[0] & 15;
      const masked = this.buf[1] & 128;
      let len = this.buf[1] & 127;
      let off = 2;
      if (len === 126) { if (this.buf.length < 4) return; len = this.buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (this.buf.length < 10) return; len = Number(this.buf.readBigUInt64BE(2)); off = 10; }
      if (len > 65536) return this._close();
      const maskOff = off;
      if (masked) off += 4;
      if (this.buf.length < off + len) return;
      let payload = Buffer.from(this.buf.subarray(off, off + len));
      if (masked) { const m = this.buf.subarray(maskOff, maskOff + 4); for (let i = 0; i < payload.length; i++) payload[i] ^= m[i & 3]; }
      this.buf = this.buf.subarray(off + len);
      if (op === 8) return this._close();
      if (op === 9) { this._frame(10, payload); continue; }
      if (op === 1 && this.onmessage) this.onmessage(payload.toString('utf8'));
    }
  }
  _frame(op, payload) {
    if (!this.open) return;
    const len = payload.length;
    let h;
    if (len < 126) { h = Buffer.alloc(2); h[1] = len; }
    else if (len < 65536) { h = Buffer.alloc(4); h[1] = 126; h.writeUInt16BE(len, 2); }
    else { h = Buffer.alloc(10); h[1] = 127; h.writeBigUInt64BE(BigInt(len), 2); }
    h[0] = 0x80 | op;
    try { this.socket.write(Buffer.concat([h, payload])); } catch (e) { this._close(); }
  }
  send(str) { this._frame(1, Buffer.from(str)); }
}

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if ((req.headers.upgrade || '').toLowerCase() !== 'websocket' || !key) return socket.destroy();
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  socket.setNoDelay(true);
  onConnect(new Conn(socket));
});

// ---------------------------------------------------------------- Game
const COLORS = ['#ff4d6d', '#4dabff', '#ffd43b', '#69db7c', '#cc5de8', '#ff922b', '#3bc9db', '#f783ac'];
const BOT_NAMES = ['Bumpy', 'Wobble', 'Orbit', 'Pebble', 'Zippy', 'Boing', 'Nugget', 'Biscuit', 'Gizmo', 'Mochi'];
const MAX_PLAYERS = 8;
const ARENA_START = 300, ARENA_MIN = 120, SHRINK_DELAY = 6, SHRINK_TIME = 35;
const WIN_SCORE = 5;
const BASE_R = 18, BIG_R = 29;
const DASH_CD = 1.1;
const TICK = 60, DT = 1 / TICK;

function createBonkRoom(code) {
let nextId = 1;
let clock = 0;
const players = new Map();
const game = { phase: 'lobby', timer: 0, R: ARENA_START, roundTime: 0, round: 0, winner: '' };
let powerups = [];
let puTimer = 3;
let nextPu = 1;
let events = [];

const ev = (k, data) => events.push(Object.assign({ k }, data));
const feed = s => ev('feed', { s });
const list = () => [...players.values()];
const r1 = v => Math.round(v * 10) / 10;

function freeColor(pref) {
  const used = new Set(list().map(p => p.color));
  if (pref && COLORS.includes(pref) && !used.has(pref)) return pref;
  return COLORS.find(c => !used.has(c)) || COLORS[Math.floor(Math.random() * COLORS.length)];
}

function makePlayer(name, color, bot) {
  const p = {
    id: nextId++, name, color: freeColor(color), bot,
    x: 0, y: 0, vx: 0, vy: 0, fx: 1, fy: 0, r: BASE_R, mass: 1,
    alive: false, inRound: game.phase === 'lobby', score: 0,
    ax: 0, ay: 0, wantDash: false, dashCd: 0, dashT: 0, big: 0, speed: 0,
    lastHitBy: 0, lastHitAt: -99, respawn: 0.4, botDashWait: 0,
  };
  players.set(p.id, p);
  return p;
}

function randomSpot(rad) {
  for (let t = 0; t < 40; t++) {
    const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * rad;
    const x = Math.cos(a) * d, y = Math.sin(a) * d;
    if (list().every(q => !q.alive || Math.hypot(q.x - x, q.y - y) > q.r + BASE_R + 12)) return { x, y };
  }
  return { x: 0, y: 0 };
}

function spawn(p, x, y) {
  Object.assign(p, { x, y, vx: 0, vy: 0, alive: true, big: 0, speed: 0, dashCd: 0, dashT: 0, lastHitBy: 0, r: BASE_R, mass: 1 });
  ev('spawn', { x: r1(x), y: r1(y), c: p.color });
}

function startCountdown() {
  if (players.size < 2) return toLobby();
  game.phase = 'countdown'; game.timer = 3; game.R = ARENA_START; game.roundTime = 0; game.round++;
  powerups = []; puTimer = 4;
  const ps = list();
  ps.forEach((p, i) => {
    const a = i / ps.length * Math.PI * 2 - Math.PI / 2;
    p.inRound = true;
    spawn(p, Math.cos(a) * ARENA_START * 0.6, Math.sin(a) * ARENA_START * 0.6);
    p.fx = -Math.cos(a); p.fy = -Math.sin(a);
  });
}

function startGame() {
  for (const p of players.values()) p.score = 0;
  game.round = 0;
  feed('Game on! First to ' + WIN_SCORE + ' wins');
  startCountdown();
}

function toLobby() {
  game.phase = 'lobby'; game.R = ARENA_START; game.timer = 0;
  powerups = [];
  for (const p of players.values()) { p.inRound = true; if (!p.alive) p.respawn = 0.3; }
}

function endRound(w) {
  if (w) { w.score++; game.winner = w.name; ev('roundwin', { s: w.name, c: w.color }); }
  else { game.winner = ''; ev('roundwin', { s: '', c: '#fff' }); }
  if (w && w.score >= WIN_SCORE) { game.phase = 'gameOver'; game.timer = 7; ev('champ', { s: w.name, c: w.color }); feed('🏆 ' + w.name + ' wins the game!'); }
  else { game.phase = 'roundEnd'; game.timer = 3; }
}

function knockOut(p) {
  p.alive = false;
  p.respawn = 1.5;
  ev('fall', { x: r1(p.x), y: r1(p.y), c: p.color, r: p.r, id: p.id });
  const killer = players.get(p.lastHitBy);
  if (killer && killer !== p && clock - p.lastHitAt < 3) feed(killer.name + ' bonked ' + p.name + ' off!');
  else feed(p.name + ' fell off');
}

function botThink(p) {
  const R = game.R;
  const d0 = Math.hypot(p.x, p.y) || 1;
  let tx = 0, ty = 0;
  let best = null, bd = 1e9;
  for (const q of players.values()) {
    if (q === p || !q.alive) continue;
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < bd) { bd = d; best = q; }
  }
  let pu = null, pd = 1e9;
  for (const u of powerups) { const d = Math.hypot(u.x - p.x, u.y - p.y); if (d < pd) { pd = d; pu = u; } }

  if (d0 > R - 55 - p.r) { tx = -p.x; ty = -p.y; }                    // edge danger: run home
  else if (pu && pd < 220 && pd < bd) { tx = pu.x - p.x; ty = pu.y - p.y; }
  else if (best) {
    const bdc = Math.hypot(best.x, best.y) || 1;
    if (d0 < bdc - 10) { tx = best.x - p.x; ty = best.y - p.y; }       // I'm inside: charge outward
    else { tx = best.x - best.x / bdc * (best.r + p.r + 20) - p.x; ty = best.y - best.y / bdc * (best.r + p.r + 20) - p.y; }
    p.botDashWait -= DT;
    if (bd < 95 && p.dashCd <= 0 && p.botDashWait <= 0 && d0 < bdc + 20) {
      p.botDashWait = 0.4 + Math.random() * 1.2;
      p.ax = (best.x - p.x) / bd; p.ay = (best.y - p.y) / bd;
      p.wantDash = true;
      return;
    }
  }
  const m = Math.hypot(tx, ty) || 1;
  const wob = Math.sin(clock * 2 + p.id) * 0.35;
  p.ax += ((tx / m + wob * ty / m) - p.ax) * 0.15;
  p.ay += ((ty / m - wob * tx / m) - p.ay) * 0.15;
}

function tick() {
  clock += DT;
  const frozen = game.phase === 'countdown';

  if (game.phase === 'countdown') {
    game.timer -= DT;
    if (game.timer <= 0) { game.phase = 'playing'; game.timer = 0; ev('go', {}); }
  } else if (game.phase === 'playing') {
    game.roundTime += DT;
    const t = Math.max(0, game.roundTime - SHRINK_DELAY) / SHRINK_TIME;
    game.R = t <= 1 ? ARENA_START - (ARENA_START - ARENA_MIN) * t
      : Math.max(45, ARENA_MIN - (game.roundTime - SHRINK_DELAY - SHRINK_TIME) * 5);
  } else if (game.phase === 'roundEnd') {
    game.timer -= DT;
    if (game.timer <= 0) startCountdown();
  } else if (game.phase === 'gameOver') {
    game.timer -= DT;
    if (game.timer <= 0) toLobby();
  }

  // respawn in lobby
  if (game.phase === 'lobby') {
    for (const p of players.values()) {
      if (p.alive) continue;
      p.respawn -= DT;
      if (p.respawn <= 0) { const s = randomSpot(game.R * 0.6); spawn(p, s.x, s.y); }
    }
  }

  // movement
  for (const p of players.values()) {
    if (!p.alive) { p.wantDash = false; continue; }
    if (p.bot && !frozen) botThink(p);
    p.dashCd = Math.max(0, p.dashCd - DT);
    p.dashT = Math.max(0, p.dashT - DT);
    p.big = Math.max(0, p.big - DT);
    p.speed = Math.max(0, p.speed - DT);
    p.r += ((p.big > 0 ? BIG_R : BASE_R) - p.r) * 0.2;
    p.mass = p.big > 0 ? 2.6 : 1;

    let ax = frozen ? 0 : p.ax, ay = frozen ? 0 : p.ay;
    const m = Math.hypot(ax, ay);
    if (m > 1) { ax /= m; ay /= m; }
    if (m > 0.1) { p.fx = ax / Math.max(m, 1); p.fy = ay / Math.max(m, 1); const fm = Math.hypot(p.fx, p.fy) || 1; p.fx /= fm; p.fy /= fm; }
    const accel = 1000 * (p.speed > 0 ? 1.5 : 1) * (p.big > 0 ? 0.85 : 1);
    p.vx += ax * accel * DT;
    p.vy += ay * accel * DT;
    const drag = Math.exp(-2.6 * DT);
    p.vx *= drag; p.vy *= drag;

    if (p.wantDash && p.dashCd <= 0 && !frozen) {
      let dx = p.fx, dy = p.fy;
      if (m > 0.1) { dx = ax / m; dy = ay / m; }
      p.vx += dx * 560; p.vy += dy * 560;
      p.dashCd = DASH_CD; p.dashT = 0.25;
      ev('dash', { x: r1(p.x), y: r1(p.y), c: p.color, id: p.id });
    }
    p.wantDash = false;
    p.x += p.vx * DT;
    p.y += p.vy * DT;
  }

  // collisions
  const alive = list().filter(p => p.alive);
  for (let i = 0; i < alive.length; i++) {
    for (let j = i + 1; j < alive.length; j++) {
      const a = alive[i], b = alive[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d >= a.r + b.r || d === 0) continue;
      const nx = dx / d, ny = dy / d;
      const overlap = a.r + b.r - d, tm = a.mass + b.mass;
      a.x -= nx * overlap * b.mass / tm; a.y -= ny * overlap * b.mass / tm;
      b.x += nx * overlap * a.mass / tm; b.y += ny * overlap * a.mass / tm;
      const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rv >= 0) continue;
      const e = (a.dashT > 0 || b.dashT > 0) ? 2.0 : 1.35;
      const jmp = -(1 + e) * rv / (1 / a.mass + 1 / b.mass);
      a.vx -= jmp * nx / a.mass; a.vy -= jmp * ny / a.mass;
      b.vx += jmp * nx / b.mass; b.vy += jmp * ny / b.mass;
      a.lastHitBy = b.id; b.lastHitBy = a.id; a.lastHitAt = b.lastHitAt = clock;
      if (-rv > 90) ev('hit', { x: r1(a.x + nx * a.r), y: r1(a.y + ny * a.r), p: Math.min(1, -rv / 700), a: a.id, b: b.id });
    }
  }

  // powerups
  if (game.phase === 'lobby' || game.phase === 'playing') {
    puTimer -= DT;
    if (puTimer <= 0 && powerups.length < 3) {
      puTimer = 4 + Math.random() * 3;
      const s = randomSpot(game.R * 0.7);
      const types = ['big', 'speed', 'shock'];
      powerups.push({ id: nextPu++, type: types[Math.floor(Math.random() * 3)], x: s.x, y: s.y });
    }
  }
  powerups = powerups.filter(u => Math.hypot(u.x, u.y) < game.R - 10);
  for (const p of alive) {
    for (let i = powerups.length - 1; i >= 0; i--) {
      const u = powerups[i];
      if (Math.hypot(u.x - p.x, u.y - p.y) > p.r + 14) continue;
      powerups.splice(i, 1);
      ev('pickup', { x: r1(u.x), y: r1(u.y), t: u.type, id: p.id });
      if (u.type === 'big') p.big = 8;
      else if (u.type === 'speed') p.speed = 6;
      else {
        ev('shock', { x: r1(p.x), y: r1(p.y), c: p.color });
        for (const q of alive) {
          if (q === p) continue;
          const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1;
          if (d > 190) continue;
          const f = 720 * (1 - d / 230) / q.mass;
          q.vx += dx / d * f; q.vy += dy / d * f;
          q.lastHitBy = p.id; q.lastHitAt = clock;
        }
      }
    }
  }

  // falls
  for (const p of alive) if (Math.hypot(p.x, p.y) > game.R) knockOut(p);

  // round over?
  if (game.phase === 'playing') {
    const left = list().filter(p => p.inRound && p.alive);
    if (left.length <= 1) endRound(left[0]);
  }
}

function broadcast() {
  const msg = JSON.stringify({
    t: 's', ph: game.phase, tm: Math.ceil(game.timer), R: r1(game.R), rd: game.round, w: game.winner,
    p: list().map(p => [p.id, p.name, p.color, r1(p.x), r1(p.y), r1(p.r), p.alive ? 1 : 0, p.score, p.bot ? 1 : 0,
      p.dashT > 0 ? 1 : 0, p.big > 0 ? 1 : 0, p.speed > 0 ? 1 : 0, r1(p.dashCd), p.inRound ? 1 : 0]),
    u: powerups.map(u => [u.id, u.type, r1(u.x), r1(u.y)]),
    e: events,
  });
  events = [];
  for (const c of clients) c.send(msg);
}

// ---------------------------------------------------------------- Connections
const clients = new Set();
const clamp = v => Math.max(-1, Math.min(1, Number(v) || 0));

function bonkConnect(conn, firstJoin) {
  let me = null;
  clients.add(conn);
  conn.onclose = () => {
    clients.delete(conn);
    if (!me) return;
    players.delete(me.id);
    feed(me.name + ' left');
    if (!list().some(p => !p.bot)) { for (const p of list()) players.delete(p.id); toLobby(); }
  };
  const handle = m => {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'join' && !me) {
      if (players.size >= MAX_PLAYERS) {
        const bot = list().reverse().find(p => p.bot);
        if (!bot) return conn.send(JSON.stringify({ t: 'full' }));
        players.delete(bot.id);
      }
      const name = String(m.name || '').replace(/[<>]/g, '').trim().slice(0, 14) || 'Player' + nextId;
      me = makePlayer(name, m.color, false);
      conn.send(JSON.stringify({ t: 'welcome', id: me.id, code, win: WIN_SCORE, arena: ARENA_START, dashCd: DASH_CD }));
      feed(name + ' joined');
      return;
    }
    if (!me) return;
    if (m.t === 'in') { me.ax = clamp(m.ax); me.ay = clamp(m.ay); }
    else if (m.t === 'dash') me.wantDash = true;
    else if (m.t === 'start' && game.phase === 'lobby' && players.size >= 2) startGame();
    else if (m.t === 'addbot' && game.phase === 'lobby' && players.size < MAX_PLAYERS) {
      const used = new Set(list().map(p => p.name));
      const name = BOT_NAMES.find(n => !used.has(n)) || 'Bot' + nextId;
      makePlayer(name, null, true);
      feed(name + ' (bot) joined');
    } else if (m.t === 'rmbot' && game.phase === 'lobby') {
      const bot = list().reverse().find(p => p.bot);
      if (bot) { players.delete(bot.id); feed(bot.name + ' (bot) left'); }
    }
  };
  handle(firstJoin);
  return handle;
}
  return { game: 'bonk', addConn: bonkConnect, update: tick, broadcast, connCount: () => clients.size, code };
}

// ---------------------------------------------------------------- Rooms
const FACTORIES = { bonk: createBonkRoom, raja: createRajaRoom, quiz: createQuizRoom };
const rooms = new Map();                 // 4-letter code -> room
function makeCode() {
  const AL = 'ABCDEFGHJKLMNPQRSTUVWXYZ';  // no I/O to avoid confusion
  let code;
  do { code = Array.from({ length: 4 }, () => AL[Math.floor(Math.random() * AL.length)]).join(''); } while (rooms.has(code));
  return code;
}

// dispatch a new socket to a room: by code, or a fresh room if none given
function onConnect(conn) {
  let handler = null;
  conn.onmessage = txt => {
    let m;
    try { m = JSON.parse(txt); } catch (e) { return; }
    if (!handler) {
      if (!m || m.t !== 'join') return;
      const game = m.game === 'raja' ? 'raja' : m.game === 'quiz' ? 'quiz' : 'bonk';
      let room;
      if (m.code) {
        const code = String(m.code).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
        room = rooms.get(code);
        if (!room || room.game !== game) { conn.send(JSON.stringify({ t: 'nocode', code })); return; }
      } else {
        const code = makeCode();
        room = FACTORIES[game](code);
        rooms.set(code, room);
      }
      handler = room.addConn(conn, m);
      return;
    }
    handler(m);
  };
}

// ================================================================
// RAJA MANTRI CHOR SIPAHI  —  a second, turn-based party game
// ================================================================
function createRajaRoom(code) {
  const ROLES = {
    raja:   { name: 'Raja',   emoji: '👑', pts: 1000 },
    mantri: { name: 'Mantri', emoji: '🧔', pts: 800 },
    sipahi: { name: 'Sipahi', emoji: '👮', pts: 500 },
    chor:   { name: 'Chor',   emoji: '🥷', pts: 0 },
  };
  const BOTS = ['Raju', 'Chintu', 'Bablu', 'Golu', 'Pinky', 'Sonu', 'Guddu', 'Rani'];
  const MAX = 4, MAX_ROUNDS = 8;
  const clients = new Set();
  const players = new Map();      // id -> player
  let nextRid = 1;
  let events = [];
  const G = { phase: 'lobby', timer: 0, round: 0, maxRounds: MAX_ROUNDS, result: null };
  const plist = () => [...players.values()];
  const feed = s => events.push({ k: 'feed', s });

  function freeColor(pref) {
    const used = new Set(plist().map(p => p.color));
    if (pref && COLORS.includes(pref) && !used.has(pref)) return pref;
    return COLORS.find(c => !used.has(c)) || COLORS[0];
  }
  function make(name, color, bot) {
    const p = { id: nextRid++, name, color: freeColor(color), bot, score: 0, role: null, connected: !bot, botTimer: 0 };
    players.set(p.id, p);
    return p;
  }
  function addBot() {
    const used = new Set(plist().map(p => p.name));
    const name = BOTS.find(n => !used.has(n)) || 'Bot' + nextRid;
    make(name, null, true);
    feed(name + ' (bot) joined');
  }
  function toLobby() {
    G.phase = 'lobby'; G.round = 0; G.timer = 0; G.result = null;
    for (const p of plist()) { p.role = null; p.score = 0; }
    // drop disconnected players when back in the lobby
    for (const p of plist()) if (!p.connected && p.wasHuman) players.delete(p.id);
  }
  function startGame() {
    while (players.size < MAX) addBot();
    for (const p of plist()) p.score = 0;
    G.round = 0;
    feed('Game on! ' + MAX_ROUNDS + ' rounds — highest score wins');
    startRound();
  }
  function startRound() {
    G.round++;
    G.result = null;
    // four folded chits, shuffled; players will each grab one
    const roles = ['raja', 'mantri', 'sipahi', 'chor'].sort(() => Math.random() - 0.5);
    G.chits = roles.map((role, i) => ({ i, role, takenBy: null }));
    for (const p of plist()) { p.role = null; p.chit = -1; p.botTimer = 0.7 + Math.random() * 2.2; }
    G.phase = 'pick'; G.timer = 15;
    events.push({ k: 'shuffle' });
  }
  const byRole = r => plist().find(p => p.role === r);
  function claimChit(p, i) {
    if (!p || p.role || G.phase !== 'pick') return;
    const c = G.chits[i];
    if (!c || c.takenBy !== null) return;
    c.takenBy = p.id; p.role = c.role; p.chit = i;
    events.push({ k: 'pick', id: p.id });
    if (plist().every(q => q.role)) beginReveal();
  }
  function beginReveal() {
    G.phase = 'reveal'; G.timer = 2.8;
    events.push({ k: 'deal' });
  }
  function beginGuess() {
    G.phase = 'guess'; G.timer = 16;
    const s = byRole('sipahi');
    if (s && s.bot) s.botTimer = 1.6 + Math.random() * 1.8;
  }
  function resolve(guessId) {
    const sipahi = byRole('sipahi'), chor = byRole('chor');
    const correct = guessId === chor.id;
    for (const p of plist()) p.round = ROLES[p.role].pts;
    if (correct) { sipahi.round = ROLES.sipahi.pts; chor.round = 0; }
    else { sipahi.round = 0; chor.round = ROLES.sipahi.pts; }
    for (const p of plist()) p.score += p.round;
    G.result = { guessId, chorId: chor.id, sipahiId: sipahi.id, correct };
    G.phase = 'result'; G.timer = 5.5;
    feed(correct ? sipahi.name + ' caught the Chor! 🎉' : (byRole('chor').name + ' fooled the Sipahi! 😈'));
  }
  function endOrNext() {
    if (G.round >= G.maxRounds) {
      const win = plist().slice().sort((a, b) => b.score - a.score)[0];
      G.phase = 'gameOver'; G.timer = 9; G.winnerId = win ? win.id : 0;
      events.push({ k: 'champ' });
      if (win) feed('🏆 ' + win.name + ' wins with ' + win.score + '!');
    } else startRound();
  }

  function update(dt) {
    if (G.phase === 'pick') {
      G.timer -= dt;
      for (const p of plist()) {
        if (p.role || G.phase !== 'pick') continue;
        if (p.bot) {
          p.botTimer -= dt;
          if (p.botTimer <= 0) {
            const free = G.chits.filter(c => c.takenBy === null);
            if (free.length) claimChit(p, free[Math.floor(Math.random() * free.length)].i);
          }
        }
      }
      if (G.phase === 'pick' && G.timer <= 0) {   // time up: hand out the rest
        for (const p of plist()) {
          if (p.role) continue;
          const free = G.chits.filter(c => c.takenBy === null);
          if (free.length) claimChit(p, free[0].i);
        }
      }
    } else if (G.phase === 'reveal') {
      G.timer -= dt;
      if (G.timer <= 0) beginGuess();
    } else if (G.phase === 'guess') {
      G.timer -= dt;
      const s = byRole('sipahi');
      if (s && s.bot && s.role === 'sipahi') {
        s.botTimer -= dt;
        if (s.botTimer <= 0) {
          const cand = plist().filter(p => p.role !== 'raja' && p.id !== s.id);
          resolve(cand[Math.floor(Math.random() * cand.length)].id);
          return;
        }
      }
      if (G.timer <= 0) {           // timed out: random guess
        const cand = plist().filter(p => p.role !== 'raja' && p.role !== 'sipahi');
        resolve(cand[Math.floor(Math.random() * cand.length)].id);
      }
    } else if (G.phase === 'result') {
      G.timer -= dt;
      if (G.timer <= 0) endOrNext();
    } else if (G.phase === 'gameOver') {
      G.timer -= dt;
      if (G.timer <= 0) toLobby();
    }
  }

  function stateFor(myId) {
    const reveal = G.phase === 'result' || G.phase === 'gameOver';
    const guessing = G.phase === 'guess';
    const ps = plist().map(p => {
      const showRole = reveal || p.id === myId || p.role === 'raja' || (guessing && p.role === 'sipahi');
      return {
        id: p.id, name: p.name, color: p.color, bot: p.bot ? 1 : 0, conn: p.connected ? 1 : 0,
        score: p.score, role: showRole ? p.role : null, picked: p.role ? 1 : 0,
        cand: guessing && p.role !== 'raja' && p.role !== 'sipahi' ? 1 : 0,
        round: reveal ? (p.round || 0) : undefined,
      };
    });
    const me = players.get(myId);
    const chits = G.phase === 'pick' && G.chits ? G.chits.map(c => ({
      i: c.i, taken: c.takenBy ? 1 : 0, mine: c.takenBy === myId ? 1 : 0,
      byColor: c.takenBy ? ((players.get(c.takenBy) || {}).color || '#ccc') : null,
      role: c.takenBy === myId ? c.role : null,
    })) : null;
    return JSON.stringify({
      t: 's', game: 'raja', ph: G.phase, tm: Math.ceil(G.timer), round: G.round, maxRounds: G.maxRounds,
      youRole: me ? me.role : null, youSipahi: me && me.role === 'sipahi' && guessing ? 1 : 0,
      youPicked: me && me.role ? 1 : 0, chits,
      players: ps, result: G.result, winnerId: G.winnerId || 0, e: events,
    });
  }
  function broadcast() {
    for (const c of clients) { if (c._raId) c.send(stateFor(c._raId)); }
    events = [];
  }

  function rajaConnect(conn, firstJoin) {
    let me = null;
    clients.add(conn);
    conn.onclose = () => {
      clients.delete(conn);
      if (!me) return;
      if (G.phase === 'lobby') { players.delete(me.id); feed(me.name + ' left'); }
      else { me.connected = false; me.bot = true; me.wasHuman = true; feed(me.name + ' left — a bot takes over'); }
      if (!plist().some(p => p.connected)) { players.clear(); toLobby(); }
    };
    const handle = m => {
      if (!m || typeof m !== 'object') return;
      if (m.t === 'join' && !me) {
        if (players.size >= MAX) {
          const bot = G.phase === 'lobby' && plist().reverse().find(p => p.bot);
          if (!bot) return conn.send(JSON.stringify({ t: 'full' }));
          players.delete(bot.id);
        }
        const name = String(m.name || '').replace(/[<>]/g, '').trim().slice(0, 14) || 'Player' + nextRid;
        me = make(name, m.color, false);
        conn._raId = me.id;
        conn.send(JSON.stringify({ t: 'welcome', id: me.id, code, maxRounds: MAX_ROUNDS }));
        feed(name + ' joined');
        return;
      }
      if (!me) return;
      if (m.t === 'start' && G.phase === 'lobby' && players.size >= 1) startGame();
      else if (m.t === 'addbot' && G.phase === 'lobby' && players.size < MAX) addBot();
      else if (m.t === 'rmbot' && G.phase === 'lobby') {
        const bot = plist().reverse().find(p => p.bot);
        if (bot) { players.delete(bot.id); feed(bot.name + ' (bot) left'); }
      } else if (m.t === 'pickcard' && G.phase === 'pick') {
        claimChit(me, m.i | 0);
      } else if (m.t === 'guess' && G.phase === 'guess' && me.role === 'sipahi') {
        const target = players.get(m.id);
        if (target && target.role !== 'raja' && target.id !== me.id) resolve(target.id);
      }
    };
    handle(firstJoin);
    return handle;
  }

  return { game: 'raja', addConn: rajaConnect, update, broadcast, connCount: () => clients.size, code };
}

// ================================================================
// QUIZ BATTLE  —  multiplayer GK / exam-prep quiz
// ================================================================
function createQuizRoom(code) {
  let BANK = { categories: [], questions: [] };
  try { BANK = JSON.parse(fs.readFileSync(path.join(PUB, 'questions.json'), 'utf8')); }
  catch (e) { console.error('Could not load questions.json:', e.message); }
  const GROUP = {}; for (const c of BANK.categories) GROUP[c.id] = c.group;
  const BOTS = ['Ace', 'Quizzy', 'Brainy', 'Sparky', 'Einstein', 'Genie', 'Nova', 'Pixel'];
  const MAX = 8, QTIME = 18, REVEAL = 5;
  const ACCURACY = { easy: 0.85, medium: 0.65, hard: 0.5 };
  const clients = new Set();
  const players = new Map();
  let nextQ = 1, events = [];
  const G = { phase: 'lobby', timer: 0, qIndex: 0, total: 10, sel: [], diff: 'mixed', questions: [], q: null };
  const ALL_IDS = BANK.categories.map(c => c.id);
  const TP_IDS = BANK.categories.filter(c => c.group === 'timepass').map(c => c.id);
  const EX_IDS = BANK.categories.filter(c => c.group === 'exam').map(c => c.id);
  const plist = () => [...players.values()];
  const feed = s => events.push({ k: 'feed', s });
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x));

  function freeColor(pref) {
    const used = new Set(plist().map(p => p.color));
    if (pref && COLORS.includes(pref) && !used.has(pref)) return pref;
    return COLORS.find(c => !used.has(c)) || COLORS[0];
  }
  function make(name, color, bot) {
    const p = { id: nextQ++, name, color: freeColor(color), bot, score: 0, streak: 0,
      answer: -1, ansFrac: 0, gained: 0, connected: !bot, botIn: 0 };
    players.set(p.id, p);
    return p;
  }
  function addBot() {
    const used = new Set(plist().map(p => p.name));
    const name = BOTS.find(n => !used.has(n)) || 'Bot' + nextQ;
    make(name, null, true);
    feed(name + ' (bot) joined');
  }
  const nameOf = id => { const c = BANK.categories.find(c => c.id === id); return c ? c.name : id; };
  function label() {
    const s = G.sel.length ? G.sel : ALL_IDS;
    if (sameSet(s, ALL_IDS)) return 'All topics';
    if (sameSet(s, TP_IDS)) return 'Time-pass mix';
    if (sameSet(s, EX_IDS)) return 'Exam mix';
    if (s.length <= 2) return s.map(nameOf).join(' + ');
    return s.length + ' topics';
  }
  function toLobby() {
    G.phase = 'lobby'; G.timer = 0; G.qIndex = 0; G.q = null; G.questions = [];
    for (const p of plist()) { p.score = 0; p.streak = 0; p.answer = -1; p.gained = 0; }
    for (const p of plist()) if (!p.connected) players.delete(p.id);
  }
  function buildQuestions() {
    const sel = G.sel.length ? G.sel : ALL_IDS;
    let pool = BANK.questions.filter(q => sel.includes(q.cat));
    if (!pool.length) pool = BANK.questions.slice();
    let dpool = G.diff === 'mixed' ? pool.slice() : pool.filter(q => q.diff === G.diff);
    if (dpool.length < G.total) dpool = pool.slice();      // not enough at that level: use all levels in selection
    shuffle(dpool);
    const chosen = dpool.slice(0, G.total);                 // if selection has fewer than asked, just use what's there
    G.questions = chosen.map(src => {
      const order = shuffle(src.opts.map((_, i) => i));
      return { q: src.q, opts: order.map(i => src.opts[i]), a: order.indexOf(src.a), cat: src.cat, diff: src.diff };
    });
  }
  function startGame() {
    for (const p of plist()) { p.score = 0; p.streak = 0; }
    buildQuestions();
    if (!G.questions.length) { feed('No questions available.'); return; }
    G.qIndex = 0;
    feed('Quiz started! ' + G.total + ' questions — ' + label());
    startQuestion();
  }
  function startQuestion() {
    G.q = G.questions[G.qIndex];
    G.phase = 'question'; G.timer = QTIME;
    for (const p of plist()) {
      p.answer = -1; p.ansFrac = 0; p.gained = 0;
      if (p.bot) p.botIn = 2 + Math.random() * (QTIME - 6);
    }
    events.push({ k: 'q' });
  }
  function answer(p, i) {
    if (G.phase !== 'question' || p.answer !== -1) return;
    if (i < 0 || i >= G.q.opts.length) return;
    p.answer = i; p.ansFrac = Math.max(0, G.timer / QTIME);
    if (plist().every(q => q.answer !== -1)) G.timer = Math.min(G.timer, 0.4);  // all in: quick reveal
  }
  function reveal() {
    for (const p of plist()) {
      if (p.answer === G.q.a) {
        p.streak++;
        p.gained = 500 + Math.round(500 * p.ansFrac) + (p.streak >= 2 ? (p.streak - 1) * 50 : 0);
      } else { p.streak = 0; p.gained = 0; }
      p.score += p.gained;
    }
    G.phase = 'reveal'; G.timer = REVEAL;
  }
  function nextOrEnd() {
    G.qIndex++;
    if (G.qIndex >= G.questions.length) {
      const win = plist().slice().sort((a, b) => b.score - a.score)[0];
      G.phase = 'gameOver'; G.timer = 10; G.winnerId = win ? win.id : 0;
      events.push({ k: 'champ' });
      if (win) feed('🏆 ' + win.name + ' tops the quiz with ' + win.score + '!');
    } else startQuestion();
  }

  function update(dt) {
    if (G.phase === 'question') {
      G.timer -= dt;
      for (const p of plist()) {
        if (!p.bot || p.answer !== -1) continue;
        p.botIn -= dt;
        if (p.botIn <= 0) {
          const acc = ACCURACY[G.q.diff] || 0.65;
          if (Math.random() < acc) answer(p, G.q.a);
          else { let w = Math.floor(Math.random() * G.q.opts.length); if (w === G.q.a) w = (w + 1) % G.q.opts.length; answer(p, w); }
        }
      }
      if (G.timer <= 0) reveal();
    } else if (G.phase === 'reveal') {
      G.timer -= dt;
      if (G.timer <= 0) nextOrEnd();
    } else if (G.phase === 'gameOver') {
      G.timer -= dt;
      if (G.timer <= 0) toLobby();
    }
  }

  function stateFor(myId) {
    const reveal = G.phase === 'reveal';
    const playing = G.phase === 'question' || reveal;
    const me = players.get(myId);
    const ps = plist().map(p => ({
      id: p.id, name: p.name, color: p.color, bot: p.bot ? 1 : 0, conn: p.connected ? 1 : 0,
      score: p.score, streak: p.streak,
      answered: p.answer !== -1 ? 1 : 0,
      ans: reveal ? p.answer : (p.id === myId ? p.answer : undefined),
      gained: reveal ? p.gained : undefined,
      correct: reveal ? (p.answer === G.q.a ? 1 : 0) : undefined,
    }));
    return JSON.stringify({
      t: 's', game: 'quiz', ph: G.phase, tm: Math.ceil(G.timer),
      qIndex: G.qIndex, total: G.questions.length || G.total, sel: G.sel, catName: label(), diff: G.diff, reqTotal: G.total,
      question: playing && G.q ? { q: G.q.q, opts: G.q.opts, cat: G.q.cat, diff: G.q.diff } : null,
      correct: reveal ? G.q.a : null,
      youAnswer: me ? me.answer : -1,
      players: ps, winnerId: G.winnerId || 0, e: events,
    });
  }
  function broadcast() {
    for (const c of clients) { if (c._qId) c.send(stateFor(c._qId)); }
    events = [];
  }

  function quizConnect(conn, firstJoin) {
    let me = null;
    clients.add(conn);
    conn.onclose = () => {
      clients.delete(conn);
      if (!me) return;
      if (G.phase === 'lobby') { players.delete(me.id); feed(me.name + ' left'); }
      else { me.connected = false; me.bot = true; feed(me.name + ' left'); }
      if (!plist().some(p => p.connected)) { players.clear(); toLobby(); }
    };
    const handle = m => {
      if (!m || typeof m !== 'object') return;
      if (m.t === 'join' && !me) {
        if (players.size >= MAX) {
          const bot = G.phase === 'lobby' && plist().reverse().find(p => p.bot);
          if (!bot) return conn.send(JSON.stringify({ t: 'full' }));
          players.delete(bot.id);
        }
        const name = String(m.name || '').replace(/[<>]/g, '').trim().slice(0, 14) || 'Player' + nextQ;
        me = make(name, m.color, false);
        conn._qId = me.id;
        conn.send(JSON.stringify({ t: 'welcome', id: me.id, code, cats: BANK.categories, qtime: QTIME }));
        feed(name + ' joined');
        return;
      }
      if (!me) return;
      if (m.t === 'config' && G.phase === 'lobby') {
        if (Array.isArray(m.cats)) {
          const valid = [...new Set(m.cats)].filter(id => ALL_IDS.includes(id));
          G.sel = valid.length <= ALL_IDS.length ? valid : [];
        }
        if (['easy', 'medium', 'hard', 'mixed'].includes(m.diff)) G.diff = m.diff;
        if ([5, 10, 15].includes(m.total)) G.total = m.total;
      } else if (m.t === 'start' && G.phase === 'lobby' && players.size >= 1) startGame();
      else if (m.t === 'addbot' && G.phase === 'lobby' && players.size < MAX) addBot();
      else if (m.t === 'rmbot' && G.phase === 'lobby') {
        const bot = plist().reverse().find(p => p.bot);
        if (bot) { players.delete(bot.id); feed(bot.name + ' (bot) left'); }
      } else if (m.t === 'answer' && G.phase === 'question') {
        answer(me, m.i | 0);
      }
    };
    handle(firstJoin);
    return handle;
  }

  return { game: 'quiz', addConn: quizConnect, update, broadcast, connCount: () => clients.size, code };
}

// fixed-timestep loop (setInterval alone is jittery on Windows)
let last = process.hrtime.bigint(), acc = 0, tickN = 0;
setInterval(() => {
  const now = process.hrtime.bigint();
  acc += Number(now - last) / 1e9;
  last = now;
  if (acc > 0.25) acc = 0.25;
  while (acc >= DT) {
    for (const r of rooms.values()) r.update(DT);
    acc -= DT;
    if (++tickN % 2 === 0) for (const r of rooms.values()) r.broadcast();
  }
  for (const [c, r] of rooms) if (r.connCount() === 0) rooms.delete(c);  // drop empty rooms
}, 4);

server.listen(PORT, () => {
  console.log('\n  GAME ARCADE is running!  (Bonk Arena + Raja Mantri)\n');
  console.log('  On this computer:   http://localhost:' + PORT);
  for (const ip of lanIPs()) console.log('  Friends on Wi-Fi:   http://' + ip + ':' + PORT);
  console.log('\n  Press Ctrl+C to stop.\n');
});
