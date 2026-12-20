'use strict';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('../lib/engine');
const festival = require('../examples/festival.json');
let h;
before(async () => {
  h = await require('highs')();
});

function tradeOff() {
  return {
    name: 'Film trade-off',
    slots: ['A', 'B', 'C'],
    budget: 500000,
    venues: [
      { id: 'Hall', capacity: 220 },
      { id: 'Lab', capacity: 120 },
    ],
    volunteers: [{ id: 'P' }, { id: 'Q' }],
    events: [
      ['Opening', 'A', 2, 1],
      ['First', 'B', 5, 1],
      ['Second', 'C', 5, 1],
      ['Film', 'B', 1, 2],
    ].map(([id, slot, priority, duration]) => ({
      id,
      slot,
      priority,
      duration,
      allowedSlots: [slot],
      attendance: 200,
      staff: 2,
      cost: 10000,
    })),
    updates: [
      { type: 'advance', afterSlot: 'A' },
      { type: 'protect_event', event: 'Film' },
    ],
  };
}

test('a two-block override explains the actual room conflicts even when both objectives fall', () => {
  const [, before, after] = run(tradeOff(), h).snapshots;
  assert.deepEqual([before.retained, before.priorityKept], [3, 12]);
  assert.deepEqual([after.retained, after.priorityKept], [2, 3]);
  assert.ok(after.audit.passed);
  assert.deepEqual(after.schedule[0], before.schedule[0]);
  assert.deepEqual(after.schedule[3].slots, ['B', 'C']);
  for (const i of [1, 2]) {
    const row = after.schedule[i];
    assert.equal(row.status, 'cancelled');
    assert.match(row.reason, /Film had first choice for this step/);
    assert.ok(row.reason.includes('same room at ' + before.schedule[i].slot));
    assert.doesNotMatch(row.reason, /protects the event count/);
    assert.equal(after.changes.find((c) => c.eventId === row.eventId).reason, row.reason);
  }
  assert.match(after.changes.find((c) => c.eventId === 'Film').reason, /this step only/);
});

test('budget displacement names the protected event and explains its later expiry', () => {
  const data = structuredClone(festival);
  data.updates.push({ type: 'protect_event', event: 'E21' });
  const prefix = run(data, h).snapshots;
  const concert = prefix.at(-1).schedule.find((a) => a.eventId === 'E26');
  assert.match(concert.reason, /Band battle had first choice/);
  assert.match(concert.reason, /₹24,400 exceeds ₹650/);
  assert.doesNotMatch(concert.reason, /same room at/);
  data.updates.push({ type: 'advance', afterSlot: '13:30' });
  const { snapshots } = run(data, h, { prefix });
  const next = snapshots.at(-1);
  assert.equal(next.protection, undefined);
  assert.deepEqual([next.retained, next.totalSpend], [27, 349750]);
  const band = next.schedule.find((a) => a.eventId === 'E21');
  assert.match(band.reason, /Protection ended after the previous step/);
  assert.match(band.reason, /₹24,000 exceeds ₹250/);
  assert.ok(next.audit.passed);
  assert.deepEqual(snapshots, run(data, h).snapshots);
});

test('a failed protection request does not get credit or leave a stale explanation', () => {
  const data = tradeOff();
  data.events[3].attendance = 250;
  data.updates.push({ type: 'advance', afterSlot: 'B' });
  const [, before, attempt, later] = run(data, h).snapshots;
  assert.equal(attempt.protection.achieved, false);
  assert.equal(attempt.retained, before.retained);
  for (const r of [attempt, later]) {
    assert.match(r.schedule[3].reason, /No permitted venue has 250 seats/);
    assert.doesNotMatch(r.schedule[3].reason, /first choice|Protection ended/);
  }
});
