import assert from 'node:assert/strict';

const PORT = process.env.PORT || 3000;
const BASE = process.env.BASE_URL || `http://localhost:${PORT}`;

async function postAsk(question) {
  const res = await fetch(`${BASE}/api/matches/demo/ask`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question }),
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`PASS  ${name}`);
}

await test('POST /api/matches/demo/ask rejects empty question (400)', async () => {
  assert.equal((await postAsk('   ')).status, 400);
  assert.equal((await postAsk('x'.repeat(301))).status, 400);
});

await test('Current score answer matches live scoreboard numbers', async () => {
  const mRes = await fetch(`${BASE}/api/matches`);
  const { matches } = await mRes.json();
  const s = matches[0].score;
  const { status, data } = await postAsk('What is the current score?');
  assert.equal(status, 200);
  assert.equal(data.intent, 'score');
  assert.ok(data.answer.includes(`${s.runs}/${s.wickets}`), `expected ${s.runs}/${s.wickets} in "${data.answer}"`);
});

await test('Top scorer, boundaries, and last ball return grounded answers', async () => {
  for (const [q, expectedIntent] of [
    ['Who is the top scorer?', 'top_scorer'],
    ['How many fours and sixes?', 'boundaries'],
    ['What happened on the last ball?', 'last_ball'],
  ]) {
    const { status, data } = await postAsk(q);
    assert.equal(status, 200, `${q} failed: ${status}`);
    assert.equal(data.intent, expectedIntent, `${q}: expected ${expectedIntent}, got ${data.intent}`);
    assert.ok(typeof data.answer === 'string' && data.answer.length > 0);
  }
});

await test('Unanswerable questions are refused cleanly', async () => {
  for (const q of [
    'What is the weather at the stadium?',
    'Who will win the match?',
    'What is the capital of France?',
    'How fast was the last ball in km/h?',
  ]) {
    const { status, data } = await postAsk(q);
    assert.equal(status, 200, `${q} failed: ${status}`);
    assert.equal(data.intent, 'refuse', `${q}: expected refuse, got ${data.intent} (${data.answer})`);
    assert.ok(/only answer|don't have/i.test(data.answer), `expected refusal message, got "${data.answer}"`);
  }
});

await test('Unknown player does not invent runs', async () => {
  const { status, data } = await postAsk('How many runs did Virat Kohli score?');
  assert.equal(status, 200);
  assert.ok(/don't have|only answer/i.test(data.answer), `unexpected answer: "${data.answer}"`);
});

console.log(`\nAll ${passed} Phase 5 checks passed.`);
