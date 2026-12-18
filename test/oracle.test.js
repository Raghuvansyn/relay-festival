'use strict';
// Independent exhaustive reference for small, single-block festivals.
// No optimizer helpers, normalization, slot filters or audit code are reused.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('../lib/engine');
function exhaustive(x, greedy = false) {
  let best = [-1, -1],
    leaves = 0;
  function inspect(i, chosen, spent, priority) {
    if (i === x.events.length) {
      ++leaves;
      if (chosen.length > best[0] || (chosen.length === best[0] && priority > best[1]))
        best = [chosen.length, priority];
      return;
    }
    const e = x.events[i];
    for (const t of e.allowedSlots) {
      const concurrent = chosen.filter((p) => p.t === t);
      if (
        concurrent.reduce((n, p) => n + p.e.staff, e.staff) >
        x.volunteers.filter((v) => v.slots.includes(t)).length
      )
        continue;
      if (concurrent.reduce((n, p) => n + p.e.attendance, e.attendance) > x.attendees) continue;
      if (e.speaker && concurrent.some((p) => p.e.speaker === e.speaker)) continue;
      for (const v of x.venues) {
        if (
          !v.slots.includes(t) ||
          v.capacity < e.attendance ||
          spent + e.cost + v.cost > x.budget ||
          concurrent.some((p) => p.v === v)
        )
          continue;
        inspect(i + 1, [...chosen, { e, t, v }], spent + e.cost + v.cost, priority + e.priority);
        if (greedy) return;
      }
    }
    inspect(i + 1, chosen, spent, priority);
  }
  inspect(0, [], 0, 0);
  return { best, leaves };
}
function small(seed) {
  let n = seed;
  const roll = (m) => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    return Math.floor((n / 2 ** 32) * m);
  };
  const slots = ['early', 'late'],
    subset = () => slots.filter(() => roll(5) > 0);
  const rows = (n, f) => Array.from({ length: n }, (_, i) => ({ id: String(i), ...f() }));
  return {
    budget: 100 + roll(450),
    attendees: 10 + roll(18),
    slots,
    venues: rows(3, () => ({ capacity: 5 + roll(17), cost: roll(45), slots: subset() })),
    volunteers: rows(5, () => ({ slots: subset() })),
    events: rows(5, () => ({
      attendance: 1 + roll(18),
      staff: roll(4),
      slot: 'early',
      allowedSlots: roll(3) ? slots : ['early'],
      cost: roll(130),
      priority: 1 + roll(5),
      speaker: roll(3) ? null : 'shared',
    })),
  };
}
test('match the count and priority optimum on 250 independently enumerated festivals', async (t) => {
  const h = await require('highs')();
  let leaves = 0,
    better = 0,
    extra = 0,
    events = 0;
  for (let i = 1; i <= 250; i++) {
    const x = small(i * 100003),
      expected = exhaustive(x),
      baseline = exhaustive(x, true).best;
    const [r] = run(x, h).snapshots;
    assert.deepEqual([r.retained, r.priorityKept], expected.best, 'case ' + i);
    assert.equal(r.audit.passed, true);
    leaves += expected.leaves;
    better += Number(r.retained > baseline[0]);
    extra += r.retained - baseline[0];
    events += r.retained;
  }
  t.diagnostic(JSON.stringify({ seeds: 250, leaves, better, extra, events, baseline: events - extra }));
});
