'use strict';
// Headless client tests (jsdom). Loads each game page, feeds it simulated
// server states through to game-over, and checks the Olympic podium, room
// codes, join/answer/pick/guess flows, and that no uncaught JS errors fire.
// Run with: npm test
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const PUB = path.join(__dirname, '..', 'public');
let failures = 0;
function ok(name, cond, extra) {
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra && !cond ? '  -> ' + extra : ''));
  if (!cond) failures++;
}

function makeDom(htmlFile, jsFile) {
  let html = fs.readFileSync(path.join(PUB, htmlFile), 'utf8');
  html = html.replace(/<script src="[^"]*"><\/script>/g, '');
  const errors = [];
  const sockets = [];
  const fakeGrad = { addColorStop() {} };
  const fakeCtx = new Proxy({}, {
    get(t, prop) {
      if (prop === 'measureText') return () => ({ width: 10 });
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => fakeGrad;
      if (prop in t) return t[prop];
      return () => {};
    },
    set(t, prop, v) { t[prop] = v; return true; },
  });
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    url: 'http://localhost:3000/' + htmlFile,
  });
  const w = dom.window;
  w.addEventListener('error', e => errors.push(e.error ? (e.error.stack || e.error.message) : e.message));

  w.WebSocket = function (url) {
    this.url = url; this.readyState = 1; this.onopen = null; this.onmessage = null; this.onclose = null;
    this.sent = [];
    this.send = d => this.sent.push(d);
    this.close = () => { this.readyState = 3; };
    sockets.push(this);
  };
  w.WebSocket.prototype = {};
  function FakeAudio() {}
  FakeAudio.prototype.createOscillator = () => ({ type: '', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() { return this; }, start() {}, stop() {} });
  FakeAudio.prototype.createGain = () => ({ gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() { return this; } });
  Object.defineProperty(FakeAudio.prototype, 'currentTime', { get() { return 0; } });
  Object.defineProperty(FakeAudio.prototype, 'destination', { get() { return {}; } });
  w.AudioContext = FakeAudio;
  w.webkitAudioContext = FakeAudio;
  if (!w.Element.prototype.animate) w.Element.prototype.animate = function () { return { cancel() {}, finish() {} }; };
  if (!w.navigator.clipboard) w.navigator.clipboard = { writeText() { return Promise.resolve(); } };
  w.fetch = () => Promise.resolve({ json: () => Promise.resolve({ ips: ['192.168.1.5'], port: 3000 }) });
  w.HTMLCanvasElement.prototype.getContext = () => fakeCtx;
  if (!w.requestAnimationFrame) w.requestAnimationFrame = () => 0;

  const code = fs.readFileSync(path.join(PUB, jsFile), 'utf8');
  const s = w.document.createElement('script');
  s.textContent = code;
  w.document.body.appendChild(s);

  return { dom, w, errors, sockets };
}

function send(sock, obj) { sock.onmessage({ data: JSON.stringify(obj) }); }

