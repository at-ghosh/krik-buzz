import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { WebSocketServer } from 'ws';
import { q, init } from './db.js';
import { startSim, score, lastSeq, currentGame, nextOver } from './sim.js';
import {
  setMatchStateProvider,
  getScore,
  getLastSeq,
  getCurrentGame,
  getNextOver,
} from './matchState.js';
import { createRealtime } from './realtime.js';
import { moderateChat, generateCommentary } from './ai.js';
import { answerMatchQuestion } from './ask.js';
import { getInningsSummary } from './summary.js';

const {
  DATABASE_URL,
  JWT_SECRET,
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  REDIS_URL,
  RUN_SIM = 'true',
  PORT = 3000,
} = process.env;
const isLeader = RUN_SIM !== 'false';
if (!DATABASE_URL) throw new Error('Set DATABASE_URL in .env');
if (!JWT_SECRET) throw new Error('Set JWT_SECRET in .env');
await init();
if (ADMIN_EMAIL && ADMIN_PASSWORD) {
  await q(`INSERT INTO users (email,name,password,role) VALUES ($1,'Admin',$2,'admin')
    ON CONFLICT (email) DO NOTHING`, [ADMIN_EMAIL.trim().toLowerCase(), await bcrypt.hash(ADMIN_PASSWORD, 10)]);
}

// ---- realtime (single-instance or Redis pub/sub for G1) ----
const clients = new Set();
const broadcastLocal = (msg) => {
  for (const c of clients) {
    if (c.buffer) c.buffer.push(msg);
    else if (c.ws.readyState === 1) c.ws.send(JSON.stringify(msg));
  }
};

let remoteState = {
  score: {
    innings: 1,
    battingTeam: 'Bengaluru Blazers',
    target: null,
    runs: 0,
    wickets: 0,
    overs: '0.0',
    runRate: 0,
  },
  lastSeq: 0,
  game: 1,
  nextOver: { game: 1, innings: 1, over: 1 },
};

const applyRemoteState = (state) => {
  if (!state || typeof state !== 'object') return;
  if (Number.isInteger(state.lastSeq) && state.lastSeq < remoteState.lastSeq) return;
  remoteState = { ...remoteState, ...state };
};

let step = null;
const realtime = await createRealtime({
  redisUrl: REDIS_URL,
  isLeader,
  onRemoteEvent: (msg) => {
    if (msg?.type === 'ball' && Number.isInteger(msg.seq) && msg.seq >= remoteState.lastSeq) {
      remoteState = {
        ...remoteState,
        lastSeq: msg.seq,
        game: msg.game ?? remoteState.game,
        score: msg.score || remoteState.score,
      };
    }
    broadcastLocal(msg);
  },
  onRemoteState: applyRemoteState,
  onSimulateCommand: async () => {
    if (!step) return getLastSeq();
    await step();
    return lastSeq();
  },
});

const publish = (msg) => {
  broadcastLocal(msg);
  realtime.publishEvent(msg);
};

const snapshotLocalState = () => ({
  score: score(),
  lastSeq: lastSeq(),
  game: currentGame(),
  nextOver: nextOver(),
});

const parseSince = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(2147483647, Math.trunc(n))) : 0;
};
const ballsSince = async (since) =>
  (await q(`SELECT data FROM balls WHERE match_id='demo' AND seq > $1 ORDER BY seq`, [since])).map((r) => r.data);

// Non-blocking: the ball is already published before AI commentary runs.
async function attachCommentary(ball) {
  // Skip live AI calls when nobody is watching so the 24/7 loop preserves quota.
  const { text, source } = await generateCommentary(ball, { useAi: clients.size > 0 });
  await q(
    `UPDATE balls
     SET data = data || jsonb_build_object('commentary', $3::text, 'commentarySource', $4::text)
     WHERE match_id = $1 AND seq = $2`,
    [ball.matchId, ball.seq, text, source],
  );
  publish({
    type: 'commentary',
    ballSeq: ball.seq,
    matchId: ball.matchId,
    text,
    source,
  });

  const inningsEnded =
    ball.score.wickets === 10 ||
    (ball.extra === null && ball.score.overs === '20.0') ||
    (ball.score.target !== null && ball.score.runs >= ball.score.target);
  if (inningsEnded) {
    getInningsSummary(ball.matchId, {
      game: ball.game,
      innings: ball.innings,
      useAi: clients.size > 0,
    })
      .then((summary) => publish({ type: 'summary', matchId: ball.matchId, ...summary }))
      .catch((err) => console.error('Summary error:', err));
  }
}

const publishMatchEvent = (msg) => {
  publish(msg);
  if (msg?.type === 'ball') {
    if (isLeader) realtime.publishState(snapshotLocalState());
    attachCommentary(msg).catch((err) => console.error('Commentary error:', err));
  }
};

