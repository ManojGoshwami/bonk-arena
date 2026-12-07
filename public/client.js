'use strict';
// BONK ARENA — browser client
const COLORS = ['#ff4d6d', '#4dabff', '#ffd43b', '#69db7c', '#cc5de8', '#ff922b', '#3bc9db', '#f783ac'];
const PU = { big: { c: '#ff922b', s: 'BIG' }, speed: { c: '#3bc9db', s: 'SPEED' }, shock: { c: '#ffd43b', s: 'SHOCK' } };
const $ = id => document.getElementById(id);

const canvas = $('c'), ctx = canvas.getContext('2d');
let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = innerWidth; H = innerHeight;
  canvas.width = W * DPR; canvas.height = H * DPR;
  canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
}
addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------- helpers
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const f = c => Math.max(0, Math.min(255, Math.round(c + (amt > 0 ? (255 - c) * amt : c * amt))));
  return 'rgb(' + f(n >> 16) + ',' + f((n >> 8) & 255) + ',' + f(n & 255) + ')';
}
const lerp = (a, b, t) => a + (b - a) * t;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------------------------------------------------------------- sound
let actx = null, muted = localStorage.getItem('bonk-muted') === '1';
function tone(f, d, type = 'sine', v = 0.12, f2 = 0, delay = 0) {
  if (!actx || muted) return;
  const t = actx.currentTime + delay;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
  g.gain.setValueAtTime(v, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  o.connect(g).connect(actx.destination);
  o.start(t); o.stop(t + d + 0.02);
}
const sfx = {
  hit: p => { tone(180 + p * 140, 0.12, 'square', 0.05 + p * 0.1, 60); tone(520 + p * 300, 0.06, 'triangle', 0.06); },
  dash: () => tone(300, 0.15, 'sawtooth', 0.04, 900),
  fall: () => tone(600, 0.6, 'triangle', 0.12, 80),
  pickup: () => { tone(660, 0.08, 'square', 0.06); tone(990, 0.12, 'square', 0.06, 0, 0.07); },
  shock: () => { tone(120, 0.5, 'sawtooth', 0.12, 40); tone(900, 0.3, 'sine', 0.06, 200); },
  beep: () => tone(440, 0.15, 'square', 0.07),
  go: () => { tone(880, 0.3, 'square', 0.08); tone(1320, 0.3, 'square', 0.05); },
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.25, 'triangle', 0.1, 0, i * 0.11)),
  champ: () => [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, 0.3, 'triangle', 0.1, 0, i * 0.13)),
  spawn: () => tone(300, 0.12, 'sine', 0.05, 600),
};
function setMuted(m) { muted = m; localStorage.setItem('bonk-muted', m ? '1' : '0'); $('mute').textContent = m ? '🔇' : '🔊'; }

// ---------------------------------------------------------------- join screen
$('logo').innerHTML = [...'BONK ARENA'].map((ch, i) => ch === ' ' ? ' ' :
  '<span style="color:' + COLORS[i % COLORS.length] + ';animation-delay:' + (i * 0.09) + 's">' + ch + '</span>').join('');
let myColor = localStorage.getItem('bonk-color') || COLORS[Math.floor(Math.random() * COLORS.length)];
$('name').value = localStorage.getItem('bonk-name') || '';
COLORS.forEach(c => {
  const d = document.createElement('div');
  d.className = 'sw' + (c === myColor ? ' on' : '');
  d.style.background = c;
  d.onclick = () => { myColor = c; document.querySelectorAll('.sw').forEach(s => s.classList.toggle('on', s === d)); };
  $('colors').appendChild(d);
});
function play(code) {
  const name = $('name').value.trim() || 'Player';
  localStorage.setItem('bonk-name', name);
  localStorage.setItem('bonk-color', myColor);
  try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = null; }
  $('join').hidden = true;
  $('hud').hidden = false;
  setMuted(muted);
  connect(name, myColor, code || null);
}
function joinByCode() {
  const code = $('code').value.toUpperCase().replace(/[^A-Z]/g, '');
  if (code.length !== 4) { showErr('Enter the 4-letter code.'); return; }
  play(code);
}
function showErr(msg) { const e = $('codeErr'); e.textContent = msg; e.hidden = false; }
$('play').onclick = () => play(null);
$('joinBtn').onclick = joinByCode;
$('code').addEventListener('input', () => { $('codeErr').hidden = true; $('code').value = $('code').value.toUpperCase().replace(/[^A-Z]/g, ''); });
$('code').addEventListener('keydown', e => { if (e.key === 'Enter') joinByCode(); });
$('name').addEventListener('keydown', e => { if (e.key === 'Enter') ($('code').value.trim() ? joinByCode() : play(null)); });
const urlCode = new URLSearchParams(location.search).get('code');
if (urlCode) $('code').value = urlCode.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
$('name').focus();