// =================== QUIZ ===================
(function testQuiz() {
  console.log('\n--- QUIZ ---');
  const { w, errors, sockets } = makeDom('quiz.html', 'quiz.js');
  w.document.getElementById('name').value = 'Me';
  w.document.getElementById('play').click();
  ok('quiz: websocket opened', sockets.length === 1, 'sockets=' + sockets.length);
  const sock = sockets[0];
  sock.onopen();
  const joinMsg = JSON.parse(sock.sent[0]);
  ok('quiz: join sent with game=quiz', joinMsg.game === 'quiz' && joinMsg.name === 'Me');

  const cats = [
    { id: 'gk', name: 'GK', emoji: '🧠', group: 'timepass' },
    { id: 'sports', name: 'Sports', emoji: '⚽', group: 'timepass' },
    { id: 'polity', name: 'Polity', emoji: '🏛️', group: 'exam' },
  ];
  send(sock, { t: 'welcome', id: 1, qtime: 18, cats, code: 'ABCD' });
  ok('quiz: room code shown', /ABCD/.test(w.document.getElementById('roomCode').innerHTML));
  ok('quiz: lobby controls built', w.document.getElementById('catTimepass').children.length === 2);

  const players = [
    { id: 1, name: 'Me', color: '#ff5d8f', score: 0, bot: false, streak: 0, ans: -1, answered: false, gained: 0, correct: false },
    { id: 2, name: 'Bo', color: '#4dabff', score: 0, bot: true, streak: 0, ans: -1, answered: false, gained: 0, correct: false },
  ];
  send(sock, { t: 's', e: [], ph: 'lobby', players, sel: [], diff: 'mixed', reqTotal: 10, total: 10, qIndex: 0, catName: 'All topics', tm: 0 });
  ok('quiz: lobby visible', w.document.getElementById('lobby').hidden === false);

  const q = { cat: 'gk', diff: 'easy', q: 'Capital of India?', opts: ['Delhi', 'Mumbai', 'Chennai', 'Kolkata'] };
  send(sock, { t: 's', e: [{ k: 'q' }], ph: 'question', players, qIndex: 0, total: 10, catName: 'GK', tm: 15, question: q, youAnswer: -1 });
  ok('quiz: question box shown', w.document.getElementById('qbox').hidden === false);
  ok('quiz: 4 options rendered', w.document.getElementById('opts').children.length === 4);
  w.document.getElementById('opts').children[0].click();
  ok('quiz: answer sent', sock.sent.some(x => JSON.parse(x).t === 'answer'));

  const pr = [
    { id: 1, name: 'Me', color: '#ff5d8f', score: 900, bot: false, streak: 1, ans: 0, answered: true, gained: 900, correct: true },
    { id: 2, name: 'Bo', color: '#4dabff', score: 0, bot: true, streak: 0, ans: 1, answered: true, gained: 0, correct: false },
  ];
  send(sock, { t: 's', e: [], ph: 'reveal', players: pr, qIndex: 0, total: 10, catName: 'GK', tm: 0, question: q, youAnswer: 0, correct: 0 });
  ok('quiz: reveal marks correct', /correct/.test(w.document.getElementById('opts').innerHTML));

  const fin = [
    { id: 1, name: 'Me', color: '#ff5d8f', score: 4275, bot: false, streak: 0, ans: -1, answered: false, gained: 0, correct: false },
    { id: 2, name: 'Bo', color: '#4dabff', score: 3525, bot: true, streak: 0, ans: -1, answered: false, gained: 0, correct: false },
    { id: 3, name: 'Cy', color: '#ffc93c', score: 3100, bot: true, streak: 0, ans: -1, answered: false, gained: 0, correct: false },
    { id: 4, name: 'Dy', color: '#3ddc84', score: 500, bot: true, streak: 0, ans: -1, answered: false, gained: 0, correct: false },
  ];
  send(sock, { t: 's', e: [{ k: 'champ' }], ph: 'gameOver', players: fin, qIndex: 9, total: 10, catName: 'GK', tm: 5, winnerId: 1 });
  const results = w.document.getElementById('results');
  ok('quiz: results overlay visible', results.hidden === false);
  ok('quiz: podium has gold medal', /🥇/.test(results.innerHTML));
  const first = results.querySelector('.col.first');
  ok('quiz: winner in center podium', first && /Me/.test(first.innerHTML), first ? first.innerHTML.slice(0, 80) : 'no .first');
  ok('quiz: 2nd place is Bo (left)', results.querySelector('.col.second') && /Bo/.test(results.querySelector('.col.second').innerHTML));
  ok('quiz: 3rd place is Cy (right)', results.querySelector('.col.third') && /Cy/.test(results.querySelector('.col.third').innerHTML));
  ok('quiz: 4th listed below', /Dy/.test(results.innerHTML) && /4\./.test(results.innerHTML));

  send(sock, { t: 's', e: [], ph: 'lobby', players: fin, sel: [], diff: 'mixed', reqTotal: 10, total: 10, qIndex: 0, catName: 'All topics', tm: 0 });
  ok('quiz: results hidden back in lobby', w.document.getElementById('results').hidden === true);

  ok('quiz: no uncaught JS errors', errors.length === 0, errors.join(' | '));
})();

