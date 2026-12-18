'use strict';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('../lib/engine');
const { normalize, applyUpdate } = require('../lib/input');
const { audit } = require('../lib/audit');
const festival = require('../examples/festival.json');
const workshop = require('../examples/workshop.json');
let h;
before(async () => {
  h = await require('highs')();
});
const timeout = { solve: () => ({ Status: 'Time limit reached', Columns: {} }) };
test('timeout with no incumbent still fits the festival and keeps locks', () => {
  const rs = run(festival, timeout).snapshots;
  assert.deepEqual(
    rs.map((r) => r.retained),
    [30, 29, 29, 27]
  );
  for (const r of rs) {
    assert.ok(r.audit.passed);
    assert.equal(r.planSource, 'fallback');
    assert.match(r.solverStatus, /Time limit/);
  }
  assert.equal(rs.at(-1).completed, 14);
  assert.equal(rs.at(-1).committed, 166700);
});
test('fractional and conflicting assignments from an interrupted solve are discarded', () => {
  for (const value of [0.6, 1]) {
    const cut = {
      solve: () => ({
        Status: 'Time limit reached',
        Columns: new Proxy({}, { get: () => ({ Primal: value }) }),
      }),
    };
    const rs = run(workshop, cut).snapshots;
    for (const r of rs) {
      assert.equal(r.planSource, 'fallback');
      assert.ok(r.audit.passed);
      assert.equal(r.retained, 1);
    }
    assert.equal(rs.at(-1).schedule[0].venue, 'C');
  }
});
test('timeout keeps a valid solver result if it scores at least as well', () => {
  const mock = { solve: (text, opts) => ({ ...h.solve(text, opts), Status: 'Time limit reached' }) };
  const rs = run(festival, mock).snapshots;
  for (const r of rs) assert.equal(r.planSource, 'solver');
  assert.equal(rs.at(-1).priorityKept, 88);
});
test('fallback honors block continuity and an operator override', () => {
  const data = {
    slots: ['a', 'b', 'c'],
    budget: 60,
    venues: [
      { id: 'H', capacity: 50 },
      { id: 'L', capacity: 50 },
    ],
    volunteers: [
      { id: 'one', slots: ['a', 'b'] },
      { id: 'two', slots: ['b', 'c'] },
    ],
    events: [
      { id: 'x', slot: 'a', duration: 2, attendance: 50, cost: 60, staff: 1 },
      { id: 'y', slot: 'b', duration: 2, attendance: 50, cost: 30, staff: 1 },
      { id: 'z', slot: 'a', duration: 2, attendance: 50, cost: 30, staff: 1 },
    ],
    updates: [{ type: 'protect_event', event: 'x' }],
  };
  const [a, b] = run(data, timeout).snapshots;
  assert.equal(a.retained, 2);
  assert.deepEqual(a.schedule[1].staffing, ['two']);
  assert.deepEqual(a.schedule[2].staffing, ['one']);
  assert.equal(b.protection.achieved, true);
  assert.equal(b.totalSpend, 60);
  assert.equal(b.retained, 1);
});
test('cancellation explanation stays current after a withdrawal and funding recovery', () => {
  const data = structuredClone(workshop);
  data.updates = [
    { type: 'set_budget', budget: 1 },
    { type: 'speaker_cancel', event: 'W' },
    { type: 'set_budget', budget: 500000 },
  ];
  const rs = run(data, h).snapshots;
  assert.match(rs[1].schedule[0].reason, /cost/);
  assert.match(rs[3].schedule[0].reason, /withdrew/);
  assert.equal(rs[3].changes.length, 0);
  assert.equal(rs[1].changes[0].reason, rs[1].schedule[0].reason);
});
test('independent checker rejects misleading labels and fabricated impact figures', () => {
  const [a, b, c] = run(workshop, h).snapshots;
  const d = normalize(workshop);
  let state = { ...d, cursor: 0, cancelled: [] };
  for (const u of d.updates) state = applyUpdate(state, u);
  assert.equal(audit(state, c, b).passed, true);
  for (const breakIt of [
    (r) => (r.changes[0].type = 'cancelled'),
    (r) => r.impact.moves++,
    (r) => r.impact.spendDelta++,
    (r) => r.impact.retainedDelta++,
    (r) => r.impact.budgetDelta++,
  ]) {
    const copy = structuredClone(c);
    breakIt(copy);
    assert.equal(audit(state, copy, b).passed, false);
  }
});
test('end of day distinguishes completed from retained, with no extra charges', () => {
  const x = structuredClone(festival);
  x.updates.push({ type: 'advance', afterSlot: x.slots.at(-1) });
  const r = run(x, h).snapshots.at(-1);
  assert.equal(r.completed, 27);
  assert.equal(r.committed, r.totalSpend);
  assert.equal(r.totalSpend, 349750);
  assert.equal(r.changes.length, 0);
  assert.equal(r.audit.passed, true);
});
test('an interactive branch preserves rendered history without rerunning old solves', () => {
  const original = run(festival, timeout);
  const x = structuredClone(festival);
  x.updates.push({ type: 'set_budget', budget: 375000 });
  let calls = 0;
  const solver = {
    solve: (...args) => {
      calls++;
      return h.solve(...args);
    },
  };
  const r = run(x, solver, { prefix: original.snapshots });
  assert.equal(calls, 1);
  assert.deepEqual(r.snapshots.slice(0, -1), original.snapshots);
  assert.equal(r.snapshots.at(-1).completed, 14);
  const bad = structuredClone(original.snapshots);
  bad[1].committed++;
  assert.throws(() => run(x, solver, { prefix: bad }), /Previous plan/);
  assert.deepEqual(run({ ...festival, prefix: bad }, h), run(festival, h));
});