// ---------------------------------------------------------------- network
let ws = null, myId = 0, WIN = 5, ARENA = 300, DASH_CD = 1.1, connected = false, roomCode = '';
let prev = null, curr = null, currAt = 0, interval = 33;
const send = o => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

function connect(name, color, code) {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = () => { connected = true; send(Object.assign({ t: 'join', game: 'bonk', name, color }, code ? { code } : {})); };
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.t === 's') onState(m);
    else if (m.t === 'welcome') { myId = m.id; WIN = m.win; ARENA = m.arena; DASH_CD = m.dashCd; roomCode = m.code; showRoomCode(); }
    else if (m.t === 'nocode') { try { ws.close(); } catch (x) {} $('hud').hidden = true; $('join').hidden = false; showErr('No room "' + m.code + '" found. Check the code.'); $('code').focus(); }
    else if (m.t === 'full') centerMsg('<div class="mid">Game is full (8 players)</div>');
  };
  ws.onclose = () => {
    connected = false;
    centerMsg('<div class="mid">Disconnected</div><div class="small">Is the server still running? Refresh to rejoin.</div>');
  };
}

function onState(s) {
  const now = performance.now();
  if (curr) interval = interval * 0.9 + Math.min(100, Math.max(10, now - currAt)) * 0.1;
  s.map = new Map(s.p.map(a => [a[0], a]));
  if (curr && curr.ph !== s.ph && s.ph === 'countdown') lastBeep = 99;
  prev = curr; curr = s; currAt = now;
  for (const e of s.e) handleEvent(e);
  updateHud(s);
}

// ---------------------------------------------------------------- effects
const particles = [], rings = [], fallers = [], floaters = [];
const trails = new Map(), faces = new Map();
let shake = 0, goFlash = 0, lastBeep = 99;

function burst(x, y, color, n, speed, life = 0.6, size = 4) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random() * 0.7);
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, max: life, color, size: size * (0.5 + Math.random()) });
  }
}
function myPos() { const p = curr && curr.map.get(myId); return p ? { x: p[3], y: p[4] } : null; }
function nearMe(x, y, d) { const m = myPos(); return m && Math.hypot(m.x - x, m.y - y) < d; }

function handleEvent(e) {
  switch (e.k) {
    case 'hit':
      burst(e.x, e.y, '#ffc93c', 4 + Math.round(e.p * 8), 120 + e.p * 300, 0.4, 4);
      burst(e.x, e.y, '#ff5d8f', 3 + Math.round(e.p * 6), 100 + e.p * 260, 0.4, 3);
      rings.push({ x: e.x, y: e.y, r: 4, max: 20 + e.p * 40, life: 0.25, maxLife: 0.25, c: '#ff9a3c', w: 4 });
      if (e.p > 0.35) floaters.push({ x: e.x, y: e.y, s: ['BONK!', 'POW!', 'BOING!', 'WHAM!'][Math.floor(Math.random() * 4)], c: '#ff5d8f', t: 0 });
      if (e.a === myId || e.b === myId) shake = Math.max(shake, 4 + e.p * 10);
      if (e.a === myId || e.b === myId || nearMe(e.x, e.y, 250)) sfx.hit(e.p);
      break;
    case 'dash':
      burst(e.x, e.y, e.c, 8, 90, 0.35, 3);
      if (e.id === myId) sfx.dash();
      break;
    case 'fall':
      fallers.push({ x: e.x, y: e.y, r: e.r, c: e.c, t: 0 });
      burst(e.x, e.y, e.c, 20, 160, 0.7, 4);
      if (e.id === myId) shake = 14;
      sfx.fall();
      break;
    case 'pickup':
      burst(e.x, e.y, PU[e.t].c, 18, 180, 0.5, 3);
      floaters.push({ x: e.x, y: e.y, s: PU[e.t].s + '!', c: PU[e.t].c, t: 0 });
      if (e.id === myId || nearMe(e.x, e.y, 300)) sfx.pickup();
      break;
    case 'shock':
      rings.push({ x: e.x, y: e.y, r: 10, max: 200, life: 0.45, maxLife: 0.45, c: '#ffd43b', w: 8 });
      rings.push({ x: e.x, y: e.y, r: 5, max: 140, life: 0.35, maxLife: 0.35, c: e.c, w: 4 });
      shake = Math.max(shake, 8);
      sfx.shock();
      break;
    case 'spawn':
      rings.push({ x: e.x, y: e.y, r: 30, max: 2, life: 0.3, maxLife: 0.3, c: e.c, w: 3 });
      break;
    case 'go': goFlash = 0.9; sfx.go(); break;
    case 'roundwin': sfx.win(); break;
    case 'champ': sfx.champ(); confetti(); break;
    case 'feed': addFeed(e.s); break;
  }
}
function confetti() {
  for (let i = 0; i < 160; i++) {
    const a = Math.random() * Math.PI * 2, v = 100 + Math.random() * 400;
    particles.push({ x: 0, y: 0, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 150, life: 2.5, max: 2.5,
      color: COLORS[i % COLORS.length], size: 4 + Math.random() * 4, grav: 1 });
  }
}

