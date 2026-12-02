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
let myColor = localStorage.getItem('bonk-color') || COLORS[Math.floor(Math.random() * COLORS.length)];
$('name').value = localStorage.getItem('bonk-name') || '';
COLORS.forEach(c => {
  const d = document.createElement('div');
  d.className = 'sw' + (c === myColor ? ' on' : '');
  d.style.background = c;
  d.onclick = () => { myColor = c; document.querySelectorAll('.sw').forEach(s => s.classList.toggle('on', s === d)); };
  $('colors').appendChild(d);
});
function play() {
  const name = $('name').value.trim() || 'Player';
  localStorage.setItem('bonk-name', name);
  localStorage.setItem('bonk-color', myColor);
  try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = null; }
  $('join').hidden = true;
  $('hud').hidden = false;
  setMuted(muted);
  connect(name, myColor);
}
$('play').onclick = play;
$('name').addEventListener('keydown', e => { if (e.key === 'Enter') play(); });
$('name').focus();

// ---------------------------------------------------------------- network
let ws = null, myId = 0, WIN = 5, ARENA = 300, DASH_CD = 1.1, connected = false;
let prev = null, curr = null, currAt = 0, interval = 33;
const send = o => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

function connect(name, color) {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = () => { connected = true; send({ t: 'join', name, color }); };
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.t === 's') onState(m);
    else if (m.t === 'welcome') { myId = m.id; WIN = m.win; ARENA = m.arena; DASH_CD = m.dashCd; }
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
      burst(e.x, e.y, '#fff', 6 + Math.round(e.p * 14), 120 + e.p * 300, 0.4, 3);
      rings.push({ x: e.x, y: e.y, r: 4, max: 20 + e.p * 40, life: 0.25, maxLife: 0.25, c: '#fff', w: 3 });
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
    return '<div class="row' + (out ? ' out' : '') + '"><span class="dot" style="background:' + p[2] + '"></span>' +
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
    centerMsg('<div class="big" style="color:#ffd43b">' + s.tm + '</div><div class="small">Round ' + s.rd + '</div>');
    if (s.tm !== lastBeep) { lastBeep = s.tm; sfx.beep(); }
  } else if (s.ph === 'roundEnd') {
    const w = s.p.find(p => p[1] === s.w);
    centerMsg(s.w ? '<div class="mid" style="color:' + (w ? w[2] : '#fff') + '">' + esc(s.w) + ' wins the round!</div>'
      : '<div class="mid">Nobody survived!</div>');
  } else if (s.ph === 'gameOver') {
    const w = s.p.find(p => p[1] === s.w);
    centerMsg('<div class="small">🏆 CHAMPION 🏆</div><div class="big" style="color:' + (w ? w[2] : '#ffd43b') + '">' + esc(s.w) + '</div>');
  } else if (s.ph === 'playing') {
    if (goFlash > 0) centerMsg('<div class="big" style="color:#69db7c">BONK!</div>');
    else if (me && !me[13]) centerMsg('<div class="small">You joined mid-round — you\'ll play next round</div>');
    else if (me && !me[6]) centerMsg('<div class="small">You\'re out! Spectating…</div>');
    else centerMsg('');
  } else centerMsg('');

  // dash cooldown
  const cd = me ? me[12] : 0;
  const bar = $('dashbar').firstElementChild;
  bar.style.width = (100 * (1 - cd / DASH_CD)) + '%';
  bar.style.background = cd > 0 ? '#556' : '#4dabff';
}

// invite link
fetch('/info').then(r => r.json()).then(info => {
  const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(location.hostname);
  const urls = local ? info.ips.map(ip => 'http://' + ip + ':' + info.port) : [location.origin];
  $('invite').innerHTML = urls.length
    ? 'Friends on the same Wi-Fi join at: ' + urls.map(u => '<b>' + esc(u) + '</b>').join(' or ')
    : 'Open more browser tabs to play with yourself, or add bots!';
}).catch(() => {});

$('addBot').onclick = () => send({ t: 'addbot' });
$('rmBot').onclick = () => send({ t: 'rmbot' });
$('startBtn').onclick = () => send({ t: 'start' });
$('mute').onclick = () => setMuted(!muted);
document.querySelectorAll('#lobby button, #mute').forEach(b => b.addEventListener('keydown', e => { if (e.code === 'Space' || e.code === 'Enter') e.preventDefault(); }));

