'use strict';
// RAJA MANTRI CHOR SIPAHI — browser client
const COLORS = ['#ff5d8f', '#4dabff', '#ffc93c', '#3ddc84', '#cc5de8', '#ff922b', '#3bc9db', '#f783ac'];
const ROLE = {
  raja:   { name: 'Raja',   emoji: '👑', color: '#ffb400' },
  mantri: { name: 'Mantri', emoji: '🧔', color: '#6c8cff' },
  sipahi: { name: 'Sipahi', emoji: '👮', color: '#2fb0a0' },
  chor:   { name: 'Chor',   emoji: '🥷', color: '#e8457a' },
};
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------------- sound ----------------
let actx = null, muted = localStorage.getItem('raja-muted') === '1';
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
  deal: () => { tone(500, 0.08, 'square', 0.05); tone(700, 0.08, 'square', 0.05, 0, 0.08); },
  flip: () => { tone(620, 0.06, 'triangle', 0.06, 900); },
  turn: () => { tone(660, 0.12, 'triangle', 0.08); tone(880, 0.14, 'triangle', 0.07, 0, 0.1); },
  good: () => [660, 880, 1175].forEach((f, i) => tone(f, 0.2, 'triangle', 0.1, 0, i * 0.1)),
  bad: () => tone(300, 0.5, 'sawtooth', 0.1, 90),
  champ: () => [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, 0.3, 'triangle', 0.1, 0, i * 0.13)),
  tick: () => tone(440, 0.08, 'square', 0.05),
};
function setMuted(m) { muted = m; localStorage.setItem('raja-muted', m ? '1' : '0'); $('mute').textContent = m ? '🔇' : '🔊'; }

// ---------------- join screen ----------------
$('logo').innerHTML = [...'Raja Mantri'].map((ch, i) => ch === ' ' ? ' ' :
  '<span style="color:' + COLORS[i % COLORS.length] + ';animation-delay:' + (i * 0.08) + 's">' + ch + '</span>').join('');
