'use strict';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('../lib/engine');
let solver;
before(async () => {
  solver = await require('highs')();
});

function festival(n = 30, rooms = 10, blocks = 12, people = 50, duration = 2) {
  const slots = Array.from({ length: blocks }, (_, i) => 'T' + i);
  const wave = Math.ceil(n / Math.floor(blocks / duration));
  return {
    slots,
    attendees: 5000,
    budget: Math.max(500000, n * 10000),
    venues: Array.from({ length: rooms }, (_, i) => ({ id: 'R' + i, capacity: 250 })),
    volunteers: Array.from({ length: people }, (_, i) => ({ id: 'V' + i })),
    events: Array.from({ length: n }, (_, i) => ({
      id: 'E' + i,
      slot: slots[duration * Math.floor(i / wave)],
      duration,
      attendance: 200,
      staff: 3,
      cost: 10000,
    })),
  };
}
function checkCrew(report) {
  assert.ok(report.audit.passed);
  for (const { slot } of report.shifts) {
    const active = report.schedule.filter((row) => row.slots.includes(slot));
    const ids = active.flatMap((row) => row.staffing);
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(active.every((row) => row.staffing.length === row.staffRequired));
  }
}

test('30 flexible two-block sessions with 50 identical shifts fit the exact model', () => {
  const data = festival();
  // A binary per eligible volunteer would have required 19,800 variables.
  // This instance needs 3,300 placements and only 330 integer crew counts.
  const capture = {
    solve(text, options) {
      const vars = text.split('\nBinary\n')[1].split('\n');
      assert.equal(vars[0].split(' ').length, 3300);
      assert.equal(vars[1], 'General');
      assert.equal(vars[2].split(' ').length, 330);
      return solver.solve(text, options);
    },
  };
  const [r] = run(data, capture).snapshots;
  checkCrew(r);
  assert.equal(r.retained, 30);
  assert.equal(r.totalSpend, 300000);
  assert.equal(
    r.schedule.every((row) => row.slots.length === 2),
    true
  );
});

test('overlapping long sessions split crews across identical and distinct shifts, including a running lock', () => {
  const data = festival(3, 3, 4, 6);
  data.volunteers[0].slots = data.volunteers[1].slots = ['T0', 'T1'];
  data.volunteers[2].slots = data.volunteers[3].slots = ['T1', 'T2'];
  data.events.forEach((e, i) => {
    e.slot = 'T' + i;
    e.allowedSlots = [e.slot];
  });
  data.events[2].staff = 1;
  data.updates = [{ type: 'advance', afterSlot: 'T0' }];
  for (const engine of [solver, { solve: () => ({ Status: 'Time limit reached' }) }]) {
    const [opening, next] = run(data, engine).snapshots;
    checkCrew(opening);
    checkCrew(next);
    assert.equal(next.retained, 3);
    assert.equal(next.schedule[0].status, 'in_progress');
    assert.deepEqual(next.schedule[0].staffing, opening.schedule[0].staffing);
    for (const row of next.schedule) {
      for (const id of row.staffing) {
        const person = data.volunteers.find((v) => v.id === id);
        assert.ok(row.slots.every((slot) => (person.slots ?? data.slots).includes(slot)));
      }
    }
  }
});

const mustSkipSolver = { solve: () => assert.fail('Oversized models must skip LP construction') };

test('oversized scenario still returns a verified plan after closures, absences and a cut', () => {
  const data = festival(80, 25, 20, 200);
  data.events[78].speaker = 'Guest';
  data.updates = [
    { type: 'speaker_cancel', speaker: 'Guest', afterSlot: 'T1' },
    { type: 'close_venues', venues: ['R0', 'R1'] },
    { type: 'volunteer_absent', volunteers: ['V0', 'V1'] },
    { type: 'budget_cut', percent: 30 },
    { type: 'protect_event', event: 'E79' },
  ];
  const reports = run(data, mustSkipSolver).snapshots;
  assert.deepEqual(
    reports.map((r) => r.retained),
    [80, 79, 79, 79, 56, 56]
  );
  for (const r of reports) {
    checkCrew(r);
    assert.equal(r.solverStatus, 'Model size limit');
    assert.equal(r.planSource, 'fallback');
  }
  const last = reports.at(-1);
  assert.equal(last.completed, 8);
  assert.equal(last.committed, 80000);
  assert.equal(last.totalSpend, 560000);
  assert.equal(last.protection.achieved, true);
  for (const row of last.schedule) {
    if (row.locked)
      assert.deepEqual(
        row.staffing,
        reports[0].schedule.find((a) => a.eventId === row.eventId).staffing
      );
    else {
      assert.ok(!['R0', 'R1'].includes(row.venue));
      assert.ok(!row.staffing.some((id) => ['V0', 'V1'].includes(id)));
    }
  }
});

test('dense long sessions use the bounded path even below the variable cap', () => {
  // 8,800 room choices, each requiring 10 sets of resource constraints.
  const [r] = run(festival(40, 20, 20, 100, 10), mustSkipSolver).snapshots;
  assert.equal(r.solverStatus, 'Model size limit');
  assert.equal(r.planSource, 'fallback');
  assert.equal(r.retained, 40);
  checkCrew(r);
});
