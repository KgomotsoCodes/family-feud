const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'data.json');
const LEGACY_QUESTIONS_FILE = path.join(__dirname, 'questions.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const HOST_PIN = process.env.HOST_PIN || '';

// ---------------------------------------------------------------------------
// Data: questions bank, game sets, live games
// ---------------------------------------------------------------------------

function uid(prefix) {
  return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function defaultQuestions() {
  return [
    {
      id: uid('q'),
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
      id: uid('q'),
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
      id: uid('q'),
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

function sanitizeQuestion(input) {
  return {
    id: input.id || null,
    question: String(input.question || '').trim().slice(0, 200),
    answers: (Array.isArray(input.answers) ? input.answers : [])
      .filter((x) => x && x.text)
      .slice(0, 8)
      .map((x) => ({
        text: String(x.text).trim().slice(0, 40),
        points: Math.max(0, parseInt(x.points, 10) || 0),
      })),
  };
}

function sanitizeSet(input, db) {
  return {
    id: input.id || null,
    name: String(input.name || '').trim().slice(0, 60),
    questionIds: (Array.isArray(input.questionIds) ? input.questionIds : [])
      .filter((qid) => db.questions.some((q) => q.id === qid)),
  };
}

function freshState(rounds) {
  return {
    rounds,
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
  };
}

function snapshotRounds(db, set) {
  return set.questionIds
    .map((qid) => db.questions.find((q) => q.id === qid))
    .filter(Boolean)
    .map((q) => ({ question: q.question, answers: q.answers.map((a) => ({ text: a.text, points: a.points })) }));
}

function createGame(db, name, setId, pin) {
  const set = db.sets.find((s) => s.id === setId);
  if (!set) return null;
  const game = {
    id: uid('g'),
    name: String(name || '').trim().slice(0, 60) || set.name,
    setId: set.id,
    createdAt: Date.now(),
    state: freshState(snapshotRounds(db, set)),
    pin: String(pin || '').trim().slice(0, 12),
  };
  db.games.push(game);
  return game;
}

// Sets built on first run by matching question text in questions.json.
// Each set's default PIN is re-seeded on every fresh deploy; the master can
// change it live from the Games tab (until the next deploy resets it).
const DEFAULT_SETS = [
  {
    name: 'CousinsXmas 2026',
    pin: '1234',
    questions: [
      'Besides themselves name something people display as profile pictures',
      'Name a place people make friends',
      'Things you buy at a spaza shop',
      "Name someone you lend money to knowing they won't pay you back",
      'Tell me something you would say to someone that starts with the word good',
      'My man bought me what?',
    ],
  },
  {
    name: 'Patzers Night',
    pin: '2345',
    questions: [
      'Name a place people make friends',
      'Things you buy at a spaza shop',
      "Name someone you lend money to knowing they won't pay you back",
      'Tell me something you would say to someone that starts with the word good',
    ],
  },
  {
    name: 'Friends 2022',
    pin: '3456',
    questions: [
      'Tell me something people do just once per week',
      'Name something that has to be Licked',
      "Name something your wife thinks she does well but she doesn't",
      'Name something you find in a room divider',
      'Name an animal you would hate to be a trainer for in the circus',
      'Name a color cars seldom come in',
      'Very few people ___ their age',
    ],
  },
  {
    name: 'mdc22',
    pin: '4567',
    questions: [
      'Good news is he is rich, the Bad new is ...',
      'Best way to win back an old gf',
      'Women choose this over a man',
      'What part of a chicken do South Africans like to eat',
      'Something women love that starts with a D',
      'What do you have on your plate at a shisanyama',
      'Name something you can Ride',
    ],
  },
];

function seedDb(questions) {
  const db = { questions, sets: [], games: [] };
  let created = 0;
  for (const def of DEFAULT_SETS) {
    const ids = def.questions
      .map((t) => {
        const q = questions.find((x) => x.question === t);
        return q && q.id;
      })
      .filter(Boolean);
    if (!ids.length) continue;
    const set = { id: uid('s'), name: def.name, questionIds: ids };
    db.sets.push(set);
    createGame(db, def.name, set.id, def.pin);
    created++;
  }
  if (!created) {
    const set = { id: uid('s'), name: 'CousinsXmas 2026', questionIds: questions.map((q) => q.id) };
    db.sets.push(set);
    createGame(db, 'CousinsXmas 2026', set.id);
  }
  return db;
}

function loadDb() {
  try {
    const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    if (data && Array.isArray(data.questions) && Array.isArray(data.sets) && Array.isArray(data.games)) return data;
  } catch (e) {}
  // First run: try to import the legacy questions.json, otherwise seed defaults
  let questions = defaultQuestions();
  try {
    const legacy = JSON.parse(fs.readFileSync(LEGACY_QUESTIONS_FILE, 'utf8'));
    if (Array.isArray(legacy) && legacy.length) {
      questions = legacy.map((r) => sanitizeQuestion(r));
      questions.forEach((q) => (q.id = uid('q')));
    }
  } catch (e) {}
  const db = seedDb(questions);
  saveDb(db);
  return db;
}

function saveDb(db) {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
  } catch (e) {}
}

let db = loadDb();

// ---------------------------------------------------------------------------
// Per-game SSE
// ---------------------------------------------------------------------------

const sseByGame = new Map(); // gameId -> [res]

function publicState(game) {
  return Object.assign({ gameId: game.id, gameName: game.name }, game.state);
}

function broadcastGame(gameId) {
  const game = db.games.find((g) => g.id === gameId);
  if (!game) return;
  const payload = `data: ${JSON.stringify(publicState(game))}\n\n`;
  const list = sseByGame.get(gameId) || [];
  sseByGame.set(
    gameId,
    list.filter((res) => {
      try {
        res.write(payload);
        return true;
      } catch (e) {
        return false;
      }
    })
  );
}

function dropGameClients(gameId) {
  const list = sseByGame.get(gameId) || [];
  list.forEach((res) => {
    try {
      res.end();
    } catch (e) {}
  });
  sseByGame.delete(gameId);
}

// ---------------------------------------------------------------------------
// Game actions (same rules as before, now scoped to one game)
// ---------------------------------------------------------------------------

function currentRound(st) {
  return st.rounds[st.roundIndex];
}

function awardTeam(st, teamIndex, points) {
  const team = st.teams[teamIndex];
  if (team) team.score = Math.max(0, team.score + points);
}

function allocatePot(st, teamIndex) {
  const pts = st.pot;
  if ((teamIndex === 0 || teamIndex === 1) && pts > 0) {
    st.teams[teamIndex].score += pts;
    st.award = st.teams[teamIndex].name + ' banks ' + pts + ' points!';
  }
  st.pot = 0;
}

function decideFaceoff(st) {
  const p = st.faceoff.picks;
  if (p[0] === null || p[1] === null) return;
  const round = currentRound(st);
  const pts = p.map((i) => (i === null || i === -1 || !round.answers[i] ? 0 : round.answers[i].points));
  st.faceoff.winner = pts[0] > pts[1] ? 0 : pts[1] > pts[0] ? 1 : null;
}

function handleAction(st, a) {
  if (!a || !a.type) return;
  switch (a.type) {
    case 'set_round': {
      const r = st.rounds[a.index];
      if (r) {
        st.roundIndex = a.index;
        st.revealed = r.answers.map(() => false);
        st.scored = r.answers.map(() => false);
        st.phase = 'faceoff';
        st.pot = 0;
        st.faceoff = { picks: [null, null], winner: null, instant: false };
        st.activeTeam = null;
        st.award = '';
        st.strikes = 0;
      }
      break;
    }
    case 'reveal': {
      if (st.revealed[a.index] === false) {
        st.revealed[a.index] = true;
        const ans = currentRound(st).answers[a.index];
        if (ans && !st.scored[a.index]) {
          if (st.phase === 'play') {
            st.pot += ans.points;
            st.scored[a.index] = true;
            if (st.revealed.every(Boolean)) {
              allocatePot(st, st.activeTeam);
              st.phase = 'done';
            }
          } else if (st.phase === 'steal') {
            st.pot += ans.points;
            st.scored[a.index] = true;
            allocatePot(st, st.activeTeam);
            st.phase = 'done';
          }
        }
      }
      break;
    }
    case 'hide':
      if (typeof st.revealed[a.index] === 'boolean') st.revealed[a.index] = false;
      break;
    case 'faceoff_reveal': {
      if (st.phase !== 'faceoff') break;
      if (st.faceoff.winner !== null) break;
      if (st.faceoff.picks[0] !== null && st.faceoff.picks[1] !== null) break;
      if (st.revealed[a.index] === false) {
        st.revealed[a.index] = true;
        if (a.team === 0 || a.team === 1) {
          st.faceoff.picks[a.team] = a.index;
          const ans = currentRound(st).answers[a.index];
          const maxPts = Math.max(0, ...currentRound(st).answers.map((x) => x.points));
          if (ans && maxPts > 0 && ans.points >= maxPts) {
            st.faceoff.winner = a.team;
            st.faceoff.instant = true;
          } else {
            decideFaceoff(st);
          }
        }
      }
      break;
    }
    case 'faceoff_miss': {
      if (st.phase !== 'faceoff') break;
      if (st.faceoff.winner !== null) break;
      if (st.faceoff.picks[0] !== null && st.faceoff.picks[1] !== null) break;
      if (a.team === 0 || a.team === 1) {
        st.faceoff.picks[a.team] = -1;
        decideFaceoff(st);
      }
      break;
    }
    case 'faceoff_reset': {
      if (st.phase === 'faceoff') {
        st.revealed = st.revealed.map(() => false);
        st.scored = st.scored.map(() => false);
        st.faceoff = { picks: [null, null], winner: null, instant: false };
      }
      break;
    }
    case 'start_play': {
      if (a.team === 0 || a.team === 1) {
        currentRound(st).answers.forEach((ans, i) => {
          if (st.revealed[i] && !st.scored[i]) {
            st.pot += ans.points;
            st.scored[i] = true;
          }
        });
        st.activeTeam = a.team;
        st.phase = 'play';
        st.strikes = 0;
      }
      break;
    }
    case 'set_active_team': {
      if (a.team === 0 || a.team === 1) st.activeTeam = a.team;
      else st.activeTeam = null;
      break;
    }
    case 'strike': {
      st.strikes = Math.min(3, st.strikes + 1);
      if (st.phase === 'play' && st.strikes >= 3) {
        st.phase = 'steal';
        st.activeTeam = st.activeTeam === null ? null : 1 - st.activeTeam;
        st.strikes = 0;
      } else if (st.phase === 'steal') {
        if (st.activeTeam !== null) allocatePot(st, 1 - st.activeTeam);
        st.phase = 'done';
      }
      break;
    }
    case 'steal_fail': {
      if (st.phase === 'steal') {
        if (st.activeTeam !== null) allocatePot(st, 1 - st.activeTeam);
        st.phase = 'done';
      }
      break;
    }
    case 'clear_strikes':
      st.strikes = 0;
      break;
    case 'award':
      awardTeam(st, a.team, a.points || 0);
      break;
    case 'award_revealed': {
      const pts = currentRound(st).answers.reduce(
        (sum, ans, i) => sum + (st.revealed[i] ? ans.points : 0),
        0
      );
      awardTeam(st, a.team, pts);
      break;
    }
    case 'reset_scores':
      st.teams.forEach((t) => (t.score = 0));
      st.pot = 0;
      st.award = '';
      break;
    case 'set_team_name': {
      const team = st.teams[a.team];
      if (team && typeof a.name === 'string' && a.name.trim()) team.name = a.name.trim().slice(0, 20);
      break;
    }
  }
}

// ---------------------------------------------------------------------------
// HTTP plumbing
// ---------------------------------------------------------------------------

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

function gamePinOk(req, game) {
  if (!game || !game.pin) return false;
  const cookies = parseCookies(req);
  const v = cookies['game_' + game.id];
  return typeof v === 'string' && v.length > 0 && safeEqual(v, game.pin);
}

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ab.length !== bb.length) return false;
  return require('crypto').timingSafeEqual(ab, bb);
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function readJson(req, limit, cb) {
  let body = '';
  req.on('data', (chunk) => {
    body += chunk;
    if (body.length > limit) req.destroy();
  });
  req.on('end', () => {
    try {
      cb(JSON.parse(body || '{}'));
    } catch (e) {
      cb(null);
    }
  });
}

function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}

function gateHtml(game) {
  const title = game ? 'Game Login' : 'Host Login';
  const blurb = game
    ? 'Enter the PIN for &ldquo;' + escapeHtml(game.name) + '&rdquo; to control this game'
    : 'Enter the host PIN to control the games';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title}</title>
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
    <h1>${title}</h1>
    <p>${blurb}</p>
    <input type="hidden" id="gameid" value="${game ? escapeHtml(game.id) : ''}">
    <input id="pin" type="password" inputmode="numeric" autocomplete="current-password" autofocus>
    <button onclick="login()">Enter</button>
    <div id="err"></div>
  </div>
<script>
  document.getElementById('pin').addEventListener('keydown', (e) => { if (e.key === 'Enter') login(); });
  function login() {
    const body = { pin: document.getElementById('pin').value };
    const g = document.getElementById('gameid').value;
    if (g) body.game = g;
    fetch('/api/pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then((r) => {
      if (r.ok) location.reload();
      else document.getElementById('err').textContent = 'Wrong PIN — try again.';
    });
  }
</script>
</body>
</html>`;
}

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

function gameSummaries() {
  return db.games.map((g) => {
    const set = db.sets.find((s) => s.id === g.setId);
    return { id: g.id, name: g.name, setName: set ? set.name : '' };
  });
}

function findGame(id) {
  return db.games.find((g) => g.id === id) || null;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  // --- live state streams, one channel per game ---
  if (url.pathname === '/events') {
    const game = findGame(url.searchParams.get('game'));
    if (!game) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write(`data: ${JSON.stringify(publicState(game))}\n\n`);
    if (!sseByGame.has(game.id)) sseByGame.set(game.id, []);
    sseByGame.get(game.id).push(res);
    req.on('close', () => {
      const list = sseByGame.get(game.id) || [];
      sseByGame.set(game.id, list.filter((c) => c !== res));
    });
    return;
  }

  // --- public endpoints ---
  if (url.pathname === '/api/games') {
    sendJson(res, 200, gameSummaries());
    return;
  }
  if (url.pathname === '/api/state') {
    const game = findGame(url.searchParams.get('game')) || db.games[0];
    if (!game) {
      sendJson(res, 404, { error: 'no games' });
      return;
    }
    sendJson(res, 200, publicState(game));
    return;
  }

  // --- controller role check (used by control.html ?game= mode) ---
  if (url.pathname === '/api/control-role') {
    const game = findGame(url.searchParams.get('game'));
    const role = pinOk(req) ? 'master' : game && gamePinOk(req, game) ? 'game' : 'none';
    sendJson(res, 200, { role });
    return;
  }

  // --- login: master PIN, or a per-game PIN ---
  if (url.pathname === '/api/pin' && req.method === 'POST') {
    readJson(req, 1e4, (data) => {
      if (data === null) return sendJson(res, 403, { ok: false });
      if (data.game) {
        const game = findGame(data.game);
        if (game && game.pin && safeEqual(data.pin, game.pin)) {
          res.writeHead(200, {
            'Content-Type': 'application/json',
            'Set-Cookie': `game_${game.id}=${encodeURIComponent(game.pin)}; HttpOnly; Path=/; Max-Age=604800; SameSite=Lax`,
          });
          res.end('{"ok":true,"role":"game"}');
        } else {
          sendJson(res, 403, { ok: false });
        }
        return;
      }
      const ok = HOST_PIN && safeEqual(data.pin, HOST_PIN);
      if (ok) {
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Set-Cookie': `pin=${encodeURIComponent(HOST_PIN)}; HttpOnly; Path=/; Max-Age=604800; SameSite=Lax`,
        });
        res.end('{"ok":true,"role":"master"}');
      } else {
        sendJson(res, 403, { ok: false });
      }
    });
    return;
  }

  // --- controller page gate ---
  if (url.pathname === '/control') {
    const gq = url.searchParams.get('game');
    if (gq) {
      const game = findGame(gq);
      if (!game) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Unknown game');
        return;
      }
      if (!pinOk(req) && !gamePinOk(req, game)) {
        res.writeHead(200, { 'Content-Type': MIME['.html'] });
        res.end(gateHtml(game));
        return;
      }
      serveStatic(res, url.pathname);
      return;
    }
    if (!pinOk(req)) {
      res.writeHead(200, { 'Content-Type': MIME['.html'] });
      res.end(gateHtml(null));
      return;
    }
    serveStatic(res, url.pathname);
    return;
  }

  // --- library/sets/games management: master only (content endpoint handles scoped PINs itself) ---
  if (url.pathname.startsWith('/api/manage') && !pinOk(req) && url.pathname !== '/api/manage/content') {
    res.writeHead(401, { 'Content-Type': 'text/plain' });
    res.end('Unauthorized');
    return;
  }

  if (url.pathname === '/api/action' && req.method === 'POST') {
    readJson(req, 1e6, (body) => {
      if (!body || !body.game) {
        sendJson(res, 400, { error: 'missing game' });
        return;
      }
      const game = findGame(body.game);
      if (!game) {
        sendJson(res, 404, { error: 'unknown game' });
        return;
      }
      if (!pinOk(req) && !gamePinOk(req, game)) {
        sendJson(res, 401, { error: 'Unauthorized' });
        return;
      }
      try {
        if (body.action && body.action.type === 'restart_from_set') {
          game.state = freshState(snapshotRounds(db, db.sets.find((s) => s.id === game.setId) || { questionIds: [] }));
        } else {
          handleAction(game.state, body.action);
        }
        broadcastGame(game.id);
        saveDb(db);
        sendJson(res, 200, { ok: true });
      } catch (e) {
        sendJson(res, 400, { error: 'bad request' });
      }
    });
    return;
  }

  if (url.pathname === '/api/manage/content' && req.method === 'GET') {
    if (!pinOk(req)) {
      // A per-game PIN holder gets a reduced view: just their own game.
      const scoped = findGame(url.searchParams.get('game'));
      if (!(scoped && gamePinOk(req, scoped))) {
        res.writeHead(401, { 'Content-Type': 'text/plain' });
        res.end('Unauthorized');
        return;
      }
      const mine = gameSummaries().find((x) => x.id === scoped.id);
      sendJson(res, 200, {
        questions: [],
        sets: [],
        games: mine
          ? [Object.assign(mine, { phase: scoped.state.phase, roundIndex: scoped.state.roundIndex, rounds: scoped.state.rounds.length, hasPin: !!scoped.pin })]
          : [],
      });
      return;
    }
    sendJson(res, 200, {
      questions: db.questions,
      sets: db.sets,
      games: gameSummaries().map((g) => {
        const game = findGame(g.id);
        return Object.assign(g, {
          phase: game.state.phase,
          roundIndex: game.state.roundIndex,
          rounds: game.state.rounds.length,
          hasPin: !!game.pin,
        });
      }),
    });
    return;
  }

  if (url.pathname === '/api/manage/questions' && req.method === 'POST') {
    readJson(req, 1e6, (body) => {
      if (!body) return sendJson(res, 400, { error: 'bad json' });
      const q = sanitizeQuestion(body);
      if (!q.question || !q.answers.length) return sendJson(res, 400, { error: 'Need a question and at least one answer.' });
      if (body.id) {
        const i = db.questions.findIndex((x) => x.id === body.id);
        if (i >= 0) {
          q.id = body.id;
          db.questions[i] = q;
        } else {
          q.id = uid('q');
          db.questions.push(q);
        }
      } else {
        q.id = uid('q');
        db.questions.push(q);
      }
      saveDb(db);
      sendJson(res, 200, { ok: true, id: q.id });
    });
    return;
  }

  if (url.pathname === '/api/manage/questions/delete' && req.method === 'POST') {
    readJson(req, 1e4, (body) => {
      if (!body || !body.id) return sendJson(res, 400, { error: 'missing id' });
      db.questions = db.questions.filter((q) => q.id !== body.id);
      db.sets.forEach((s) => (s.questionIds = s.questionIds.filter((qid) => qid !== body.id)));
      saveDb(db);
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  if (url.pathname === '/api/manage/sets' && req.method === 'POST') {
    readJson(req, 1e6, (body) => {
      if (!body) return sendJson(res, 400, { error: 'bad json' });
      const s = sanitizeSet(body, db);
      if (!s.name) return sendJson(res, 400, { error: 'Set needs a name.' });
      if (!s.questionIds.length) return sendJson(res, 400, { error: 'Set needs at least one question.' });
      if (body.id) {
        const i = db.sets.findIndex((x) => x.id === body.id);
        if (i >= 0) {
          s.id = body.id;
          db.sets[i] = s;
        } else {
          s.id = uid('s');
          db.sets.push(s);
        }
      } else {
        s.id = uid('s');
        db.sets.push(s);
      }
      saveDb(db);
      sendJson(res, 200, { ok: true, id: s.id });
    });
    return;
  }

  if (url.pathname === '/api/manage/sets/delete' && req.method === 'POST') {
    readJson(req, 1e4, (body) => {
      if (!body || !body.id) return sendJson(res, 400, { error: 'missing id' });
      db.sets = db.sets.filter((s) => s.id !== body.id);
      saveDb(db);
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  if (url.pathname === '/api/manage/games' && req.method === 'POST') {
    readJson(req, 1e4, (body) => {
      if (!body) return sendJson(res, 400, { error: 'bad json' });
      const game = createGame(db, body.name, body.setId, body.pin);
      if (!game) return sendJson(res, 400, { error: 'Unknown set.' });
      saveDb(db);
      sendJson(res, 200, { ok: true, id: game.id });
    });
    return;
  }

  if (url.pathname === '/api/manage/games/pin' && req.method === 'POST') {
    readJson(req, 1e4, (body) => {
      if (!body || !body.id) return sendJson(res, 400, { error: 'missing id' });
      const game = findGame(body.id);
      if (!game) return sendJson(res, 404, { error: 'Unknown game.' });
      game.pin = String(body.pin || '').trim().slice(0, 12);
      saveDb(db);
      sendJson(res, 200, { ok: true, hasPin: !!game.pin });
    });
    return;
  }

  if (url.pathname === '/api/manage/games/delete' && req.method === 'POST') {
    readJson(req, 1e4, (body) => {
      if (!body || !body.id) return sendJson(res, 400, { error: 'missing id' });
      db.games = db.games.filter((g) => g.id !== body.id);
      dropGameClients(body.id);
      saveDb(db);
      sendJson(res, 200, { ok: true });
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
  console.log(`  Games: ${db.games.length} | Sets: ${db.sets.length} | Questions: ${db.questions.length}`);
  console.log('');
});
