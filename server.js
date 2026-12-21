const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PORT = process.env.PORT || 3000;
const QUESTIONS_FILE = path.join(__dirname, 'questions.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const HOST_PIN = process.env.HOST_PIN || '';

let rounds = loadRounds();

function loadRounds() {
  try {
    const data = JSON.parse(fs.readFileSync(QUESTIONS_FILE, 'utf8'));
    if (Array.isArray(data) && data.length) return data;
  } catch (e) {}
  return defaultRounds();
}

function defaultRounds() {
  return [
    {
      question: 'Name something you might find in a refrigerator',
      answers: [
        { text: 'Milk', points: 32 },
        { text: 'Eggs', points: 24 },
        { text: 'Cheese', points: 18 },
        { text: 'Leftovers', points: 12 },
        { text: 'Vegetables', points: 8 },
        { text: 'Soda', points: 6 },
      ],
    },
    {
      question: 'Name a reason someone might be late for work',
      answers: [
        { text: 'Traffic', points: 41 },
        { text: 'Overslept', points: 30 },
        { text: 'Car trouble', points: 15 },
        { text: 'Kids', points: 8 },
        { text: 'Weather', points: 6 },
      ],
    },
    {
      question: 'Name something people do before going to bed',
      answers: [
        { text: 'Brush teeth', points: 45 },
        { text: 'Watch TV', points: 27 },
        { text: 'Read a book', points: 14 },
        { text: 'Shower', points: 9 },
        { text: 'Set alarm', points: 5 },
      ],
    },
  ];
}

const state = {
  roundIndex: 0,
  revealed: (rounds[0] ? rounds[0].answers : []).map(() => false),
  scored: (rounds[0] ? rounds[0].answers : []).map(() => false),
  phase: 'faceoff',
  pot: 0,
  faceoff: { picks: [null, null], winner: null, instant: false },
  activeTeam: null,
  award: '',
  strikes: 0,
  teams: [
    { name: 'Team 1', score: 0 },
    { name: 'Team 2', score: 0 },
  ],
  rounds,
};

let sseClients = [];

function broadcast() {
  const payload = `data: ${JSON.stringify(state)}\n\n`;
  sseClients = sseClients.filter((res) => {
    try {
      res.write(payload);
      return true;
    } catch (e) {
      return false;
    }
  });
}

function currentRound() {
  return state.rounds[state.roundIndex];
}

function handleAction(a) {
  if (!a || !a.type) return;
  switch (a.type) {
    case 'set_round': {
      const r = state.rounds[a.index];
      if (r) {
        state.roundIndex = a.index;
        state.revealed = r.answers.map(() => false);
        state.scored = r.answers.map(() => false);
        state.phase = 'faceoff';
        state.pot = 0;
        state.faceoff = { picks: [null, null], winner: null, instant: false };
        state.activeTeam = null;
        state.award = '';
        state.strikes = 0;
      }
      break;
    }
    case 'reveal': {
      if (state.revealed[a.index] === false) {
        state.revealed[a.index] = true;
        const ans = currentRound().answers[a.index];
        if (ans && !state.scored[a.index]) {
          if (state.phase === 'play') {
            state.pot += ans.points;
            state.scored[a.index] = true;
            if (state.revealed.every(Boolean)) {
              allocatePot(state.activeTeam);
              state.phase = 'done';
            }
          } else if (state.phase === 'steal') {
            state.pot += ans.points;
            state.scored[a.index] = true;
            allocatePot(state.activeTeam);
            state.phase = 'done';
          }
        }
      }
      break;
    }
    case 'hide':
      if (typeof state.revealed[a.index] === 'boolean') state.revealed[a.index] = false;
      break;
    case 'faceoff_reveal': {
      if (state.phase !== 'faceoff') break;
      if (state.faceoff.winner !== null) break;
      if (state.faceoff.picks[0] !== null && state.faceoff.picks[1] !== null) break;
      if (state.revealed[a.index] === false) {
        state.revealed[a.index] = true;
        if (a.team === 0 || a.team === 1) {
          state.faceoff.picks[a.team] = a.index;
          const ans = currentRound().answers[a.index];
          const maxPts = Math.max(0, ...currentRound().answers.map((x) => x.points));
          if (ans && maxPts > 0 && ans.points >= maxPts) {
            state.faceoff.winner = a.team;
            state.faceoff.instant = true;
          } else {
            decideFaceoff();
          }
        }
      }
      break;
    }
    case 'faceoff_miss': {
      if (state.phase !== 'faceoff') break;
      if (state.faceoff.winner !== null) break;
      if (state.faceoff.picks[0] !== null && state.faceoff.picks[1] !== null) break;
      if (a.team === 0 || a.team === 1) {
        state.faceoff.picks[a.team] = -1;
        decideFaceoff();
      }
      break;
    }
    case 'faceoff_reset': {
      if (state.phase === 'faceoff') {
        state.revealed = state.revealed.map(() => false);
        state.scored = state.scored.map(() => false);
        state.faceoff = { picks: [null, null], winner: null, instant: false };
      }
      break;
    }
    case 'start_play': {
      if (a.team === 0 || a.team === 1) {
        currentRound().answers.forEach((ans, i) => {
          if (state.revealed[i] && !state.scored[i]) {
            state.pot += ans.points;
            state.scored[i] = true;
          }
        });
        state.activeTeam = a.team;
        state.phase = 'play';
        state.strikes = 0;
      }
      break;
    }
    case 'set_active_team': {
      if (a.team === 0 || a.team === 1) state.activeTeam = a.team;
      else state.activeTeam = null;
      break;
    }
    case 'strike': {
      state.strikes = Math.min(3, state.strikes + 1);
      if (state.phase === 'play' && state.strikes >= 3) {
        state.phase = 'steal';
        state.activeTeam = state.activeTeam === null ? null : 1 - state.activeTeam;
        state.strikes = 0;
      } else if (state.phase === 'steal') {
        if (state.activeTeam !== null) allocatePot(1 - state.activeTeam);
        state.phase = 'done';
      }
      break;
    }
    case 'steal_fail': {
      if (state.phase === 'steal') {
        if (state.activeTeam !== null) allocatePot(1 - state.activeTeam);
        state.phase = 'done';
      }
      break;
    }
    case 'clear_strikes':
      state.strikes = 0;
      break;
    case 'award':
      awardTeam(a.team, a.points || 0);
      break;
    case 'award_revealed': {
      const pts = currentRound().answers.reduce(
        (sum, ans, i) => sum + (state.revealed[i] ? ans.points : 0),
        0
      );
      awardTeam(a.team, pts);
      break;
    }
    case 'reset_scores':
      state.teams.forEach((t) => (t.score = 0));
      state.pot = 0;
      state.award = '';
      break;
    case 'set_team_name': {
      const team = state.teams[a.team];
      if (team && typeof a.name === 'string' && a.name.trim()) team.name = a.name.trim().slice(0, 20);
      break;
    }
    case 'set_rounds': {
      if (Array.isArray(a.rounds) && a.rounds.length) {
        rounds = a.rounds.map((r) => ({
          question: String(r.question || ''),
          answers: (r.answers || [])
            .filter((x) => x.text)
            .slice(0, 8)
            .map((x) => ({ text: String(x.text).slice(0, 40), points: Math.max(0, parseInt(x.points, 10) || 0) })),
        }));
        fs.writeFileSync(QUESTIONS_FILE, JSON.stringify(rounds, null, 2));
        state.rounds = rounds;
        state.roundIndex = 0;
        state.revealed = rounds[0].answers.map(() => false);
        state.scored = rounds[0].answers.map(() => false);
        state.phase = 'faceoff';
        state.pot = 0;
        state.faceoff = { picks: [null, null], winner: null, instant: false };
        state.activeTeam = null;
        state.award = '';
        state.strikes = 0;
      }
      break;
    }
  }
  broadcast();
}

function awardTeam(teamIndex, points) {
  const team = state.teams[teamIndex];
  if (team) team.score = Math.max(0, team.score + points);
}

function allocatePot(teamIndex) {
  const pts = state.pot;
  if ((teamIndex === 0 || teamIndex === 1) && pts > 0) {
    state.teams[teamIndex].score += pts;
    state.award = state.teams[teamIndex].name + ' banks ' + pts + ' points!';
  }
  state.pot = 0;
}

function decideFaceoff() {
  const p = state.faceoff.picks;
  if (p[0] === null || p[1] === null) return;
  const pts = p.map((i) => (i === null || i === -1 || !currentRound().answers[i] ? 0 : currentRound().answers[i].points));
  state.faceoff.winner = pts[0] > pts[1] ? 0 : pts[1] > pts[0] ? 1 : null;
}

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  raw.split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > -1) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

