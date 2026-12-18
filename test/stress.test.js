const { test } = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('../lib/engine');
const sample = require('../examples/festival.json');
test('40 seeded 30-event replays with disruptions, shuffled staff, closures and cuts', async (t) => {
  const h = await require('highs')();
  let seed = 907;
  const roll = (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  };
  let audited = 0,
    optimal = 0;
  for (let trial = 0; trial < 40; trial++) {
    const x = structuredClone(sample);
    for (const e of x.events) {
      e.cost = Math.floor((e.cost * (80 + roll(41))) / 100);
      e.attendance = Math.ceil((e.attendance * (75 + roll(51))) / 100);
      e.priority = 1 + roll(5);
    }
    for (let i = x.volunteers.length - 1; i > 0; i--) {
      const j = roll(i + 1);
      [x.volunteers[i], x.volunteers[j]] = [x.volunteers[j], x.volunteers[i]];
    }
    x.updates[1].venues = ['R' + (1 + roll(5)), 'R' + (6 + roll(5))];
    x.updates[2].percent = 10 + roll(41);
    x.updates.push(
      { type: 'volunteer_absent', volunteers: x.volunteers.slice(0, 12).map((v) => v.id) },
      { type: 'set_budget', budget: 500000 }
    );
    const { snapshots } = run(x, h);
    assert.equal(snapshots.length, 6);
    for (const [i, r] of snapshots.entries()) {
      assert.ok(r.audit.passed, 'audit failure in trial ' + trial);
      assert.ok(r.totalSpend <= r.budget);
      assert.ok(r.schedule.length === 30);
      for (const s of x.slots) {
        const rows = r.schedule.filter((a) => a.slots.includes(s)),
          staff = rows.flatMap((a) => a.staffing);
        assert.equal(new Set(staff).size, staff.length);
        assert.equal(new Set(rows.map((a) => a.venue)).size, rows.length);
        if (i >= 2 && x.slots.indexOf(s) >= 2)
          assert.ok(rows.every((a) => !x.updates[1].venues.includes(a.venue)));
        if (i >= 4 && x.slots.indexOf(s) >= 3)
          assert.ok(staff.every((id) => !x.updates[3].volunteers.includes(id)));
      }
      if (i > 0) {
        const prev = snapshots[i - 1];
        assert.equal(
          r.changes.reduce((n, c) => n + c.costDelta, 0),
          r.totalSpend - prev.totalSpend
        );
        for (const a of r.schedule.filter((a) => a.locked)) {
          const before = prev.schedule.find((b) => b.eventId === a.eventId);
          assert.deepEqual({ ...a, status: before.status, locked: before.locked }, before);
        }
      }
      audited++;
      optimal += Number(r.solverStatus === 'Optimal');
    }
  }
  t.diagnostic(JSON.stringify({ audited, optimal }));
});
