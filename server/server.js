import http from 'node:http';
import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { WebSocketServer } from 'ws';
import { q, init } from './db.js';
import { startSim, score, lastSeq, nextOver } from './sim.js';

const { DATABASE_URL, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD, PORT = 3000 } = process.env;
if (!DATABASE_URL) throw new Error('Set DATABASE_URL in .env');
if (!JWT_SECRET) throw new Error('Set JWT_SECRET in .env');
await init();
if (ADMIN_EMAIL && ADMIN_PASSWORD) {
  await q(`INSERT INTO users (email,name,password,role) VALUES ($1,'Admin',$2,'admin')
    ON CONFLICT (email) DO NOTHING`, [ADMIN_EMAIL.trim().toLowerCase(), await bcrypt.hash(ADMIN_PASSWORD, 10)]);
}

// ---- realtime ----
const clients = new Set();
const publish = (msg) => {
  for (const c of clients) {
    if (c.buffer) c.buffer.push(msg);
    else if (c.ws.readyState === 1) c.ws.send(JSON.stringify(msg));
  }
};
const parseSince = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(2147483647, Math.trunc(n))) : 0;
};
const ballsSince = async (since) =>
  (await q(`SELECT data FROM balls WHERE match_id='demo' AND seq > $1 ORDER BY seq`, [since])).map((r) => r.data);

const step = await startSim(publish);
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
    score: score(), lastSeq: lastSeq(), nextOver: nextOver() },
] }));

app.get('/api/matches/:id/balls', async (req, res) =>
  res.json({ balls: await ballsSince(parseSince(req.query.since)) }));

app.post('/api/matches/:id/predictions', auth(), async (req, res) => {
  const { innings, over, bucket } = req.body || {};
  if (!['0-5', '6-10', '11+'].includes(bucket)) return res.status(400).json({ error: 'Invalid bucket' });
  const open = nextOver();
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

app.post('/api/matches/:id/simulate', auth('admin'), async (req, res) => {
  await step();
  res.json({ lastSeq: lastSeq() });
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.status ? 'Bad request' : 'Server error' });
});

// ---- websocket: replay missed balls first, then go live ----
const server = http.createServer(app);
new WebSocketServer({ server, path: '/ws' }).on('connection', async (ws, req) => {
  const params = new URL(req.url, 'http://x').searchParams;
  if (params.get('matchId') !== 'demo') return ws.close(1008, 'Unknown match');
  let last = params.has('since') ? parseSince(params.get('since')) : lastSeq();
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
      if (msg.seq > last) ws.send(JSON.stringify(msg));
    }
    client.buffer = null;
  } catch (e) {
    console.error(e);
    ws.close(1011);
  }
});
server.listen(PORT, () => console.log(`Krikbuzz running on http://localhost:${PORT}`));
