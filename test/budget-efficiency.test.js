'use strict';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('../lib/engine');

let solver;
before(async () => {
  solver = await require('highs')();
});

test('Sapphire: lower early room charges preserve all 29 eligible events after a 30% cut', () => {
  const input = require('../examples/sapphire.json');
  const { slots } = input;
  const stages = run(input, solver).snapshots;
  const [opening, , , cut, finish] = stages;
  assert.deepEqual(
    stages.map((s) => s.retained),
    [30, 29, 29, 29, 29]
  );
  assert.ok(stages.every((s) => s.audit.passed && s.totalSpend <= s.budget));

  // Six simultaneous events can use four cheap halls and two standard halls.
  // The savings must already be present without knowing about the disruptions.
  const perSlot = 6 * 10000 + 4 * 500 + 2 * 5000;
  assert.equal(opening.totalSpend, slots.length * perSlot);
  assert.equal(run({ ...input, updates: [] }, solver).snapshots[0].totalSpend, opening.totalSpend);
  assert.equal(cut.completed, 12);
  assert.equal(cut.committed, 2 * perSlot);
  assert.equal(12 * (10000 + 5000) - cut.committed, 36000);
  assert.equal(cut.budget, 350000);
  assert.equal(finish.completed, 29);
  assert.equal(finish.totalSpend, 345000);
  assert.equal(finish.totalSpend, cut.totalSpend);
  assert.equal(finish.schedule.find((e) => e.eventId === 'E22').status, 'cancelled');
});

test('a cheaper room preserves a later session without disturbing its time or crew', () => {
  const input = {
    slots: ['morning', 'evening'],
    budget: 500000,
    venues: [
      { id: 'premium', capacity: 250, cost: 120000 },
      { id: 'standard', capacity: 250, cost: 10000 },
    ],
    volunteers: [{ id: 'V' }],
    events: [
      { id: 'opener', slot: 'morning', venue: 'premium', cost: 10000 },
      { id: 'finale', slot: 'evening', venue: 'standard', cost: 300000 },
    ].map((e) => ({ ...e, attendance: 200, staff: 1, allowedSlots: [e.slot] })),
    updates: [{ type: 'budget_cut', percent: 30, afterSlot: 'morning' }],
  };
  const [opening, cut] = run(input, solver).snapshots;
  assert.equal(opening.schedule[0].venue, 'standard');
  assert.equal(cut.committed, 20000);
  assert.equal(cut.retained, 2);
  assert.equal(cut.totalSpend, 330000);
  assert.deepEqual(cut.schedule[1], opening.schedule[1]);
  assert.ok(cut.audit.passed);
});

test('saving money cannot displace a higher priority event, and tied rooms stay put', () => {
  const input = {
    slots: ['noon'],
    budget: 50000,
    venues: [
      { id: 'A', capacity: 200, cost: 2000 },
      { id: 'B', capacity: 200, cost: 2000 },
    ],
    volunteers: [{ id: 'V' }],
    events: [
      { id: 'low', cost: 0, priority: 1, venue: 'A' },
      { id: 'high', cost: 48000, priority: 2, venue: 'B' },
    ].map((e) => ({ ...e, slot: 'noon', attendance: 180, staff: 1 })),
    updates: [{ type: 'cancel_event', event: 'low' }],
  };
  const [start, after] = run(input, solver).snapshots;
  assert.equal(start.retained, 1);
  assert.equal(start.priorityKept, 2);
  assert.equal(start.schedule[1].venue, 'B');
  assert.equal(start.remainingFunds, 0);
  assert.deepEqual(after.schedule[1], start.schedule[1]);
  assert.ok(start.audit.passed && after.audit.passed);
});