let myColor = localStorage.getItem('raja-color') || COLORS[Math.floor(Math.random() * COLORS.length)];
$('name').value = localStorage.getItem('raja-name') || '';
COLORS.forEach(c => {
  const d = document.createElement('div');
  d.className = 'sw' + (c === myColor ? ' on' : '');
  d.style.background = c;
  d.onclick = () => { myColor = c; document.querySelectorAll('.sw').forEach(s => s.classList.toggle('on', s === d)); };
  $('colors').appendChild(d);
});
function play(code) {
  const name = $('name').value.trim() || 'Player';
  localStorage.setItem('raja-name', name);
  localStorage.setItem('raja-color', myColor);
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
const urlCode = new URLSearchParams(location.search).get('code');
if (urlCode) $('code').value = urlCode.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
$('name').focus();

// ---------------- network ----------------
let ws = null, myId = 0, connected = false, roomCode = '';
const send = o => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
function connect(name, color, code) {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = () => { connected = true; send(Object.assign({ t: 'join', game: 'raja', name, color }, code ? { code } : {})); };
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.t === 's') render(m);
    else if (m.t === 'welcome') { myId = m.id; roomCode = m.code; showRoomCode(); }
    else if (m.t === 'nocode') { try { ws.close(); } catch (x) {} $('game').hidden = true; $('join').hidden = false; showErr('No room "' + m.code + '" found. Check the code.'); $('code').focus(); }
    else if (m.t === 'full') { $('banner').textContent = 'Table is full (4 players). Try again soon!'; }
  };
  ws.onclose = () => { if (connected) $('banner').textContent = 'Disconnected — refresh to rejoin'; connected = false; };
}
function showRoomCode() {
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
$('addBot').onclick = () => send({ t: 'addbot' });
$('rmBot').onclick = () => send({ t: 'rmbot' });
$('startBtn').onclick = () => send({ t: 'start' });
$('mute').onclick = () => setMuted(!muted);
addEventListener('keydown', e => { if (!$('join').hidden) return; if (e.code === 'KeyM') setMuted(!muted); if (e.code === 'Enter') send({ t: 'start' }); });

// ---------------- feed ----------------
function addFeed(text) {
  const d = document.createElement('div');
  d.textContent = text;
  $('feed').appendChild(d);
  while ($('feed').children.length > 4) $('feed').firstChild.remove();
  setTimeout(() => { d.style.opacity = '0'; setTimeout(() => d.remove(), 500); }, 4500);
}

// ---------------- render ----------------
let prevPhase = '', lastBanner = '', lastTick = 99, didConfetti = false;
function render(s) {
  for (const e of s.e) {
    if (e.k === 'feed') addFeed(e.s);
    else if (e.k === 'deal' || e.k === 'shuffle') sfx.deal();
    else if (e.k === 'pick') sfx.flip();
    else if (e.k === 'champ') { sfx.champ(); confetti(); }
  }

  // phase transitions
  if (s.ph !== prevPhase) {
    if (s.ph === 'guess' && s.youSipahi) sfx.turn();
    if (s.ph === 'result' && s.result) (s.result.correct ? sfx.good : sfx.bad)();
    if (s.ph !== 'gameOver') didConfetti = false;
    prevPhase = s.ph;
  }

  // round + timer
  $('round').textContent = s.ph === 'lobby' ? 'Lobby' : 'Round ' + s.round + ' / ' + s.maxRounds;
  const showTimer = ['pick', 'reveal', 'guess', 'result', 'gameOver'].includes(s.ph);
  $('timer').style.visibility = showTimer ? 'visible' : 'hidden';
  $('timer').textContent = showTimer ? s.tm + 's' : '';
  $('timer').classList.toggle('low', showTimer && s.tm <= 5);
  if (s.ph === 'guess' && s.youSipahi && s.tm <= 5 && s.tm !== lastTick) { lastTick = s.tm; sfx.tick(); }
  if (s.ph !== 'guess') lastTick = 99;

  // banner
  let banner = '';
  if (s.ph === 'pick') {
    const left = s.players.filter(p => !p.picked).length;
    banner = s.youPicked ? '🤫 Waiting for others to pick… (' + left + ' left)' : '🃏 Grab a card — your secret role!';
  } else if (s.ph === 'reveal') banner = '🃏 Cards dealt! Peek at your role…';
  else if (s.ph === 'guess') {
    const sip = s.players.find(p => p.role === 'sipahi');
    banner = s.youSipahi ? '🔎 You are the Sipahi — catch the Chor!'
      : (sip ? '🔎 ' + sip.name + ' is finding the Chor…' : 'Finding the Chor…');
  } else if (s.ph === 'result' && s.result) {
    banner = s.result.correct ? '🎉 The Chor was caught!' : '😈 The Chor got away!';
  } else if (s.ph === 'gameOver') {
    const w = s.players.find(p => p.id === s.winnerId);
    banner = w ? '🏆 ' + w.name + ' wins!' : 'Game over!';
  }
  if (banner !== lastBanner) {
    lastBanner = banner;
    $('banner').innerHTML = banner ? '<span class="pop" style="display:inline-block">' + banner + '</span>' : '';
  }

  // chit row (card picking)
  const chitBox = $('chits');
  if (s.ph === 'pick' && s.chits) {
    chitBox.style.display = 'flex';
    chitBox.innerHTML = s.chits.map(c => {
      if (c.mine && c.role) {
        const r = ROLE[c.role];
        return '<div class="chit mine" style="background:linear-gradient(135deg,' + r.color + ',' + r.color + 'cc)">' +
          '<div class="chit-emoji">' + r.emoji + '</div><div class="chit-lab">' + r.name + '</div></div>';
      }
      if (c.taken) {
        return '<div class="chit taken"><div class="chit-dot" style="background:' + (c.byColor || '#ccc') + '"></div></div>';
      }
      const clickable = !s.youPicked;
      return '<div class="chit back' + (clickable ? ' can' : '') + '" data-i="' + c.i + '"><div class="chit-q">?</div></div>';
    }).join('');
    if (!s.youPicked) chitBox.querySelectorAll('[data-i]').forEach(el => {
      el.onclick = () => send({ t: 'pickcard', i: Number(el.getAttribute('data-i')) });
    });
  } else {
    chitBox.style.display = 'none';
  }

  // seats
  const reveal = s.ph === 'result' || s.ph === 'gameOver';
  $('seats').innerHTML = s.players.map(p => {
    const me = p.id === myId;
    const classes = ['seat'];
    if (me) classes.push('me');
    if (reveal && p.id === s.winnerId && s.ph === 'gameOver') classes.push('win');
    const canPick = s.youSipahi && p.cand;
    if (canPick) classes.push('pick');
    if (reveal && s.result && p.role === 'chor') classes.push(s.result.correct ? '' : 'win');

    let card;
    if (p.role) {
      const r = ROLE[p.role];
      card = '<div class="rolecard" style="background:linear-gradient(135deg,' + r.color + ',' + r.color + 'cc);color:#fff">' +
        '<div class="rc-emoji">' + r.emoji + '</div><div class="rc-name">' + r.name + '</div></div>';
    } else if (s.ph === 'pick') {
      card = p.picked
        ? '<div class="rolecard picked-card"><div class="rc-emoji">✅</div><div class="rc-name">Picked</div></div>'
        : '<div class="rolecard hidden-card"><div class="rc-emoji">🤔</div><div class="rc-name">Choosing…</div></div>';
    } else {
      card = '<div class="rolecard hidden-card"><div class="rc-emoji">?</div></div>';
    }
    let gain = '';
    if (reveal && typeof p.round === 'number') gain = '<div class="gain' + (p.round === 0 ? ' zero' : '') + '">+' + p.round + '</div>';
    let pick = '';
    if (canPick) pick = '<button class="pickbtn" data-id="' + p.id + '">That\'s the Chor!</button>';
    const initial = esc(p.name.slice(0, 1).toUpperCase());

    return '<div class="' + classes.join(' ').trim() + '" data-pick="' + (canPick ? p.id : '') + '">' + gain +
      '<div class="ava" style="background:' + p.color + '">' + initial + '</div>' +
      '<div class="pname">' + esc(p.name) + (me ? ' (you)' : '') + (p.bot ? ' <span class="botlab">BOT</span>' : '') + (!p.conn ? ' <span class="botlab">OFF</span>' : '') + '</div>' +
      '<div class="pscore">' + p.score + ' pts</div>' + card + pick + '</div>';
  }).join('');
  if (s.youSipahi) {
    $('seats').querySelectorAll('[data-pick]').forEach(el => {
      const id = el.getAttribute('data-pick');
      if (id) el.onclick = () => send({ t: 'guess', id: Number(id) });
    });
  }

  // your role card
  const yc = $('youcard');
  if (s.youRole && (s.ph === 'reveal' || s.ph === 'guess')) {
    const r = ROLE[s.youRole];
    let hint = '';
    if (s.youRole === 'raja') hint = 'You rule — 1000 points, sit back!';
    else if (s.youRole === 'mantri') hint = "You're safe — 800 points this round.";
    else if (s.youRole === 'sipahi') hint = s.ph === 'guess' ? 'Tap the player you think is the Chor.' : 'Get ready to catch the Chor!';
    else hint = s.ph === 'guess' ? 'Stay cool — hope the Sipahi picks wrong! 🤫' : 'You are the Chor — stay hidden!';
    yc.style.display = 'block';
    yc.style.background = 'linear-gradient(135deg,' + r.color + ',' + r.color + 'cc)';
    yc.innerHTML = '<div class="yc-emoji">' + r.emoji + '</div><div class="yc-role">You are the ' + r.name + '</div><div class="yc-hint">' + hint + '</div>';
  } else {
    yc.style.display = 'none';
  }

  // lobby
  $('lobby').hidden = s.ph !== 'lobby';
  if (s.ph === 'lobby') {
    $('seats').style.display = 'grid';
    $('startBtn').disabled = false;
    $('lobbyText').textContent = s.players.length < 4
      ? 'Invite friends or just press Start — empty seats fill with bots (4 play).'
      : 'Table is full! Press Start when everyone is ready.';
  }

  if (s.ph === 'gameOver' && !didConfetti) didConfetti = true;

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
      const sorted = [...s.players].sort((a, b) => b.score - a.score || a.id - b.id);
      $('results').innerHTML = podiumHTML(sorted) + '<div class="psub">Back to the lobby shortly…</div>';
      $('results').hidden = false;
    }
  } else { resultsShown = false; $('results').hidden = true; }
}

// ---------------- confetti ----------------
function confetti() {
  for (let i = 0; i < 90; i++) {
    const d = document.createElement('div');
    d.className = 'confetti';
    d.style.left = Math.random() * 100 + 'vw';
    d.style.background = COLORS[i % COLORS.length];
    d.style.borderRadius = Math.random() < 0.5 ? '50%' : '2px';
    const dur = 2 + Math.random() * 2, delay = Math.random() * 0.6;
    d.animate([
      { transform: 'translateY(-10px) rotate(0deg)', opacity: 1 },
      { transform: 'translateY(100vh) rotate(' + (360 + Math.random() * 720) + 'deg)', opacity: 1 },
    ], { duration: dur * 1000, delay: delay * 1000, easing: 'ease-in' });
    document.body.appendChild(d);
    setTimeout(() => d.remove(), (dur + delay) * 1000);
  }
}

// ---------------- invite link ----------------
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
