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

if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
  throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (run with: node --env-file=.env test-phase4.js)');
}

const login = await req('/api/auth/login', {
  method: 'POST',
  body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
});
assert.equal(login.status, 200, `Admin login failed: ${JSON.stringify(login.data)}`);
const adminToken = login.data.token;

const result = await new Promise((resolve, reject) => {
  const ws = new WebSocket(`${WS_BASE}/ws?matchId=demo`);
  let firstBall = null;
  let ballAt = 0;
  let triggerAt = 0;

  const timer = setTimeout(() => {
    try { ws.close(); } catch {}
    reject(new Error(`Timed out waiting for ball + commentary (got ball=${Boolean(firstBall)})`));
  }, 12000);

  ws.on('open', () => {
    triggerAt = Date.now();
    req('/api/matches/demo/simulate', { method: 'POST', token: adminToken }).catch((err) => {
      clearTimeout(timer);
      ws.close();
      reject(err);
    });
  });

  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    if (!firstBall && msg.type === 'ball') {
      firstBall = msg;
      ballAt = Date.now();
      return;
    }
    if (firstBall && msg.type === 'commentary' && msg.ballSeq === firstBall.seq) {
      clearTimeout(timer);
      ws.close();
      resolve({ ball: firstBall, commentary: msg, ballLatencyMs: ballAt - triggerAt });
    }
  });

  ws.on('error', (err) => {
    clearTimeout(timer);
    reject(err);
  });
});

assert.equal(result.commentary.type, 'commentary');
assert.equal(result.commentary.ballSeq, result.ball.seq);
assert.equal('seq' in result.commentary, false, 'commentary message must use ballSeq, not seq');
assert.ok(typeof result.commentary.text === 'string' && result.commentary.text.length > 0);
assert.ok(['groq', 'template'].includes(result.commentary.source));
assert.ok(result.ballLatencyMs < 1500, `ball arrived too slowly: ${result.ballLatencyMs}ms`);
console.log(`PASS  Ball #${result.ball.seq} arrived first in ${result.ballLatencyMs}ms`);
console.log(`PASS  Commentary arrived with ballSeq=${result.commentary.ballSeq} (${result.commentary.source}): "${result.commentary.text}"`);

const saved = await req(`/api/matches/demo/balls?since=${result.ball.seq - 1}`);
assert.equal(saved.status, 200);
const row = saved.data.balls.find((b) => b.seq === result.ball.seq);
assert.ok(row, 'saved ball missing from REST endpoint');
assert.equal(row.commentary, result.commentary.text, 'commentary not saved with ball in Postgres');
console.log(`PASS  Commentary persisted on ball #${result.ball.seq} in Postgres`);

console.log('\nAll 3 Phase 4 checks passed.');
