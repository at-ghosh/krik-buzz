import assert from 'node:assert/strict';
import WebSocket from 'ws';

const PORT = process.env.PORT || 3000;
const BASE = process.env.BASE_URL || `http://localhost:${PORT}`;
const WS_BASE = BASE.replace(/^http/, 'ws');
const ADMIN_EMAIL = process.env.ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;

async function req(path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

function checkBall(b, label) {
  assert.equal(b.type, 'ball', `${label}: type should be "ball"`);
  assert.ok(Number.isInteger(b.seq) && b.seq > 0, `${label}: seq should be positive integer`);
  for (const field of ['matchId', 'game', 'innings', 'over', 'ball', 'batter', 'bowler', 'runs', 'batterRuns', 'wicket', 'score']) {
    assert.ok(field in b, `${label}: missing field "${field}"`);
  }
  assert.equal(b.matchId, 'demo', `${label}: matchId should be demo`);
}

function collectWsBalls(url, stopWhen, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const msgs = [];
    let settled = false;
    const done = (err, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws.close(); } catch {}
      if (err) reject(err);
      else resolve(val);
    };
    const timer = setTimeout(() => done(new Error(`WS timeout (${timeoutMs}ms) on ${url}; got ${msgs.length} msgs`)), timeoutMs);
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type !== 'ball') return;
      msgs.push(msg);
      if (stopWhen(msgs)) done(null, msgs);
    });
    ws.on('error', (err) => done(err));
  });
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`PASS  ${name}`);
}

const fanEmail = `fan-${Date.now()}@example.com`;
const fanPassword = 'password123';
let fanToken = '';
let adminToken = '';

await test('GET /api/health returns {status:"ok"}', async () => {
  const { status, data } = await req('/api/health');
  assert.equal(status, 200);
  assert.deepEqual(data, { status: 'ok' });
});

await test('GET /api/matches returns demo match', async () => {
  const { status, data } = await req('/api/matches');
  assert.equal(status, 200);
  assert.ok(Array.isArray(data.matches) && data.matches.length >= 1);
  const demo = data.matches.find((m) => m.id === 'demo');
  assert.ok(demo, 'demo match missing');
  assert.ok(demo.score && typeof demo.score.runs === 'number');
  assert.ok(typeof demo.score.wickets === 'number');
  assert.ok(typeof demo.score.overs === 'string');
  assert.ok(typeof demo.score.runRate === 'number');
  assert.ok(demo.nextOver && Number.isInteger(demo.nextOver.over));
});

await test('POST /api/auth/signup rejects invalid input with 400', async () => {
  const { status } = await req('/api/auth/signup', {
    method: 'POST',
    body: { email: 'bad', password: '123', name: '' },
  });
  assert.equal(status, 400);
});

await test('POST /api/auth/signup creates a fan user (201)', async () => {
  const { status, data } = await req('/api/auth/signup', {
    method: 'POST',
    body: { email: `  ${fanEmail.toUpperCase()}  `, password: fanPassword, name: ' Test Fan ' },
  });
  assert.equal(status, 201);
  assert.ok(data.token);
  assert.equal(data.user.email, fanEmail);
  assert.equal(data.user.name, 'Test Fan');
  assert.equal(data.user.role, 'fan');
});

await test('POST /api/auth/signup rejects duplicate email with 409', async () => {
  const { status } = await req('/api/auth/signup', {
    method: 'POST',
    body: { email: fanEmail, password: fanPassword, name: 'Duplicate' },
  });
  assert.equal(status, 409);
});

await test('POST /api/auth/login rejects wrong password with 401', async () => {
  const { status } = await req('/api/auth/login', {
    method: 'POST',
    body: { email: fanEmail, password: 'wrongpassword' },
  });
  assert.equal(status, 401);
});

await test('POST /api/auth/login succeeds for fan (trimmed email)', async () => {
  const { status, data } = await req('/api/auth/login', {
    method: 'POST',
    body: { email: `  ${fanEmail} `, password: fanPassword },
  });
  assert.equal(status, 200);
  assert.ok(data.token);
  assert.equal(data.user.role, 'fan');
  fanToken = data.token;
});

await test('POST /api/auth/login succeeds for admin', async () => {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (run with: node --env-file=.env test-phase0.js)');
  }
  const { status, data } = await req('/api/auth/login', {
    method: 'POST',
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  });
  assert.equal(status, 200);
  assert.ok(data.token);
  assert.equal(data.user.role, 'admin');
  adminToken = data.token;
});

await test('POST /api/matches/demo/simulate enforces auth and admin role', async () => {
  assert.equal((await req('/api/matches/demo/simulate', { method: 'POST' })).status, 401);
  assert.equal((await req('/api/matches/demo/simulate', { method: 'POST', token: fanToken })).status, 403);
  const { data: before } = await req('/api/matches');
  const prevSeq = before.matches[0].lastSeq;
  const sim = await req('/api/matches/demo/simulate', { method: 'POST', token: adminToken });
  assert.equal(sim.status, 200);
  assert.ok(sim.data.lastSeq > prevSeq, `expected lastSeq > ${prevSeq}, got ${sim.data.lastSeq}`);
});

