import assert from 'node:assert/strict';
import WebSocket from 'ws';

const PORT = process.env.PORT || 3000;
const BASE = process.env.BASE_URL || `http://localhost:${PORT}`;
const WS_BASE = BASE.replace(/^http/, 'ws');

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
  return { status: res.status, headers: res.headers, data };
}

async function signupFan(label) {
  const email = `chat-${label}-${Date.now()}-${Math.floor(Math.random() * 1000)}@example.com`;
  const { status, data } = await req('/api/auth/signup', {
    method: 'POST',
    body: { email, password: 'password123', name: `Chat ${label}` },
  });
  assert.equal(status, 201, `signup failed: ${JSON.stringify(data)}`);
  return data;
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`PASS  ${name}`);
}

const fanA = await signupFan('A');
const fanB = await signupFan('B');

await test('POST /api/matches/demo/chat rejects unauthenticated user (401)', async () => {
  const { status } = await req('/api/matches/demo/chat', {
    method: 'POST',
    body: { text: 'Hello!' },
  });
  assert.equal(status, 401);
});

await test('POST /api/matches/demo/chat rejects empty and overlong messages (400)', async () => {
  assert.equal(
    (await req('/api/matches/demo/chat', { method: 'POST', token: fanA.token, body: { text: '   ' } })).status,
    400,
  );
  assert.equal(
    (await req('/api/matches/demo/chat', { method: 'POST', token: fanA.token, body: { text: 'x'.repeat(281) } })).status,
    400,
  );
});

await test('Clean chat message is saved, returned, and broadcast over WebSocket', async () => {
  const uniqueText = `Great shot! #${Date.now()}`;
  const wsPromise = new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS_BASE}/ws?matchId=demo`);
    const timer = setTimeout(() => {
      try { ws.close(); } catch {}
      reject(new Error('Timed out waiting for chat WebSocket event'));
    }, 8000);
    ws.on('open', () => {
      req('/api/matches/demo/chat', {
        method: 'POST',
        token: fanA.token,
        body: { text: uniqueText },
      })
        .then((res) => {
          if (res.status !== 201) {
            clearTimeout(timer);
            ws.close();
            reject(new Error(`Expected 201, got ${res.status}: ${JSON.stringify(res.data)}`));
          }
        })
        .catch((err) => {
          clearTimeout(timer);
          ws.close();
          reject(err);
        });
    });
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'chat' && msg.text === uniqueText) {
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

  const wsMsg = await wsPromise;
  assert.equal(wsMsg.type, 'chat');
  assert.equal(wsMsg.name, fanA.user.name);
  assert.ok(Number.isInteger(wsMsg.id));

  const history = await req('/api/matches/demo/chat?limit=20');
  assert.equal(history.status, 200);
  assert.ok(history.data.messages.some((m) => m.id === wsMsg.id && m.text === uniqueText));
});

await test('Abusive message is blocked with HTTP 422', async () => {
  const { status, data } = await req('/api/matches/demo/chat', {
    method: 'POST',
    token: fanA.token,
    body: { text: 'you are a fucking idiot' },
  });
  assert.equal(status, 422, `Expected 422, got ${status}: ${JSON.stringify(data)}`);
});

await test('Rate limit blocks the 6th message within 10 seconds with HTTP 429', async () => {
  for (let i = 1; i <= 5; i++) {
    const res = await req('/api/matches/demo/chat', {
      method: 'POST',
      token: fanB.token,
      body: { text: `Go Blazers! Message ${i}` },
    });
    assert.equal(res.status, 201, `Message ${i} failed: ${res.status} ${JSON.stringify(res.data)}`);
  }
  const sixth = await req('/api/matches/demo/chat', {
    method: 'POST',
    token: fanB.token,
    body: { text: 'Message 6 should be limited' },
  });
  assert.equal(sixth.status, 429, `Expected 429, got ${sixth.status}: ${JSON.stringify(sixth.data)}`);
  assert.ok(sixth.headers.get('retry-after'), 'Expected Retry-After header');
});

console.log(`\nAll ${passed} Phase 3 checks passed.`);
