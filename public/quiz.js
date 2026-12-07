'use strict';
// QUIZ BATTLE — browser client
const COLORS = ['#ff5d8f', '#4dabff', '#ffc93c', '#3ddc84', '#cc5de8', '#ff922b', '#3bc9db', '#f783ac'];
const KEYS = ['A', 'B', 'C', 'D'];
const DIFF_COLOR = { easy: '#22c55e', medium: '#ffb020', hard: '#ff5a6a', mixed: '#2d8cff' };
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------------- sound ----------------
let actx = null, muted = localStorage.getItem('quiz-muted') === '1';
function tone(f, d, type = 'sine', v = 0.12, f2 = 0, delay = 0) {
  if (!actx || muted) return;
  const t = actx.currentTime + delay;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  o.connect(g).connect(actx.destination); o.start(t); o.stop(t + d + 0.02);
}
const sfx = {
  q: () => { tone(500, 0.1, 'sine', 0.06, 760); },
  pick: () => tone(660, 0.08, 'triangle', 0.07, 880),
  good: () => [660, 880, 1175].forEach((f, i) => tone(f, 0.18, 'triangle', 0.1, 0, i * 0.09)),
  bad: () => tone(300, 0.4, 'sawtooth', 0.09, 110),
  champ: () => [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, 0.3, 'triangle', 0.1, 0, i * 0.13)),
  tick: () => tone(440, 0.07, 'square', 0.05),
};
function setMuted(m) { muted = m; localStorage.setItem('quiz-muted', m ? '1' : '0'); $('mute').textContent = m ? '🔇' : '🔊'; }

// ---------------- join ----------------
$('logo').innerHTML = [...'Quiz Battle'].map((ch, i) => ch === ' ' ? ' ' :
  '<span style="color:' + COLORS[i % COLORS.length] + ';animation-delay:' + (i * 0.08) + 's">' + ch + '</span>').join('');
let myColor = localStorage.getItem('quiz-color') || COLORS[Math.floor(Math.random() * COLORS.length)];
$('name').value = localStorage.getItem('quiz-name') || '';
COLORS.forEach(c => {
  const d = document.createElement('div');
  d.className = 'sw' + (c === myColor ? ' on' : '');
  d.style.background = c;
  d.onclick = () => { myColor = c; document.querySelectorAll('.sw').forEach(s => s.classList.toggle('on', s === d)); };
  $('colors').appendChild(d);
});
function play(code) {
  const name = $('name').value.trim() || 'Player';
  localStorage.setItem('quiz-name', name);
  localStorage.setItem('quiz-color', myColor);
  try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = null; }
  $('join').hidden = true; $('game').hidden = false;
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
// pre-fill code from a shared link like ?code=ABCD
const urlCode = new URLSearchParams(location.search).get('code');
if (urlCode) { $('code').value = urlCode.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); $('play').textContent = 'CREATE NEW ROOM'; }
$('name').focus();

// ---------------- network ----------------
let ws = null, myId = 0, QTIME = 18, connected = false, cats = [], roomCode = '';
const send = o => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
function connect(name, color, code) {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = () => { connected = true; send(Object.assign({ t: 'join', game: 'quiz', name, color }, code ? { code } : {})); };
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.t === 's') render(m);
    else if (m.t === 'welcome') { myId = m.id; QTIME = m.qtime; cats = m.cats; roomCode = m.code; buildLobbyControls(); showRoomCode(); }
    else if (m.t === 'nocode') { try { ws.close(); } catch (x) {} $('game').hidden = true; $('join').hidden = false; showErr('No room "' + m.code + '" found. Check the code.'); $('code').focus(); }
    else if (m.t === 'full') $('banner').textContent = 'Room is full (8 players).';
  };
  ws.onclose = () => { if (connected) $('banner').textContent = 'Disconnected — refresh to rejoin'; connected = false; };
}
function showRoomCode() {
  const base = location.href.split('?')[0];
  $('roomCode').innerHTML = '<div class="lbl">ROOM CODE — share it with friends</div><div class="cd">' + esc(roomCode) + '</div>' +
    '<button id="copyLink">📋 Copy invite link</button>';
  $('copyLink').onclick = () => {
    const link = base + '?code=' + roomCode;
    navigator.clipboard && navigator.clipboard.writeText(link);
    $('copyLink').textContent = '✓ Link copied!';
    setTimeout(() => { if ($('copyLink')) $('copyLink').textContent = '📋 Copy invite link'; }, 2000);
  };
  buildInvite();
}
$('addBot').onclick = () => send({ t: 'addbot' });
$('rmBot').onclick = () => send({ t: 'rmbot' });
$('startBtn').onclick = () => send({ t: 'start' });
$('mute').onclick = () => setMuted(!muted);