// ---------------------------------------------------------------- HUD
const feedEl = $('feed');
function addFeed(text) {
  const d = document.createElement('div');
  d.textContent = text;
  feedEl.appendChild(d);
  while (feedEl.children.length > 5) feedEl.firstChild.remove();
  setTimeout(() => { d.style.opacity = '0'; setTimeout(() => d.remove(), 500); }, 4500);
}
let lastCenter = '', lastScores = '';
function centerMsg(html) {
  if (html === lastCenter) return;
  lastCenter = html;
  $('center').innerHTML = html;
  const f = $('center').firstElementChild;
  if (f) f.classList.add('pop');
}

function updateHud(s) {
  const me = s.map.get(myId);
  // scoreboard
  const rows = [...s.p].sort((a, b) => b[7] - a[7] || a[0] - b[0]).map(p => {
    let pips = '';
    for (let i = 0; i < WIN; i++) pips += '<span class="pip"' + (i < p[7] ? ' style="background:' + p[2] + '"' : '') + '></span>';
    const out = s.ph !== 'lobby' && (!p[6] || !p[13]);
    return '<div class="row' + (out ? ' out' : '') + (p[0] === myId ? ' mine' : '') + '"><span class="dot" style="background:' + p[2] + '"></span>' +
      '<span class="nm' + (p[0] === myId ? ' me' : '') + '">' + esc(p[1]) + (p[0] === myId ? ' (you)' : '') + '</span>' +
      (p[8] ? '<span class="bot">BOT</span>' : '') + '<span class="pips">' + pips + '</span></div>';
  }).join('');
  const sc = '<div class="title">' + (s.ph === 'lobby' ? 'PLAYERS · ' + s.p.length + '/8' : 'ROUND ' + s.rd + ' · FIRST TO ' + WIN) + '</div>' + rows;
  if (sc !== lastScores) { lastScores = sc; $('scores').innerHTML = sc; }

  // lobby panel
  $('lobby').hidden = s.ph !== 'lobby';
  if (s.ph === 'lobby') {
    $('startBtn').disabled = s.p.length < 2;
    $('lobbyText').textContent = s.p.length < 2
      ? 'Warm-up — invite friends or add a bot to start'
      : 'Warm-up — anyone can press Start (or Enter) when ready';
  }

  // center text
  if (!connected) return;
  if (s.ph === 'countdown') {
    centerMsg('<div class="big" style="color:#ff5d8f">' + s.tm + '</div><div class="small">Round ' + s.rd + '</div>');
    if (s.tm !== lastBeep) { lastBeep = s.tm; sfx.beep(); }
  } else if (s.ph === 'roundEnd') {
    const w = s.p.find(p => p[1] === s.w);
    centerMsg(s.w ? '<div class="mid" style="color:' + (w ? w[2] : '#fff') + '">' + esc(s.w) + ' wins the round!</div>'
      : '<div class="mid">Nobody survived!</div>');
  } else if (s.ph === 'gameOver') {
    const w = s.p.find(p => p[1] === s.w);
    centerMsg('<div class="small">🏆 CHAMPION 🏆</div><div class="big" style="color:' + (w ? w[2] : '#ffd43b') + '">' + esc(s.w) + '</div>');
  } else if (s.ph === 'playing') {
    if (goFlash > 0) centerMsg('<div class="big" style="color:#22b86a">BONK!</div>');
    else if (me && !me[13]) centerMsg('<div class="small">You joined mid-round — you\'ll play next round</div>');
    else if (me && !me[6]) centerMsg('<div class="small">You\'re out! Spectating…</div>');
    else centerMsg('');
  } else centerMsg('');

  // dash cooldown
  const cd = me ? me[12] : 0;
  const bar = $('dashbar').firstElementChild;
  bar.style.width = (100 * (1 - cd / DASH_CD)) + '%';
  bar.style.background = cd > 0 ? '#c9cce6' : '';

  // final podium
  renderResults(s);
}