if (isLeader) {
  setMatchStateProvider({ score, lastSeq, currentGame, nextOver });
  step = await startSim(publishMatchEvent);
  realtime.publishState(snapshotLocalState());
} else {
  const cached = await realtime.loadState();
  if (cached) {
    applyRemoteState(cached);
  } else {
    const [latest] = await q(
      `SELECT seq, game, data FROM balls WHERE match_id='demo' ORDER BY seq DESC LIMIT 1`,
    );
    if (latest) {
      remoteState = {
        ...remoteState,
        lastSeq: latest.seq,
        game: latest.game,
        score: latest.data?.score || remoteState.score,
      };
    }
  }
  setMatchStateProvider({
    score: () => remoteState.score,
    lastSeq: () => remoteState.lastSeq,
    currentGame: () => remoteState.game,
    nextOver: () => remoteState.nextOver,
  });
}
const app = express();
app.use(cors(), express.json({ limit: '10kb' }));

// ---- auth ----
const session = (u) => ({
  token: jwt.sign({ id: u.id, role: u.role }, JWT_SECRET, { expiresIn: '7d' }),
  user: { id: u.id, email: u.email, name: u.name, role: u.role },
});
const auth = (role) => (req, res, next) => {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    req.user = jwt.verify(token, JWT_SECRET);
  } catch {
    return res.status(401).json({ error: 'Please log in' });
  }
  if (role && req.user.role !== role) return res.status(403).json({ error: 'Not allowed' });
  next();
};
app.param('id', (req, res, next, id) =>
  id === 'demo' ? next() : res.status(404).json({ error: 'Match not found' }));

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

app.post('/api/auth/signup', async (req, res) => {
  const { email, password, name } = req.body || {};
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const cleanName = typeof name === 'string' ? name.trim() : '';
  if (!cleanEmail || !cleanName || typeof password !== 'string' || !cleanEmail.includes('@') || password.length < 6)
    return res.status(400).json({ error: 'Valid name, email and password (6+ characters) required' });
  const [u] = await q(`INSERT INTO users (email,name,password) VALUES ($1,$2,$3)
    ON CONFLICT (email) DO NOTHING RETURNING *`, [cleanEmail, cleanName, await bcrypt.hash(password, 10)]);
  if (!u) return res.status(409).json({ error: 'Email already registered' });
  res.status(201).json(session(u));
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body || {};
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const [u] = await q('SELECT * FROM users WHERE email=$1', [cleanEmail]);
  if (!u || typeof password !== 'string' || !(await bcrypt.compare(password, u.password)))
    return res.status(401).json({ error: 'Wrong email or password' });
  res.json(session(u));
});

// ---- match ----
app.get('/api/matches', (req, res) => res.json({ matches: [
  { id: 'demo', name: 'Bengaluru Blazers vs Kolkata Kings', status: 'live',
    score: getScore(), lastSeq: getLastSeq(), nextOver: getNextOver() },
] }));

app.get('/api/matches/:id/balls', async (req, res) =>
  res.json({ balls: await ballsSince(parseSince(req.query.since)) }));

app.post('/api/matches/:id/predictions', auth(), async (req, res) => {
  const { innings, over, bucket } = req.body || {};
  if (!['0-5', '6-10', '11+'].includes(bucket)) return res.status(400).json({ error: 'Invalid bucket' });
  const open = getNextOver();
  if (innings !== open.innings || over !== open.over)
    return res.status(409).json({ error: 'That over is not open for predictions', open });
  const [row] = await q(`INSERT INTO predictions (user_id,match_id,game,innings,over_no,bucket)
    VALUES ($1,'demo',$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING *`,
    [req.user.id, open.game, innings, over, bucket]);
  if (!row) return res.status(409).json({ error: 'You already predicted this over' });
  res.status(201).json({ innings, over, bucket });
});

app.get('/api/matches/:id/leaderboard', async (req, res) => res.json({
  leaderboard: await q(`SELECT u.id AS "userId", u.name, SUM(p.points)::int AS points
    FROM predictions p JOIN users u ON u.id = p.user_id WHERE p.match_id='demo'
    GROUP BY u.id ORDER BY points DESC, u.name LIMIT 50`),
}));

// ---- chat rate limiter: max 5 messages per 10s per user per match ----
const CHAT_WINDOW_MS = 10_000;
const CHAT_MAX_MSGS = 5;
const CHAT_MAX_LEN = 280;
const chatHits = new Map();
function checkChatRateLimit(key) {
  const now = Date.now();
  const recent = (chatHits.get(key) || []).filter((ts) => now - ts < CHAT_WINDOW_MS);
  if (recent.length >= CHAT_MAX_MSGS) {
    chatHits.set(key, recent);
    const retryAfterSec = Math.max(1, Math.ceil((CHAT_WINDOW_MS - (now - recent[0])) / 1000));
    return { allowed: false, retryAfterSec };
  }
  recent.push(now);
  chatHits.set(key, recent);
  if (chatHits.size > 1000) {
    for (const [k, times] of chatHits) {
      if (times.every((ts) => now - ts >= CHAT_WINDOW_MS)) chatHits.delete(k);
    }
  }
  return { allowed: true };
}