// keyboard: 1-4 / A-D to answer, Enter to start
addEventListener('keydown', e => {
  if (!$('join').hidden) return;
  if (e.code === 'KeyM') { setMuted(!muted); return; }
  if (e.code === 'Enter') { send({ t: 'start' }); return; }
  const k = e.key.toUpperCase();
  let idx = -1;
  if (['1', '2', '3', '4'].includes(e.key)) idx = Number(e.key) - 1;
  else if (['A', 'B', 'C', 'D'].includes(k)) idx = KEYS.indexOf(k);
  if (idx >= 0) { const b = $('opts').children[idx]; if (b && !b.classList.contains('locked')) b.click(); }
});

// ---------------- lobby controls ----------------
let cfg = { sel: [], diff: 'mixed', total: 10 };
const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x));
const groupIds = g => cats.filter(c => c.group === g).map(c => c.id);
function buildLobbyControls() {
  const mk = (label, active, on) => {
    const d = document.createElement('div');
    d.className = 'pill' + (active ? ' on' : '');
    d.innerHTML = label;
    d.onclick = on;
    return d;
  };
  const tp = $('catTimepass'), ex = $('catExam'), mx = $('catMix');
  tp.innerHTML = ex.innerHTML = mx.innerHTML = '';
  cats.filter(c => c.group === 'timepass').forEach(c =>
    tp.appendChild(mk('<span class="e">' + c.emoji + '</span>' + esc(c.name), cfg.sel.includes(c.id), () => toggleCat(c.id))));
  cats.filter(c => c.group === 'exam').forEach(c =>
    ex.appendChild(mk('<span class="e">' + c.emoji + '</span>' + esc(c.name), cfg.sel.includes(c.id), () => toggleCat(c.id))));
  const allIds = cats.map(c => c.id);
  mx.appendChild(mk('🎲 Select all', sameSet(cfg.sel, allIds), () => setSel(allIds)));
  mx.appendChild(mk('🎉 All time-pass', sameSet(cfg.sel, groupIds('timepass')), () => setSel(groupIds('timepass'))));
  mx.appendChild(mk('🎓 All exam', sameSet(cfg.sel, groupIds('exam')), () => setSel(groupIds('exam'))));
  mx.appendChild(mk('✖ Clear', false, () => setSel([])));
  const dp = $('diffPills'); dp.innerHTML = '';
  [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard'], ['mixed', 'Mixed']].forEach(([id, lbl]) =>
    dp.appendChild(mk(lbl, cfg.diff === id, () => setCfg({ diff: id }))));
  const cp = $('countPills'); cp.innerHTML = '';
  [5, 10, 15].forEach(n => cp.appendChild(mk(n + ' Qs', cfg.total === n, () => setCfg({ total: n }))));
  $('selNote').textContent = cfg.sel.length === 0
    ? 'No topic picked — all topics will be used.'
    : 'Selected: ' + cfg.sel.length + (cfg.sel.length === 1 ? ' topic' : ' topics') + '.';
}
function toggleCat(id) {
  if (cfg.sel.includes(id)) cfg.sel = cfg.sel.filter(x => x !== id);
  else cfg.sel = cfg.sel.concat(id);
  pushCfg();
}
function setSel(arr) { cfg.sel = arr.slice(); pushCfg(); }
function setCfg(patch) { Object.assign(cfg, patch); pushCfg(); }
function pushCfg() { send({ t: 'config', cats: cfg.sel, diff: cfg.diff, total: cfg.total }); buildLobbyControls(); }

// ---------------- feed ----------------
function addFeed(text) {
  const d = document.createElement('div');
  d.textContent = text;
  $('feed').appendChild(d);
  while ($('feed').children.length > 4) $('feed').firstChild.remove();
  setTimeout(() => { d.style.opacity = '0'; setTimeout(() => d.remove(), 500); }, 4500);
}

