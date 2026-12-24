import assert from 'node:assert/strict';
import WebSocket from 'ws';

const BASE_A = process.env.BASE_A || 'http://localhost:3000';
const BASE_B = process.env.BASE_B || 'http://localhost:3001';
const WS_A = BASE_A.replace(/^http/, 'ws');
const WS_B = BASE_B.replace(/^http/, 'ws');
const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;

if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
  throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (run with: node --env-file=.env test-g1.js)');
}

async function req(base, path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

function waitForMsg(url, predicate, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const timer = setTimeout(() => {
      try { ws.close(); } catch {}
      reject(new Error(`WS timeout (${timeoutMs}ms) on ${url}`));
    }, timeoutMs);
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (predicate(msg)) {
        clearTimeout(timer);
        ws.close();
        resolve(msg);
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

const login = await req(BASE_A, '/api/auth/login', {
  method: 'POST',
  body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
});
assert.equal(login.status, 200, `Admin login failed: ${JSON.stringify(login.data)}`);
const token = login.data.token;

// 1. Trigger simulate on leader A -> both WS A and WS B receive the same new ball
const before = (await req(BASE_A, '/api/matches')).data.matches[0].lastSeq;
const pA = waitForMsg(`${WS_A}/ws?matchId=demo`, (m) => m.type === 'ball' && m.seq > before);
const pB = waitForMsg(`${WS_B}/ws?matchId=demo`, (m) => m.type === 'ball' && m.seq > before);
await new Promise((r) => setTimeout(r, 150));
const simA = await req(BASE_A, '/api/matches/demo/simulate', { method: 'POST', token });
assert.equal(simA.status, 200);
const [ballA, ballB] = await Promise.all([pA, pB]);
assert.equal(ballA.seq, ballB.seq, `Instances diverged: A=${ballA.seq}, B=${ballB.seq}`);
console.log(`PASS  Leader ball #${ballA.seq} fanned out to both Instance A and Instance B`);

// 2. Chat sent to Instance A arrives live on Instance B
const chatText = `Cross-instance hello ${Date.now()}`;
const chatOnB = waitForMsg(`${WS_B}/ws?matchId=demo`, (m) => m.type === 'chat' && m.text === chatText);
await new Promise((r) => setTimeout(r, 100));
const chatPost = await req(BASE_A, '/api/matches/demo/chat', {
  method: 'POST',
  token,
  body: { text: chatText },
});
assert.equal(chatPost.status, 201);
await chatOnB;
console.log('PASS  Chat sent to Instance A reached WebSocket client on Instance B');

// 3. Shared state matches on both REST endpoints
await new Promise((r) => setTimeout(r, 200));
const mA = (await req(BASE_A, '/api/matches')).data.matches[0];
const mB = (await req(BASE_B, '/api/matches')).data.matches[0];
assert.equal(mA.lastSeq, mB.lastSeq, `lastSeq mismatch: A=${mA.lastSeq}, B=${mB.lastSeq}`);
assert.equal(mA.score.runs, mB.score.runs, `runs mismatch: A=${mA.score.runs}, B=${mB.score.runs}`);
console.log(`PASS  Shared match state matches (lastSeq=${mA.lastSeq}, score=${mA.score.runs}/${mA.score.wickets})`);

// 4. Simulate sent to follower B forwards command to leader A and updates both
const before2 = mA.lastSeq;
const pA2 = waitForMsg(`${WS_A}/ws?matchId=demo`, (m) => m.type === 'ball' && m.seq > before2);
const pB2 = waitForMsg(`${WS_B}/ws?matchId=demo`, (m) => m.type === 'ball' && m.seq > before2);
await new Promise((r) => setTimeout(r, 150));
const simB = await req(BASE_B, '/api/matches/demo/simulate', { method: 'POST', token });
assert.equal(simB.status, 200);
const [ballA2, ballB2] = await Promise.all([pA2, pB2]);
assert.equal(ballA2.seq, ballB2.seq);
console.log(`PASS  Simulate on follower B forwarded to leader A (ball #${ballA2.seq} on both)`);

console.log('\nAll 4 G1 checks passed.');