// ---------------- Olympic podium ----------------
function podiumHTML(sorted) {
  const top = sorted.slice(0, 3);
  const slots = [{ p: top[1], rank: 2, cls: 'second' }, { p: top[0], rank: 1, cls: 'first' }, { p: top[2], rank: 3, cls: 'third' }];
  const medal = { 1: '🥇', 2: '🥈', 3: '🥉' };
  const cols = slots.map(sl => {
    if (!sl.p) return '<div class="col empty"></div>';
    return '<div class="col ' + sl.cls + '">' +
      '<div class="medal">' + medal[sl.rank] + '</div>' +
      '<div class="ava" style="background:' + sl.p.color + '">' + esc((sl.p.name[0] || '?').toUpperCase()) + '</div>' +
      '<div class="pn">' + esc(sl.p.name) + '</div>' +
      '<div class="ps">' + sl.p.score + ' pts</div>' +
      '<div class="block">' + sl.rank + '</div></div>';
  }).join('');
  let rest = '';
  if (sorted.length > 3) rest = '<div class="rest">' + sorted.slice(3).map((p, i) =>
    '<div>' + (i + 4) + '. ' + esc(p.name) + ' — ' + p.score + ' pts</div>').join('') + '</div>';
  return '<div class="ptitle">🏆 Final Results</div><div class="prow">' + cols + '</div>' + rest;
}
let resultsShown = false;
function renderResults(s) {
  if (s.ph === 'gameOver') {
    if (!resultsShown) {
      resultsShown = true;
      const sorted = s.p.map(p => ({ name: p[1], color: p[2], score: p[7] })).sort((a, b) => b.score - a.score);
      $('results').innerHTML = podiumHTML(sorted) + '<div class="psub">New game starting shortly…</div>';
      $('results').hidden = false;
    }
  } else { resultsShown = false; $('results').hidden = true; }
}

// room code + invite link
function showRoomCode() {
  if (!$('roomCode')) return;
  const base = location.href.split('?')[0];
  $('roomCode').innerHTML = '<div class="lbl">ROOM CODE — share it with friends</div><div class="cd">' + esc(roomCode) + '</div>' +
    '<button id="copyLink">📋 Copy invite link</button>';
  $('copyLink').onclick = () => {
    navigator.clipboard && navigator.clipboard.writeText(base + '?code=' + roomCode);
    $('copyLink').textContent = '✓ Link copied!';
    setTimeout(() => { if ($('copyLink')) $('copyLink').textContent = '📋 Copy invite link'; }, 2000);
  };
  buildInvite();
}
let lanInfo = null;
function buildInvite() {
  if (!lanInfo || !$('invite')) return;
  const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(location.hostname);
  const p = location.pathname;
  const q = roomCode ? '?code=' + roomCode : '';
  const urls = local ? lanInfo.ips.map(ip => 'http://' + ip + ':' + lanInfo.port + p + q) : [location.href.split('?')[0] + q];
  $('invite').innerHTML = urls.length ? 'Same Wi-Fi? Also open: ' + urls.map(u => '<b>' + esc(u) + '</b>').join(' or ') : '';
}
fetch('/info').then(r => r.json()).then(info => { lanInfo = info; buildInvite(); }).catch(() => {});

$('addBot').onclick = () => send({ t: 'addbot' });
$('rmBot').onclick = () => send({ t: 'rmbot' });
$('startBtn').onclick = () => send({ t: 'start' });
$('mute').onclick = () => setMuted(!muted);
document.querySelectorAll('#lobby button, #mute').forEach(b => b.addEventListener('keydown', e => { if (e.code === 'Space' || e.code === 'Enter') e.preventDefault(); }));