await test('Unknown match ID returns 404 on REST and 1008 on WebSocket', async () => {
  assert.equal((await req('/api/matches/unknown/balls')).status, 404);
  const code = await new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS_BASE}/ws?matchId=unknown`);
    ws.on('close', (c) => resolve(c));
    ws.on('error', reject);
  });
  assert.equal(code, 1008);
});

await test('GET /api/matches/demo/balls?since=... returns balls strictly after since', async () => {
  const all = await req('/api/matches/demo/balls?since=0');
  assert.equal(all.status, 200);
  assert.ok(all.data.balls.length >= 1);
  for (let i = 0; i < all.data.balls.length; i++) {
    checkBall(all.data.balls[i], `balls[${i}]`);
    if (i > 0) assert.equal(all.data.balls[i].seq, all.data.balls[i - 1].seq + 1, 'seq should increase by 1');
  }
  const mid = all.data.balls[Math.max(0, all.data.balls.length - 2)].seq;
  const after = await req(`/api/matches/demo/balls?since=${mid}`);
  assert.equal(after.status, 200);
  assert.ok(after.data.balls.every((b) => b.seq > mid));

  // Bad query values must not 500
  assert.equal((await req('/api/matches/demo/balls?since=1.5')).status, 200);
  assert.equal((await req('/api/matches/demo/balls?since=-5')).status, 200);
  assert.equal((await req('/api/matches/demo/balls?since=999999999999')).status, 200);
  assert.equal((await req('/api/matches/demo/balls?since=abc')).status, 200);
});

await test('POST /api/matches/demo/predictions validates auth, bucket, open over, duplicates', async () => {
  assert.equal((await req('/api/matches/demo/predictions', {
    method: 'POST', body: { innings: 1, over: 1, bucket: '0-5' },
  })).status, 401);

  assert.equal((await req('/api/matches/demo/predictions', {
    method: 'POST', token: fanToken, body: { innings: 1, over: 1, bucket: '99+' },
  })).status, 400);

  assert.equal((await req('/api/matches/demo/predictions', {
    method: 'POST', token: fanToken, body: { innings: 1, over: 0, bucket: '0-5' },
  })).status, 409);

  // Retry once in case a live ball flipped nextOver between GET and POST
  let open;
  let created;
  for (let attempt = 0; attempt < 2; attempt++) {
    const m = await req('/api/matches');
    open = m.data.matches[0].nextOver;
    created = await req('/api/matches/demo/predictions', {
      method: 'POST', token: fanToken, body: { innings: open.innings, over: open.over, bucket: '6-10' },
    });
    if (created.status === 201) break;
  }
  assert.equal(created.status, 201, `expected 201, got ${created.status}: ${JSON.stringify(created.data)}`);
  assert.deepEqual(created.data, { innings: open.innings, over: open.over, bucket: '6-10' });

  const dup = await req('/api/matches/demo/predictions', {
    method: 'POST', token: fanToken, body: { innings: open.innings, over: open.over, bucket: '0-5' },
  });
  assert.equal(dup.status, 409);
});

await test('GET /api/matches/demo/leaderboard returns array of ranked entries', async () => {
  const { status, data } = await req('/api/matches/demo/leaderboard');
  assert.equal(status, 200);
  assert.ok(Array.isArray(data.leaderboard));
  for (const row of data.leaderboard) {
    assert.ok(Number.isInteger(row.userId));
    assert.ok(typeof row.name === 'string');
    assert.ok(Number.isInteger(row.points));
  }
});

await test('WebSocket replays missed balls in order with no duplicates, then streams live', async () => {
  // Ensure at least 3 balls exist
  const m = await req('/api/matches');
  const current = m.data.matches[0].lastSeq;
  const replayFrom = Math.max(0, current - 3);
  const wsPromise = collectWsBalls(
    `${WS_BASE}/ws?matchId=demo&since=${replayFrom}`,
    (msgs) => msgs.some((b) => b.seq > current),
  );
  // Trigger a live ball while replay is running / right after connect
  setTimeout(() => { req('/api/matches/demo/simulate', { method: 'POST', token: adminToken }).catch(() => {}); }, 20);
  const msgs = await wsPromise;
  assert.ok(msgs.length >= current - replayFrom + 1);
  assert.equal(msgs[0].seq, replayFrom + 1, 'first replayed ball should be replayFrom + 1');
  for (let i = 0; i < msgs.length; i++) {
    checkBall(msgs[i], `ws[${i}]`);
    if (i > 0) assert.equal(msgs[i].seq, msgs[i - 1].seq + 1, `duplicate or gap at index ${i}`);
  }
});

await test('WebSocket without since only streams new live balls', async () => {
  const m = await req('/api/matches');
  const before = m.data.matches[0].lastSeq;
  const wsPromise = collectWsBalls(`${WS_BASE}/ws?matchId=demo`, (msgs) => msgs.length >= 1);
  setTimeout(() => { req('/api/matches/demo/simulate', { method: 'POST', token: adminToken }).catch(() => {}); }, 100);
  const [first] = await wsPromise;
  checkBall(first, 'live[0]');
  assert.ok(first.seq > before, `expected live ball seq > ${before}, got ${first.seq}`);
});

console.log(`\nAll ${passed} Phase 0 checks passed.`);