// ---------------- render ----------------
let prevPhase = '', lastBanner = '', lastQKey = '', lastTick = 99;
function render(s) {
  for (const e of s.e) { if (e.k === 'feed') addFeed(e.s); else if (e.k === 'q') sfx.q(); else if (e.k === 'champ') { sfx.champ(); confetti(); } }

  if (s.ph !== prevPhase) {
    if (s.ph === 'reveal') {
      const me = s.players.find(p => p.id === myId);
      (me && me.correct ? sfx.good : sfx.bad)();
    }
    prevPhase = s.ph;
  }

  // sync lobby selection from server (so everyone sees the same config)
  if (s.ph === 'lobby' && cats.length && (!sameSet(cfg.sel, s.sel || []) || cfg.diff !== s.diff || cfg.total !== s.reqTotal)) {
    cfg = { sel: (s.sel || []).slice(), diff: s.diff, total: s.reqTotal }; buildLobbyControls();
  }

  // top bar
  if (s.ph === 'lobby') $('qnum').innerHTML = 'Lobby<small>Pick a topic &amp; difficulty</small>';
  else $('qnum').innerHTML = 'Question ' + (s.qIndex + 1) + ' / ' + s.total + '<small>' + esc(s.catName) + '</small>';
  const showTimer = s.ph === 'question';
  $('timer').style.visibility = showTimer ? 'visible' : 'hidden';
  $('timer').textContent = showTimer ? s.tm + 's' : '';
  $('timer').classList.toggle('low', showTimer && s.tm <= 5);
  if (showTimer && s.tm <= 5 && s.tm !== lastTick) { lastTick = s.tm; sfx.tick(); }
  if (!showTimer) lastTick = 99;

  // timer bar
  $('tbar').hidden = s.ph !== 'question';
  if (s.ph === 'question') $('tbar').firstElementChild.style.width = Math.max(0, Math.min(100, s.tm / QTIME * 100)) + '%';

  // question + options
  const playing = s.ph === 'question' || s.ph === 'reveal';
  $('qbox').hidden = !playing;
  if (playing && s.question) {
    $('qcat').innerHTML = esc(up(s.question.cat)) + '<span class="lvl" style="background:' + (DIFF_COLOR[s.question.diff] || '#2d8cff') + '">' + s.question.diff + '</span>';
    $('qtext').textContent = s.question.q;
    const qkey = s.qIndex + '|' + s.question.q;
    if (qkey !== lastQKey) { lastQKey = qkey; renderOptions(s); }
    updateOptions(s);
  } else {
    $('opts').innerHTML = ''; lastQKey = '';
  }

  // banner
  let banner = '';
  if (s.ph === 'reveal') {
    const me = s.players.find(p => p.id === myId);
    if (me && me.ans < 0) banner = '⏰ Time up!';
    else if (me && me.correct) banner = '✅ Correct! +' + me.gained;
    else banner = '❌ Not quite!';
  } else if (s.ph === 'gameOver') {
    const w = s.players.find(p => p.id === s.winnerId);
    banner = w ? '🏆 ' + w.name + ' wins!' : 'Quiz over!';
  }
  if (banner !== lastBanner) {
    lastBanner = banner;
    $('banner').innerHTML = banner ? '<span class="pop">' + banner + '</span>' : '';
  }

  // lobby
  $('lobby').hidden = s.ph !== 'lobby';

  // leaderboard
  renderBoard(s);

  // final podium
  renderResults(s);
}

// ---------------- Olympic podium ----------------
function podiumHTML(sorted) {
  const top = sorted.slice(0, 3);
  const slots = [{ p: top[1], rank: 2, cls: 'second' }, { p: top[0], rank: 1, cls: 'first' }, { p: top[2], rank: 3, cls: 'third' }];
  const medal = { 1: '🥇', 2: '🥈', 3: '🥉' };
  const cols = slots.map(s => {
    if (!s.p) return '<div class="col empty"></div>';
    return '<div class="col ' + s.cls + '">' +
      '<div class="medal">' + medal[s.rank] + '</div>' +
      '<div class="ava" style="background:' + s.p.color + '">' + esc((s.p.name[0] || '?').toUpperCase()) + '</div>' +
      '<div class="pn">' + esc(s.p.name) + '</div>' +
      '<div class="ps">' + s.p.score + ' pts</div>' +
      '<div class="block">' + s.rank + '</div></div>';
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
      const sorted = [...s.players].sort((a, b) => b.score - a.score || a.id - b.id);
      $('results').innerHTML = podiumHTML(sorted) + '<div class="psub">Back to the lobby shortly…</div>';
      $('results').hidden = false;
    }
  } else { resultsShown = false; $('results').hidden = true; }
}
function up(cat) { const c = cats.find(c => c.id === cat); return c ? c.emoji + ' ' + c.name : cat; }

