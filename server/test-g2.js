import assert from 'node:assert/strict';

const PORT = process.env.PORT || 3000;
const BASE = process.env.BASE_URL || `http://localhost:${PORT}`;

const res = await fetch(`${BASE}/api/matches/demo/summary`);
assert.equal(res.status, 200, `Expected 200, got ${res.status}`);
const data = await res.json();
assert.equal(typeof data.summary, 'string');
assert.ok(data.summary.length > 0, 'Summary text should be non-empty');
assert.ok(Array.isArray(data.highlights), 'Highlights should be an array');
if (!data.empty) {
  assert.equal(data.highlights.length, 3, `Expected 3 highlights, got ${data.highlights.length}`);
  assert.ok(['groq', 'template'].includes(data.source));
}
console.log(`PASS  G2 summary (game=${data.game}, innings=${data.innings}, source=${data.source}, highlights=${data.highlights.length})`);