// ---------------------------------------------------------------- input
const keys = new Set();
let stickX = 0, stickY = 0, sentAx = 9, sentAy = 9;
function sendInput(force) {
  let ax = stickX, ay = stickY;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) ax -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) ax += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) ay -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) ay += 1;
  const m = Math.hypot(ax, ay);
  if (m > 1) { ax /= m; ay /= m; }
  ax = Math.round(ax * 100) / 100; ay = Math.round(ay * 100) / 100;
  if (force || ax !== sentAx || ay !== sentAy) { sentAx = ax; sentAy = ay; send({ t: 'in', ax, ay }); }
}
addEventListener('keydown', e => {
  if (!$('join').hidden) return;
  if (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') { e.preventDefault(); if (!e.repeat) send({ t: 'dash' }); return; }
  if (e.code === 'Enter') { send({ t: 'start' }); return; }
  if (e.code === 'KeyM') { setMuted(!muted); return; }
  if (e.code.startsWith('Arrow')) e.preventDefault();
  keys.add(e.code);
  sendInput();
});
addEventListener('keyup', e => { keys.delete(e.code); sendInput(); });
addEventListener('blur', () => { keys.clear(); sendInput(); });
setInterval(() => sendInput(true), 200);

// touch: left side = joystick, right side = dash
let stickTouch = null, sx = 0, sy = 0;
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
const stars = Array.from({ length: 120 }, () => ({ x: Math.random(), y: Math.random(), s: Math.random() * 1.6 + 0.3, p: Math.random() * 6 }));
let lastFrame = performance.now(), time = 0;

function drawBackground() {
  const g = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * 0.75);
  g.addColorStop(0, '#1a1638'); g.addColorStop(1, '#07080f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  for (const s of stars) {
    ctx.globalAlpha = 0.3 + 0.4 * Math.sin(time * 1.5 + s.p) ** 2;
    ctx.fillStyle = '#fff';
    ctx.fillRect(s.x * W, s.y * H, s.s, s.s);
  }
  ctx.globalAlpha = 1;
}

function drawArena(R, ph) {
  const danger = ph === 'playing' && R < ARENA - 1;
  // original-size ghost ring
  ctx.setLineDash([6, 10]);
  ctx.strokeStyle = 'rgba(255,255,255,.07)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, 0, ARENA, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  // underside
  ctx.fillStyle = '#0f1124';
  ctx.beginPath(); ctx.ellipse(0, 14, R, R, 0, 0, Math.PI * 2); ctx.fill();
  // top
  const g = ctx.createRadialGradient(0, -R * 0.3, R * 0.1, 0, 0, R);
  g.addColorStop(0, '#363b66'); g.addColorStop(1, '#22264a');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
  // grid
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = 'rgba(255,255,255,.04)';
  ctx.lineWidth = 1;
  for (let i = -ARENA; i <= ARENA; i += 40) {
    ctx.beginPath(); ctx.moveTo(i, -ARENA); ctx.lineTo(i, ARENA); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-ARENA, i); ctx.lineTo(ARENA, i); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,255,255,.06)';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, 0, 40, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
  // edge
  const pulse = danger ? 0.5 + 0.5 * Math.sin(time * 8) : 0;
  ctx.shadowColor = danger ? '#ff4d6d' : '#7c83ff';
  ctx.shadowBlur = 18 + pulse * 14;
  ctx.strokeStyle = danger ? 'rgb(255,' + Math.round(80 + 60 * pulse) + ',110)' : '#8b91ff';
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.stroke();
  ctx.shadowBlur = 0;
}

function drawPowerup(u) {
  const info = PU[u[1]];
  const bob = Math.sin(time * 4 + u[0]) * 3;
  const x = u[2], y = u[3] + bob;
  ctx.fillStyle = 'rgba(0,0,0,.3)';
  ctx.beginPath(); ctx.ellipse(u[2], u[3] + 12, 11, 4, 0, 0, Math.PI * 2); ctx.fill();
  ctx.shadowColor = info.c; ctx.shadowBlur = 16;
  ctx.fillStyle = info.c;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(time * 1.5);
  ctx.beginPath();
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; ctx.lineTo(Math.cos(a) * 14, Math.sin(a) * 14); }
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#1a1638';
  ctx.font = 'bold 13px Segoe UI, sans-serif';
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
  ctx.fillStyle = 'rgba(0,0,0,.35)';
  ctx.beginPath(); ctx.ellipse(x, y + r * 0.55, r * 0.95, r * 0.4, 0, 0, Math.PI * 2); ctx.fill();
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
  if (isMe) {
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x, y, r + 2, 0, Math.PI * 2); ctx.stroke();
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
  // name + crown
  ctx.font = 'bold 13px Segoe UI, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
  ctx.fillStyle = 'rgba(0,0,0,.6)';
  ctx.fillText(name, x + 1, y - r - 5);
  ctx.fillStyle = isMe ? '#fff' : shade(color, 0.5);
  ctx.fillText(name, x, y - r - 6);
  if (leader) {
    ctx.font = '16px Segoe UI Emoji, Apple Color Emoji, sans-serif';
    ctx.fillText('👑', x, y - r - 20);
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

  ctx.save();
  ctx.translate(W / 2 + shx, H / 2 + shy + (document.body.classList.contains('touch') ? 0 : -10));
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
  ctx.font = 'bold 16px Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i];
    f.t += dt;
    if (f.t > 1) { floaters.splice(i, 1); continue; }
    ctx.globalAlpha = 1 - f.t;
    ctx.fillStyle = f.c;
    ctx.fillText(f.s, f.x, f.y - 20 - f.t * 40);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}
requestAnimationFrame(frame);
