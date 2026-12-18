const { test } = require('node:test');
const assert = require('node:assert/strict');
const server = require('../server');
test('HTTP: live POST contract, invalid JSON, cross-origin preflight and concurrency', async (t) => {
  const s = server();
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  t.after(() => s.close());
  const url = 'http://127.0.0.1:' + s.address().port + '/api/crisis-manager';
  const request = (body) =>
    fetch(url, { method: 'POST', body, headers: { 'Content-Type': 'application/json' } });
  assert.equal((await fetch(url, { method: 'OPTIONS' })).status, 204);
  assert.equal((await fetch(url, { method: 'PUT' })).status, 405);
  assert.equal((await request('{')).status, 400);
  assert.equal((await request('{}')).status, 400);
  assert.equal((await request('a'.repeat(524289))).status, 413);
  const x = require('../examples/workshop.json');
  await Promise.all(
    Array.from({ length: 8 }, async (_, i) => {
      const res = await request(JSON.stringify({ ...x, caseId: i }));
      const r = await res.json();
      assert.equal(res.status, 200);
      assert.equal(r.caseId, i);
      assert.equal(r.snapshots.at(-1).schedule[0].venue, 'C');
    })
  );
});