// ---------------------------------------------------------------- input
const keys = new Set();
let stickX = 0, stickY = 0, sentAx = 9, sentAy = 9;
// mouse: the ball rolls toward the cursor; click = dash toward it
let mouseOn = false, mouseX = 0, mouseY = 0, mouseAx = 0, mouseAy = 0;
const view = { cx: 0, cy: 0, scale: 1 };      // world -> screen, updated every frame
let myScreen = null;                           // my ball's on-screen position
function updateMouseVector() {
  mouseAx = mouseAy = 0;
  if (!mouseOn || !myScreen) return;
  const dx = mouseX - myScreen.x, dy = mouseY - myScreen.y, d = Math.hypot(dx, dy);
  const dead = 6, full = 110 * view.scale;     // close to the ball = gentle, far = full speed
  if (d < dead) return;
  const k = Math.min(1, (d - dead) / Math.max(20, full));
  mouseAx = dx / d * k; mouseAy = dy / d * k;
}
const keyMoving = () => ['KeyA', 'KeyD', 'KeyW', 'KeyS', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].some(k => keys.has(k));
canvas.addEventListener('mousemove', e => { mouseOn = true; mouseX = e.clientX; mouseY = e.clientY; });
canvas.addEventListener('mousedown', e => {
  if (e.button !== 0 || !$('join').hidden) return;
  mouseOn = true; mouseX = e.clientX; mouseY = e.clientY;
  updateMouseVector(); sendInput(true);
  send({ t: 'dash' });
});
canvas.addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('mouseleave', () => { mouseOn = false; sendInput(); });

