const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { run } = require('../lib/engine');
test('offline release worker agrees with the Node engine and can reopen an export', async () => {
  const html = fs.readFileSync('docs/index.html', 'utf8');
  const src = JSON.parse(
    html.slice(html.indexOf('const source=') + 'const source='.length, html.lastIndexOf(', samples='))
  );
  const result = [];
  const runtime = {
    self: {
      postMessage: (v) => result.push(JSON.parse(JSON.stringify(v))),
      location: { href: 'blob:offline' },
    },
    atob,
    console,
    structuredClone,
    TextEncoder,
    TextDecoder,
    performance,
    setTimeout,
    clearTimeout,
    URL,
    WorkerGlobalScope: function () {},
    crypto: globalThis.crypto,
  };
  vm.runInNewContext(src, runtime);
  const h = await require('highs')();
  for (const file of ['workshop', 'festival', 'sapphire', 'guest', 'flexible']) {
    const packet = JSON.parse(fs.readFileSync('docs/examples/' + file + '.json'));
    assert.deepEqual(packet, require('../examples/' + file + '.json'));
    await runtime.self.onmessage({ data: { raw: packet } });
    const first = result.pop();
    assert.ok(first.value, first.error);
    assert.deepEqual(first.value, run(packet, h));
    await runtime.self.onmessage({ data: { raw: first.input } });
    assert.deepEqual(result.pop().value, first.value);
  }
  const demo = require('../examples/festival.json');
  const original = run(demo, h);
  const branch = structuredClone(demo);
  branch.updates.push({ type: 'advance', afterSlot: '16:30' });
  await runtime.self.onmessage({ data: { raw: branch, prefix: original.snapshots } });
  const extended = result.pop().value;
  assert.deepEqual(extended.snapshots.slice(0, 4), original.snapshots);
  assert.equal(extended.snapshots.at(-1).completed, 27);
  await runtime.self.onmessage({ data: { raw: {} } });
  assert.match(result.pop().error, /budget/);
});