// =================== RAJA ===================
(function testRaja() {
  console.log('\n--- RAJA ---');
  const { w, errors, sockets } = makeDom('raja.html', 'raja.js');
  w.document.getElementById('name').value = 'Me';
  w.document.getElementById('play').click();
  const sock = sockets[0];
  ok('raja: websocket opened', !!sock);
  sock.onopen();
  const joinMsg = JSON.parse(sock.sent[0]);
  ok('raja: join sent with game=raja', joinMsg.game === 'raja');

  send(sock, { t: 'welcome', id: 1, code: 'WXYZ' });
  ok('raja: room code shown', /WXYZ/.test(w.document.getElementById('roomCode').innerHTML));

  const players = [
    { id: 1, name: 'Me', color: '#ff5d8f', score: 0, bot: false, conn: true },
    { id: 2, name: 'Raju', color: '#4dabff', score: 0, bot: true, conn: true },
    { id: 3, name: 'Bablu', color: '#ffc93c', score: 0, bot: true, conn: true },
    { id: 4, name: 'Chintu', color: '#3ddc84', score: 0, bot: true, conn: true },
  ];
  send(sock, { t: 's', e: [], ph: 'lobby', round: 0, maxRounds: 5, players, tm: 0 });
  ok('raja: lobby visible', w.document.getElementById('lobby').hidden === false);

  const chits = [{ i: 0, taken: false }, { i: 1, taken: false }, { i: 2, taken: false }, { i: 3, taken: false }];
  send(sock, { t: 's', e: [{ k: 'deal' }], ph: 'pick', round: 1, maxRounds: 5, players: players.map(p => ({ ...p, picked: false })), chits, youPicked: false, tm: 10 });
  ok('raja: chits shown', w.document.getElementById('chits').querySelectorAll('[data-i]').length === 4);
  w.document.getElementById('chits').querySelector('[data-i]').click();
  ok('raja: pickcard sent', sock.sent.some(x => JSON.parse(x).t === 'pickcard'));

  const rp = [
    { id: 1, name: 'Me', color: '#ff5d8f', score: 0, bot: false, conn: true, role: 'sipahi', cand: false },
    { id: 2, name: 'Raju', color: '#4dabff', score: 0, bot: true, conn: true, cand: true },
    { id: 3, name: 'Bablu', color: '#ffc93c', score: 0, bot: true, conn: true, cand: true },
    { id: 4, name: 'Chintu', color: '#3ddc84', score: 0, bot: true, conn: true, cand: true },
  ];
  send(sock, { t: 's', e: [], ph: 'guess', round: 1, maxRounds: 5, players: rp, youSipahi: true, youRole: 'sipahi', tm: 12 });
  ok('raja: sipahi sees pick buttons', w.document.getElementById('seats').querySelectorAll('.pickbtn').length === 3);
  ok('raja: your role card shown', w.document.getElementById('youcard').style.display === 'block');
  w.document.getElementById('seats').querySelector('.pickbtn').click();
  ok('raja: guess sent', sock.sent.some(x => JSON.parse(x).t === 'guess'));

  const fin = [
    { id: 1, name: 'Me', color: '#ff5d8f', score: 4900, bot: false, conn: true },
    { id: 2, name: 'Raju', color: '#4dabff', score: 4800, bot: true, conn: true },
    { id: 3, name: 'Bablu', color: '#ffc93c', score: 3800, bot: true, conn: true },
    { id: 4, name: 'Chintu', color: '#3ddc84', score: 3000, bot: true, conn: true },
  ];
  send(sock, { t: 's', e: [{ k: 'champ' }], ph: 'gameOver', round: 5, maxRounds: 5, players: fin, winnerId: 1, tm: 8 });
  const results = w.document.getElementById('results');
  ok('raja: results overlay visible', results.hidden === false);
  ok('raja: podium gold medal', /🥇/.test(results.innerHTML));
  const first = results.querySelector('.col.first');
  ok('raja: winner Me in center', first && /Me/.test(first.innerHTML));
  ok('raja: 2nd Raju left', results.querySelector('.col.second') && /Raju/.test(results.querySelector('.col.second').innerHTML));
  ok('raja: 3rd Bablu right', results.querySelector('.col.third') && /Bablu/.test(results.querySelector('.col.third').innerHTML));
  ok('raja: 4th Chintu listed', /Chintu/.test(results.innerHTML));

  send(sock, { t: 's', e: [], ph: 'lobby', round: 0, maxRounds: 5, players: fin, tm: 0 });
  ok('raja: results hidden in lobby', w.document.getElementById('results').hidden === true);

  ok('raja: no uncaught JS errors', errors.length === 0, errors.join(' | '));
})();