function sendInput(force) {
  let ax = stickX, ay = stickY;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) ax -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) ax += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) ay -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) ay += 1;
  if (!keyMoving() && stickTouch === null) { ax = mouseAx; ay = mouseAy; }
  const m = Math.hypot(ax, ay);
  if (m > 1) { ax /= m; ay /= m; }
  ax = Math.round(ax * 20) / 20; ay = Math.round(ay * 20) / 20;
  if (force || ax !== sentAx || ay !== sentAy) { sentAx = ax; sentAy = ay; send({ t: 'in', ax, ay }); }
}
addEventListener('keydown', e => {
  if (!$('join').hidden) return;
  if (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') { e.preventDefault(); if (!e.repeat) send({ t: 'dash' }); return; }
  if (e.code === 'Enter') { send({ t: 'start' }); return; }
  if (e.code === 'KeyM') { setMuted(!muted); return; }
  if (e.code.startsWith('Arrow')) e.preventDefault();
  keys.add(e.code);
  if (keyMoving()) mouseOn = false;           // keyboard takes over until the mouse moves again
  sendInput();
});
addEventListener('keyup', e => { keys.delete(e.code); sendInput(); });
addEventListener('blur', () => { keys.clear(); sendInput(); });
setInterval(() => sendInput(true), 200);

// touch: left side = joystick, right side = dash
var stickTouch = null, sx = 0, sy = 0;
const stickEl = $('stick'), knob = stickEl.firstElementChild;
addEventListener('touchstart', e => {
  document.body.classList.add('touch');
  if (!$('join').hidden || e.target.closest('button')) return;
  for (const t of e.changedTouches) {
    if (t.clientX < W * 0.5 && stickTouch === null) {
      stickTouch = t.identifier; sx = t.clientX; sy = t.clientY;
      stickEl.style.display = 'block'; stickEl.style.left = sx + 'px'; stickEl.style.top = sy + 'px';
      knob.style.transform = '';
    } else if (t.clientX >= W * 0.5) send({ t: 'dash' });
  }
  e.preventDefault();
}, { passive: false });
addEventListener('touchmove', e => {
  for (const t of e.changedTouches) {
    if (t.identifier !== stickTouch) continue;
    let dx = (t.clientX - sx) / 50, dy = (t.clientY - sy) / 50;
    const m = Math.hypot(dx, dy);
    if (m > 1) { dx /= m; dy /= m; }
    stickX = dx; stickY = dy;
    knob.style.transform = 'translate(' + dx * 32 + 'px,' + dy * 32 + 'px)';
    sendInput();
  }
  e.preventDefault();
}, { passive: false });
function endTouch(e) {
  for (const t of e.changedTouches) if (t.identifier === stickTouch) {
    stickTouch = null; stickX = stickY = 0; stickEl.style.display = 'none'; sendInput();
  }
}
addEventListener('touchend', endTouch);
addEventListener('touchcancel', endTouch);

// ---------------------------------------------------------------- rendering
const bubbles = Array.from({ length: 26 }, (_, i) => ({ x: Math.random(), y: Math.random(), r: 14 + Math.random() * 46,
  sp: 6 + Math.random() * 14, p: Math.random() * 6, c: COLORS[i % COLORS.length] }));
const clouds = Array.from({ length: 6 }, () => ({ x: Math.random(), y: Math.random() * 0.9, s: 0.6 + Math.random() * 0.8, sp: 4 + Math.random() * 8 }));
let lastFrame = performance.now(), time = 0;

function drawCloud(x, y, s) {
  ctx.beginPath();
  ctx.arc(x, y, 30 * s, 0, Math.PI * 2);
  ctx.arc(x + 32 * s, y - 14 * s, 38 * s, 0, Math.PI * 2);
  ctx.arc(x + 70 * s, y, 30 * s, 0, Math.PI * 2);
  ctx.rect(x, y - 2 * s, 70 * s, 30 * s);
  ctx.fill();
}

function drawBackground() {
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#9fe0ff'); g.addColorStop(0.55, '#d9ccff'); g.addColorStop(1, '#ffd1e8');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,.75)';
  for (const c of clouds) {
    const x = ((c.x * (W + 300) + time * c.sp) % (W + 300)) - 150;
    drawCloud(x, c.y * H, c.s);
  }
  for (const b of bubbles) {
    const y = ((b.y * (H + 200) - time * b.sp) % (H + 200) + H + 200) % (H + 200) - 100;
    const x = b.x * W + Math.sin(time * 0.6 + b.p) * 20;
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = b.c;
    ctx.beginPath(); ctx.arc(x, y, b.r, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(x - b.r * 0.35, y - b.r * 0.35, b.r * 0.22, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawArena(R, ph) {
  const danger = ph === 'playing' && R < ARENA - 1;
  // original-size ghost ring
  ctx.setLineDash([8, 12]);
  ctx.strokeStyle = 'rgba(255,255,255,.7)';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, 0, ARENA, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  // soft drop shadow + platform side
  ctx.fillStyle = 'rgba(90,80,160,.18)';
  ctx.beginPath(); ctx.ellipse(0, 40, R * 1.02, R * 0.98, 0, 0, Math.PI * 2); ctx.fill();
  const side = ctx.createLinearGradient(0, R - 40, 0, R + 22);
  side.addColorStop(0, '#b9a6ff'); side.addColorStop(1, '#8f7cf0');
  ctx.fillStyle = side;
  ctx.beginPath(); ctx.ellipse(0, 18, R, R, 0, 0, Math.PI * 2); ctx.fill();
  // top surface
  const g = ctx.createRadialGradient(0, -R * 0.35, R * 0.05, 0, 0, R);
  g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#eef0ff');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
  // candy rings + pie slices
  ctx.save();
  ctx.clip();
  for (let i = 0; i < 12; i++) {
    ctx.fillStyle = i % 2 ? 'rgba(160,140,255,.06)' : 'rgba(255,120,170,.05)';
    ctx.beginPath(); ctx.moveTo(0, 0);
    ctx.arc(0, 0, ARENA, i / 12 * Math.PI * 2 + time * 0.05, (i + 1) / 12 * Math.PI * 2 + time * 0.05);
    ctx.closePath(); ctx.fill();
  }
  ctx.lineWidth = 3;
  for (let rr = 60; rr < ARENA; rr += 60) {
    ctx.strokeStyle = 'rgba(160,140,255,.12)';
    ctx.beginPath(); ctx.arc(0, 0, rr, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,201,60,.25)';
  ctx.beginPath(); ctx.arc(0, 0, 26, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // rim: rainbow normally, flashing coral when shrinking
  const pulse = danger ? 0.5 + 0.5 * Math.sin(time * 9) : 0;
  ctx.lineWidth = 9;
  if (danger) {
    ctx.shadowColor = '#ff5d8f'; ctx.shadowBlur = 10 + pulse * 20;
    ctx.strokeStyle = 'rgb(255,' + Math.round(70 + 70 * pulse) + ',120)';
    ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.stroke();
    ctx.shadowBlur = 0;
  } else {
    const segs = 48;
    for (let i = 0; i < segs; i++) {
      ctx.strokeStyle = COLORS[(i + Math.floor(time * 4)) % COLORS.length];
      ctx.beginPath(); ctx.arc(0, 0, R, i / segs * Math.PI * 2, (i + 1.05) / segs * Math.PI * 2); ctx.stroke();
    }
  }
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,255,255,.9)';
  ctx.beginPath(); ctx.arc(0, 0, R - 5.5, 0, Math.PI * 2); ctx.stroke();
}

function drawAim(x, y) {
  if (!mouseOn || !curr || curr.ph === 'countdown') return;
  const wx = (mouseX - view.cx) / view.scale, wy = (mouseY - view.cy) / view.scale;
  const dx = wx - x, dy = wy - y, d = Math.hypot(dx, dy);
  if (d < 26) return;
  ctx.setLineDash([4, 8]);
  ctx.lineDashOffset = -time * 30;
  ctx.strokeStyle = 'rgba(43,45,66,.25)';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(x + dx / d * 24, y + dy / d * 24); ctx.lineTo(wx, wy); ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(43,45,66,.45)';
  ctx.beginPath(); ctx.arc(wx, wy, 7, 0, Math.PI * 2); ctx.stroke();
}

function drawPowerup(u) {
  const info = PU[u[1]];
  const bob = Math.sin(time * 4 + u[0]) * 3;
  const x = u[2], y = u[3] + bob;
  ctx.fillStyle = 'rgba(90,80,160,.2)';
  ctx.beginPath(); ctx.ellipse(u[2], u[3] + 12, 11, 4, 0, 0, Math.PI * 2); ctx.fill();
  ctx.shadowColor = info.c; ctx.shadowBlur = 14;
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
  ctx.save(); ctx.translate(x, y); ctx.rotate(time * 1.5);
  ctx.beginPath();
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; ctx.lineTo(Math.cos(a) * 16, Math.sin(a) * 16); }
  ctx.closePath(); ctx.stroke(); ctx.restore();
  ctx.fillStyle = info.c;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(time * 1.5);
  ctx.beginPath();
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; ctx.lineTo(Math.cos(a) * 14, Math.sin(a) * 14); }
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 14px Fredoka, Segoe UI, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(u[1] === 'big' ? '+' : u[1] === 'speed' ? '»' : '✦', x, y + 1);
}

function drawPlayer(p, x, y, leader) {
  const [id, name, color, , , r] = p;
  const isMe = id === myId;
  // trail
  let tr = trails.get(id);
  if (!tr) { tr = []; trails.set(id, tr); }
  if (p[9] || p[11]) tr.push({ x, y, t: 0 });
  for (let i = tr.length - 1; i >= 0; i--) {
    const t = tr[i];
    ctx.globalAlpha = Math.max(0, 0.35 - t.t * 1.2);
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(t.x, t.y, r * (1 - t.t * 2), 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // shadow
  ctx.fillStyle = 'rgba(90,80,160,.22)';
  ctx.beginPath(); ctx.ellipse(x, y + r * 0.6, r * 0.95, r * 0.4, 0, 0, Math.PI * 2); ctx.fill();
  // big aura
  if (p[10]) {
    ctx.strokeStyle = 'rgba(255,146,43,' + (0.5 + 0.3 * Math.sin(time * 10)) + ')';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(x, y, r + 6, 0, Math.PI * 2); ctx.stroke();
  }
  // body
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, shade(color, 0.45)); g.addColorStop(0.7, color); g.addColorStop(1, shade(color, -0.3));
  ctx.fillStyle = g;
  if (p[9]) { ctx.shadowColor = color; ctx.shadowBlur = 20; }
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = shade(color, -0.35); ctx.lineWidth = 2.5;
  ctx.stroke();
  // shine
  ctx.fillStyle = 'rgba(255,255,255,.55)';
  ctx.beginPath(); ctx.ellipse(x - r * 0.42, y - r * 0.5, r * 0.2, r * 0.12, -0.6, 0, Math.PI * 2); ctx.fill();
  if (isMe) {
    // bouncing arrow marker above "you"
    const ay = y - r - 34 + Math.sin(time * 6) * 3;
    ctx.fillStyle = color; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(x - 7, ay - 8); ctx.lineTo(x + 7, ay - 8); ctx.lineTo(x, ay); ctx.closePath();
    ctx.fill(); ctx.stroke();
  }
  // eyes look where you move
  const f = faces.get(id) || { x: 0, y: 1 };
  const ex = f.x * r * 0.25, ey = f.y * r * 0.2;
  for (const s of [-1, 1]) {
    const cx = x + ex + s * r * 0.33, cy = y + ey - r * 0.12;
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.ellipse(cx, cy, r * 0.22, r * 0.27, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#15172b';
    ctx.beginPath(); ctx.arc(cx + f.x * r * 0.08, cy + f.y * r * 0.09, r * 0.12, 0, Math.PI * 2); ctx.fill();
  }
  // name pill + crown
  ctx.font = '600 12px Fredoka, Segoe UI, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const tw = ctx.measureText(name).width + 12, ly = y + r + 14;
  ctx.fillStyle = isMe ? color : 'rgba(255,255,255,.92)';
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x - tw / 2, ly - 9, tw, 18, 9); else ctx.rect(x - tw / 2, ly - 9, tw, 18);
  ctx.fill();
  ctx.fillStyle = isMe ? '#fff' : '#2b2d42';
  ctx.fillText(name, x, ly + 0.5);
  if (leader) {
    ctx.font = '18px Segoe UI Emoji, Apple Color Emoji, sans-serif';
    ctx.textBaseline = 'bottom';
    ctx.fillText('👑', x, y - r - (isMe ? 40 : 2));
  }
}

function frame() {
  requestAnimationFrame(frame);
  const now = performance.now();
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now; time += dt;
  goFlash = Math.max(0, goFlash - dt);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  drawBackground();
  if (!curr) return;

  const a = Math.min(1, (now - currAt) / interval);
  const R = prev ? lerp(prev.R, curr.R, a) : curr.R;
  const scale = Math.min(W, H) / (ARENA * 2 + 90);
  shake *= Math.pow(0.002, dt);
  const shx = (Math.random() - 0.5) * shake, shy = (Math.random() - 0.5) * shake;

  view.cx = W / 2; view.cy = H / 2 + (document.body.classList.contains('touch') ? 0 : -10); view.scale = scale;
  ctx.save();
  ctx.translate(view.cx + shx, view.cy + shy);
  ctx.scale(scale, scale);

  drawArena(R, curr.ph);
  for (const u of curr.u) drawPowerup(u);

  // fallers
  for (let i = fallers.length - 1; i >= 0; i--) {
    const f = fallers[i];
    f.t += dt;
    const k = f.t / 0.7;
    if (k >= 1) { fallers.splice(i, 1); continue; }
    ctx.globalAlpha = 1 - k;
    ctx.fillStyle = f.c;
    ctx.beginPath(); ctx.arc(f.x * (1 + k * 0.15), f.y * (1 + k * 0.15) + k * k * 40, f.r * (1 - k * 0.7), 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }

  // players (interpolated)
  const top = Math.max(0, ...curr.p.map(p => p[7]));
  const drawn = [];
  for (const p of curr.p) {
    if (!p[6]) continue;
    const q = prev && prev.map.get(p[0]);
    let x = p[3], y = p[4];
    if (q && q[6]) {
      x = lerp(q[3], p[3], a); y = lerp(q[4], p[4], a);
      const vx = p[3] - q[3], vy = p[4] - q[4], m = Math.hypot(vx, vy);
      const f = faces.get(p[0]) || { x: 0, y: 1 };
      if (m > 0.4) { f.x = lerp(f.x, vx / m, 0.15); f.y = lerp(f.y, vy / m, 0.15); }
      faces.set(p[0], f);
    }
    drawn.push([p, x, y]);
  }
  drawn.sort((u, v) => u[2] - v[2]);
  const mine = drawn.find(d => d[0][0] === myId);
  myScreen = mine ? { x: view.cx + mine[1] * scale, y: view.cy + mine[2] * scale } : null;
  updateMouseVector();
  if (mouseOn) sendInput();
  if (mine) drawAim(mine[1], mine[2]);
  for (const [p, x, y] of drawn) drawPlayer(p, x, y, top > 0 && p[7] === top && curr.ph !== 'lobby');
  for (const tr of trails.values()) {
    for (const t of tr) t.t += dt;
    while (tr.length && tr[0].t > 0.3) tr.shift();
  }

  // particles
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) { particles.splice(i, 1); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.grav) p.vy += 300 * dt; else { p.vx *= 0.92; p.vy *= 0.92; }
    ctx.globalAlpha = Math.min(1, p.life / p.max * 1.5);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  }
  ctx.globalAlpha = 1;
  // rings
  for (let i = rings.length - 1; i >= 0; i--) {
    const g = rings[i];
    g.life -= dt;
    if (g.life <= 0) { rings.splice(i, 1); continue; }
    const k = 1 - g.life / g.maxLife;
    ctx.globalAlpha = 1 - k;
    ctx.strokeStyle = g.c; ctx.lineWidth = g.w;
    ctx.beginPath(); ctx.arc(g.x, g.y, Math.max(0.5, lerp(g.r, g.max, k)), 0, Math.PI * 2); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // floating text
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i];
    f.t += dt;
    if (f.t > 1) { floaters.splice(i, 1); continue; }
    const sz = 18 * (f.t < 0.15 ? 0.6 + f.t / 0.15 * 0.6 : 1.2 - (f.t - 0.15) * 0.25);
    ctx.font = '700 ' + sz.toFixed(1) + 'px Fredoka, Segoe UI, sans-serif';
    ctx.globalAlpha = Math.min(1, (1 - f.t) * 2);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 5;
    ctx.strokeText(f.s, f.x, f.y - 22 - f.t * 40);
    ctx.fillStyle = f.c;
    ctx.fillText(f.s, f.x, f.y - 22 - f.t * 40);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}
requestAnimationFrame(frame);