function renderOptions(s) {
  $('opts').innerHTML = s.question.opts.map((o, i) =>
    '<button class="opt" data-i="' + i + '"><span class="key">' + KEYS[i] + '</span><span class="txt">' + esc(o) + '</span><span class="mark"></span></button>'
  ).join('');
  $('opts').querySelectorAll('.opt').forEach(b => {
    b.onclick = () => {
      if (b.classList.contains('locked') || prevPhaseAnswered()) return;
      send({ t: 'answer', i: Number(b.getAttribute('data-i')) });
      sfx.pick();
    };
  });
}
let _answered = false;
function prevPhaseAnswered() { return _answered; }
function updateOptions(s) {
  const reveal = s.ph === 'reveal';
  _answered = s.youAnswer >= 0 || reveal;
  $('opts').querySelectorAll('.opt').forEach(b => {
    const i = Number(b.getAttribute('data-i'));
    b.classList.toggle('locked', _answered);
    b.classList.remove('chosen', 'correct', 'wrong');
    b.querySelector('.mark').textContent = '';
    if (reveal) {
      if (i === s.correct) { b.classList.add('correct'); b.querySelector('.mark').textContent = '✓'; }
      if (i === s.youAnswer && s.youAnswer !== s.correct) { b.classList.add('wrong'); b.querySelector('.mark').textContent = '✕'; }
    } else if (i === s.youAnswer) {
      b.classList.add('chosen');
    }
  });
}

function renderBoard(s) {
  const reveal = s.ph === 'reveal';
  const sorted = [...s.players].sort((a, b) => b.score - a.score || a.id - b.id);
  const title = s.ph === 'lobby' ? 'PLAYERS · ' + s.players.length + '/8' : 'LEADERBOARD';
  $('board').innerHTML = '<div class="title">' + title + '</div>' + sorted.map((p, i) => {
    let right;
    if (reveal) {
      right = p.gained > 0 ? '<span class="plus">+' + p.gained + '</span>' : '<span class="x">' + (p.ans < 0 ? '—' : '❌') + '</span>';
    } else if (s.ph === 'question') {
      right = p.answered ? '<span class="x">✓</span>' : '<span class="ans-wait">…</span>';
    } else {
      right = '';
    }
    const flame = p.streak >= 2 ? '<span class="st">🔥' + p.streak + '</span>' : '';
    return '<div class="lrow' + (p.id === myId ? ' me' : '') + '">' +
      '<span class="rk">' + (s.ph === 'lobby' ? '' : (i + 1)) + '</span>' +
      '<span class="dot" style="background:' + p.color + '"></span>' +
      '<span class="nm">' + esc(p.name) + (p.id === myId ? ' (you)' : '') + (p.bot ? ' <span class="bot">BOT</span>' : '') + '</span>' +
      flame + '<span class="sc">' + p.score + '</span>' + right + '</div>';
  }).join('');
}

// ---------------- confetti ----------------
function confetti() {
  for (let i = 0; i < 90; i++) {
    const d = document.createElement('div');
    d.className = 'confetti';
    d.style.left = Math.random() * 100 + 'vw';
    d.style.background = COLORS[i % COLORS.length];
    d.style.borderRadius = Math.random() < 0.5 ? '50%' : '2px';
    const dur = 2 + Math.random() * 2, delay = Math.random() * 0.5;
    d.animate([
      { transform: 'translateY(-10px) rotate(0deg)', opacity: 1 },
      { transform: 'translateY(100vh) rotate(' + (360 + Math.random() * 720) + 'deg)', opacity: 1 },
    ], { duration: dur * 1000, delay: delay * 1000, easing: 'ease-in' });
    document.body.appendChild(d);
    setTimeout(() => d.remove(), (dur + delay) * 1000);
  }
}

// ---------------- invite ----------------
let lanInfo = null;
function buildInvite() {
  if (!lanInfo) return;
  const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(location.hostname);
  const p = location.pathname;
  const q = roomCode ? '?code=' + roomCode : '';
  const urls = local ? lanInfo.ips.map(ip => 'http://' + ip + ':' + lanInfo.port + p + q) : [location.href.split('?')[0] + q];
  $('invite').innerHTML = urls.length
    ? 'Same Wi-Fi? Friends can also open: ' + urls.map(u => '<b>' + esc(u) + '</b>').join(' or ')
    : '';
}
fetch('/info').then(r => r.json()).then(info => { lanInfo = info; buildInvite(); }).catch(() => {});