function pinOk(req) {
  if (!HOST_PIN) return true;
  const cookies = parseCookies(req);
  return cookies.pin === HOST_PIN;
}

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ab.length !== bb.length) return false;
  return require('crypto').timingSafeEqual(ab, bb);
}

const GATE_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>CousinsXmas 2026 — Host Login</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: 'Segoe UI', Arial, sans-serif;
    background: radial-gradient(ellipse at center, #1b5e20 0%, #0c3317 55%, #04140a 100%);
    color: #fff;
    display: flex;
    align-items: center;
    justify-content: center;
    height: 100vh;
  }
  .box {
    background: #122b18;
    border: 1px solid #2e6b3a;
    border-radius: 14px;
    padding: 34px;
    width: min(360px, 90vw);
    text-align: center;
  }
  h1 { font-size: 20px; color: #ffd54f; margin-bottom: 6px; text-transform: uppercase; letter-spacing: 1px; }
  p { font-size: 13px; color: #a5d6a7; margin-bottom: 18px; }
  input {
    width: 100%;
    padding: 12px;
    font-size: 18px;
    text-align: center;
    letter-spacing: 6px;
    background: #0a1c0f;
    border: 1px solid #2e6b3a;
    border-radius: 8px;
    color: #fff;
    margin-bottom: 12px;
  }
  button {
    width: 100%;
    padding: 12px;
    font-size: 16px;
    font-weight: 800;
    border: none;
    border-radius: 8px;
    background: #f57c00;
    color: #fff;
    cursor: pointer;
  }
  #err { font-size: 13px; color: #ff8a80; min-height: 18px; margin-top: 10px; }
</style>
</head>
<body>
  <div class="box">
    <h1>Host Login</h1>
    <p>Enter the host PIN to control the game</p>
    <input id="pin" type="password" inputmode="numeric" autocomplete="current-password" autofocus>
    <button onclick="login()">Enter</button>
    <div id="err"></div>
  </div>
<script>
  document.getElementById('pin').addEventListener('keydown', (e) => { if (e.key === 'Enter') login(); });
  function login() {
    fetch('/api/pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: document.getElementById('pin').value }),
    }).then((r) => {
      if (r.ok) location.reload();
      else document.getElementById('err').textContent = 'Wrong PIN — try again.';
    });
  }
</script>
</body>
</html>`;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function serveStatic(res, pathname) {
  const file = pathname === '/' ? '/display.html' : pathname === '/control' ? '/control.html' : pathname;
  const full = path.normalize(path.join(PUBLIC_DIR, file));
  if (!full.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end();
    return;
  }
  fs.readFile(full, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname === '/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write(`data: ${JSON.stringify(state)}\n\n`);
    sseClients.push(res);
    req.on('close', () => {
      sseClients = sseClients.filter((c) => c !== res);
    });
    return;
  }
  if (url.pathname === '/api/pin' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1e4) req.destroy();
    });
    req.on('end', () => {
      let ok = false;
      try {
        const data = JSON.parse(body || '{}');
        ok = HOST_PIN && safeEqual(data.pin, HOST_PIN);
      } catch (e) {}
      if (ok) {
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Set-Cookie': `pin=${encodeURIComponent(HOST_PIN)}; HttpOnly; Path=/; Max-Age=604800; SameSite=Lax`,
        });
        res.end('{"ok":true}');
      } else {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end('{"ok":false}');
      }
    });
    return;
  }
  if (url.pathname === '/control') {
    if (!pinOk(req)) {
      res.writeHead(200, { 'Content-Type': MIME['.html'] });
      res.end(GATE_HTML);
      return;
    }
    serveStatic(res, url.pathname);
    return;
  }
  if (url.pathname === '/api/state') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(state));
    return;
  }
  if (url.pathname === '/api/action' && req.method === 'POST') {
    if (!pinOk(req)) {
      res.writeHead(401, { 'Content-Type': 'text/plain' });
      res.end('Unauthorized');
      return;
    }
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1e6) req.destroy();
    });
    req.on('end', () => {
      try {
        handleAction(JSON.parse(body || '{}'));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end('Bad request');
      }
    });
    return;
  }
  serveStatic(res, url.pathname);
});

function getLanIp() {
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) return net.address;
    }
  }
  return 'localhost';
}

server.listen(PORT, () => {
  const ip = getLanIp();
  console.log('');
  console.log('  COUSINSXMAS 2026 server running!');
  console.log('  ------------------------------------------------');
  console.log(`  Player display (this PC):   http://localhost:${PORT}/`);
  console.log(`  Your controller (this PC):  http://localhost:${PORT}/control`);
  console.log(`  Controller from your phone: http://${ip}:${PORT}/control`);
  console.log('  ------------------------------------------------');
  console.log('  Phone must be on the same Wi-Fi as this computer.');
  console.log(`  Host PIN protection: ${HOST_PIN ? 'ON' : 'OFF (set HOST_PIN env var to enable)'}`);
  console.log('');
});