// =================== BONK ===================
(function testBonk() {
  console.log('\n--- BONK ---');
  const { w, errors, sockets } = makeDom('bonk.html', 'client.js');
  w.document.getElementById('name').value = 'Me';
  w.document.getElementById('play').click();
  const sock = sockets[0];
  ok('bonk: websocket opened', !!sock);
  sock.onopen();
  const joinMsg = JSON.parse(sock.sent[0]);
  ok('bonk: join sent with game=bonk', joinMsg.game === 'bonk');

  send(sock, { t: 'welcome', id: 1, win: 5, arena: 300, dashCd: 1.1, code: 'MNPQ' });
  ok('bonk: room code shown', /MNPQ/.test(w.document.getElementById('roomCode').innerHTML));

  // [id,name,color,x,y,r,alive,score,bot,dashing,big,?,dashCd,joined]
  const P = (id, name, color, score, bot) => [id, name, color, 0, 0, 20, true, score, bot, 0, 0, 0, 0, true];
  const lobby = [P(1, 'Me', '#ff4d6d', 0, false), P(2, 'Bo', '#4dabff', 0, true)];
  send(sock, { t: 's', e: [], ph: 'lobby', rd: 0, R: 300, u: [], tm: 0, w: '', p: lobby });
  ok('bonk: lobby visible', w.document.getElementById('lobby').hidden === false);
  ok('bonk: scoreboard built', /PLAYERS/.test(w.document.getElementById('scores').innerHTML));

  send(sock, { t: 's', e: [{ k: 'go' }], ph: 'playing', rd: 1, R: 300, u: [], tm: 0, w: '', p: lobby });
  ok('bonk: round shown', /ROUND 1/.test(w.document.getElementById('scores').innerHTML));

  const fin = [P(1, 'Me', '#ff4d6d', 5, false), P(2, 'Bo', '#4dabff', 3, true), P(3, 'Cy', '#ffd43b', 2, true)];
  send(sock, { t: 's', e: [{ k: 'champ' }], ph: 'gameOver', rd: 9, R: 300, u: [], tm: 0, w: 'Me', p: fin });
  const results = w.document.getElementById('results');
  ok('bonk: results overlay visible', results.hidden === false);
  ok('bonk: podium gold medal', /🥇/.test(results.innerHTML));
  const first = results.querySelector('.col.first');
  ok('bonk: winner Me in center', first && /Me/.test(first.innerHTML), first ? first.innerHTML.slice(0, 80) : 'no .first');
  ok('bonk: 2nd Bo left', results.querySelector('.col.second') && /Bo/.test(results.querySelector('.col.second').innerHTML));
  ok('bonk: 3rd Cy right', results.querySelector('.col.third') && /Cy/.test(results.querySelector('.col.third').innerHTML));
  ok('bonk: score pts shown', /5 pts/.test(results.innerHTML));

  send(sock, { t: 's', e: [], ph: 'lobby', rd: 0, R: 300, u: [], tm: 0, w: '', p: fin });
  ok('bonk: results hidden in lobby', w.document.getElementById('results').hidden === true);

  ok('bonk: no uncaught JS errors', errors.length === 0, errors.join(' | '));
})();

console.log('\n==== ' + (failures === 0 ? 'ALL TESTS PASSED' : failures + ' FAILURE(S)') + ' ====');
process.exit(failures === 0 ? 0 : 1);