app.get('/api/matches/:id/chat', async (req, res) => {
  const raw = Number(req.query.limit);
  const limit = Number.isFinite(raw) ? Math.max(1, Math.min(100, Math.trunc(raw))) : 50;
  const rows = await q(
    `SELECT id, match_id AS "matchId", user_id AS "userId", user_name AS name,
            text, created_at AS "createdAt"
     FROM chat_messages WHERE match_id='demo' ORDER BY id DESC LIMIT $1`,
    [limit],
  );
  res.json({ messages: rows.reverse().map((r) => ({ type: 'chat', ...r })) });
});

app.post('/api/matches/:id/chat', auth(), async (req, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!text || text.length > CHAT_MAX_LEN) {
    return res.status(400).json({ error: `Message must be 1 to ${CHAT_MAX_LEN} characters` });
  }

  const limit = checkChatRateLimit(`${req.params.id}:${req.user.id}`);
  if (!limit.allowed) {
    res.set('Retry-After', String(limit.retryAfterSec));
    return res.status(429).json({
      error: 'Too many messages — max 5 per 10 seconds',
      retryAfterSec: limit.retryAfterSec,
    });
  }

  const mod = await moderateChat(text);
  if (!mod.allowed) {
    return res.status(422).json({ error: mod.reason || 'Message blocked by moderation' });
  }

  const [user] = await q('SELECT name FROM users WHERE id=$1', [req.user.id]);
  if (!user) return res.status(401).json({ error: 'Please log in' });

  const [row] = await q(
    `INSERT INTO chat_messages (match_id, user_id, user_name, text)
     VALUES ('demo', $1, $2, $3)
     RETURNING id, match_id AS "matchId", user_id AS "userId", user_name AS name,
               text, created_at AS "createdAt"`,
    [req.user.id, user.name, text],
  );
  const msg = { type: 'chat', ...row };
  publish(msg);
  res.status(201).json(msg);
});

app.get('/api/matches/:id/summary', async (req, res) => {
  const rawGame = Number(req.query.game);
  const game = Number.isInteger(rawGame) && rawGame >= 1 ? rawGame : undefined;
  const rawInn = Number(req.query.innings);
  const innings = rawInn === 1 || rawInn === 2 ? rawInn : undefined;
  const summary = await getInningsSummary(req.params.id, { game, innings, useAi: true });
  res.json(summary);
});

app.post('/api/matches/:id/ask', async (req, res) => {
  const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
  if (!question || question.length > 300) {
    return res.status(400).json({ error: 'Question must be 1 to 300 characters' });
  }
  const result = await answerMatchQuestion(req.params.id, question);
  res.json(result);
});

app.post('/api/matches/:id/simulate', auth('admin'), async (req, res) => {
  if (isLeader) {
    await step();
    return res.json({ lastSeq: lastSeq() });
  }
  if (!realtime.enabled) {
    return res.status(503).json({ error: 'Simulator is disabled on this instance (set REDIS_URL)' });
  }
  const seq = await realtime.requestSimulate();
  res.json({ lastSeq: seq ?? getLastSeq() });
});

// Return JSON 404 for unknown /api routes instead of falling through to index.html.
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Serve the built React app from the same origin when client/dist exists.
const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../client/dist');
if (fs.existsSync(clientDist)) {
  app.use(
    express.static(clientDist, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('sw.js')) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    }),
  );
  // Express 5-safe SPA fallback (avoids app.get('*') PathError in path-to-regexp v8).
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path === '/ws' || req.path.startsWith('/api')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.status ? 'Bad request' : 'Server error' });
});

// ---- websocket: replay missed balls first, then go live ----
const server = http.createServer(app);
new WebSocketServer({ server, path: '/ws' }).on('connection', async (ws, req) => {
  const params = new URL(req.url, 'http://x').searchParams;
  if (params.get('matchId') !== 'demo') return ws.close(1008, 'Unknown match');
  let last = params.has('since') ? parseSince(params.get('since')) : getLastSeq();
  const client = { ws, buffer: [] };
  clients.add(client);
  ws.on('close', () => clients.delete(client));
  ws.on('error', () => clients.delete(client));
  try {
    for (const ball of await ballsSince(last)) {
      if (ws.readyState !== 1) return;
      ws.send(JSON.stringify(ball));
      last = ball.seq;
    }
    for (const msg of client.buffer) {
      if (ws.readyState !== 1) return;
      if (msg.type !== 'ball' || msg.seq > last) ws.send(JSON.stringify(msg));
    }
    client.buffer = null;
  } catch (e) {
    console.error(e);
    ws.close(1011);
  }
});
server.listen(PORT, () =>
  console.log(
    `Krikbuzz running on http://localhost:${PORT} (role=${isLeader ? 'leader' : 'follower'}, redis=${realtime.enabled ? 'on' : 'off'})`,
  ),
);
process.on('SIGTERM', async () => {
  await realtime.close();
  server.close(() => process.exit(0));
});
