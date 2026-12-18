'use strict';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { run, InputError } = require('../lib/engine');
const { audit } = require('../lib/audit');
const { normalize } = require('../lib/input');
const demo = require('../examples/festival.json');
const brief = require('../examples/workshop.json');
let solver;
before(async () => {
  solver = await require('highs')();
});
const fixture = () => structuredClone(brief);
const plans = (x) => run(x, solver).snapshots;
const end = (x) => plans(x).at(-1);
const workshop = (x) => end(x).schedule[0];
test('full festival: ledger, roster lock, closure, five moves and sponsor cut', () => {
  const snapshots = plans(demo);
  assert.deepEqual(
    snapshots.map((a) => a.retained),
    [30, 29, 29, 27]
  );
  for (const r of snapshots) {
    assert.equal(r.solverStatus, 'Optimal');
    assert.ok(r.audit.passed);
    assert.equal(
      r.totalSpend,
      r.schedule.reduce((n, a) => n + a.cost, 0)
    );
    assert.equal(r.schedule.length, 30);
    assert.ok(r.remainingFunds >= 0);
  }
  const [init, speaker, rooms, cut] = snapshots;
  assert.equal(speaker.schedule[5].status, 'cancelled');
  assert.equal(rooms.impact.moves, 5);
  assert.equal(cut.completed, 14);
  assert.equal(cut.budget, 350000);
  for (const a of cut.schedule.filter((t) => t.status === 'scheduled'))
    assert.ok(!['R5', 'R6'].includes(a.venue));
  assert.deepEqual(cut.schedule[0].staffing, init.schedule[0].staffing);
  assert.equal(cut.schedule[0].venue, init.schedule[0].venue);
});
test('brief: exact capacity, 30% reduction and qualified crew', () => {
  const x = fixture(),
    r = end(x);
  assert.equal(r.schedule[0].venue, 'C');
  assert.equal(r.totalSpend, 320000);
  x.venues[2].capacity = 200;
  assert.equal(workshop(x).venue, 'C');
  x.venues[2].capacity = 199;
  assert.equal(workshop(x).status, 'cancelled');
});
test('backup room available later only', () => {
  const x = fixture();
  x.venues[2].slots = ['14:00'];
  assert.equal(workshop(x).slot, '14:00');
});
test('budget boundary down to one rupee', () => {
  const x = fixture();
  x.events[0].cost = 330000;
  assert.equal(end(x).remainingFunds, 0);
  x.events[0].cost++;
  assert.equal(end(x).retained, 0);
});
test('loss of one volunteer moves workshop, second loss cancels it', () => {
  const x = fixture();
  x.updates.push({ type: 'volunteer_absent', volunteer: 'V1', slots: ['11:00'] });
  assert.equal(workshop(x).slot, '14:00');
  x.updates.push({ type: 'volunteer_absent', volunteer: 'V2', slots: ['14:00'] });
  assert.equal(end(x).retained, 0);
});
test('a cancelled plan can recover once funding returns', () => {
  const x = fixture();
  x.updates = [
    { type: 'set_budget', budget: 0 },
    { type: 'set_budget', budget: 500000 },
  ];
  assert.equal(end(x).changes[0].type, 'restored');
});
test('spent money survives a later budget cut and is flagged as infeasible', () => {
  const x = fixture();
  x.updates = [{ afterSlot: '11:00', type: 'budget_cut', percent: 90 }];
  const r = end(x);
  assert.equal(r.solverStatus, 'Budget shortfall');
  assert.equal(r.completed, 1);
  assert.equal(r.remainingFunds, -265000);
  assert.equal(r.committed, 315000);
  assert.equal(r.audit.passed, false);
});
test('speaker withdrawal never rewrites completed events', () => {
  const x = fixture();
  x.updates = [{ afterSlot: '11:00', type: 'speaker_cancel', event: 'W' }];
  assert.equal(workshop(x).status, 'completed');
});
test('double bookings with a shared presenter or group are forbidden', () => {
  for (const field of ['speaker', 'group']) {
    const x = fixture();
    x.updates = [];
    x.budget = 1000000;
    Object.assign(x.events[0], { [field]: 'A', staff: 1, allowedSlots: ['11:00'] });
    x.events.push({ ...x.events[0], id: 'X', venue: 'C', priority: 6 });
    const r = end(x);
    assert.equal(r.retained, 1);
    assert.equal(r.schedule[1].status, 'scheduled');
  }
});
test('crowd limit prevents two concurrent audiences sharing the same visitors', () => {
  const x = fixture();
  x.budget = 1000000;
  x.attendees = 250;
  x.updates = [];
  x.events[0].staff = 1;
  x.events.push({ ...x.events[0], id: 'X', venue: 'C' });
  const r = end(x);
  assert.equal(r.retained, 2);
  assert.notEqual(r.schedule[0].slot, r.schedule[1].slot);
});
test('multi-block crew must cover the full event, including overlapping shifts', () => {
  const x = fixture();
  x.events[0].duration = 2;
  x.volunteers = [{ id: 'a', slots: ['11:00'] }, { id: 'b' }, { id: 'c', slots: ['14:00'] }];
  assert.equal(end(x).retained, 0);
  x.volunteers.push({ id: 'd' });
  assert.deepEqual(workshop(x).staffing.sort(), ['b', 'd']);
  assert.equal(end(x).totalSpend, 340000);
  x.updates.push({ type: 'advance', afterSlot: '11:00' });
  assert.equal(workshop(x).status, 'in_progress');
  x.updates.push({ type: 'close_venue', venue: 'C' });
  assert.throws(() => end(x), /interrupts/);
});
test('two long events cannot share the one person who spans both slots', () => {
  const x = fixture();
  x.budget = 1000000;
  x.updates = [];
  Object.assign(x.events[0], { duration: 2, staff: 1 });
  x.events.push({ ...x.events[0], id: 'other', venue: 'C' });
  x.volunteers = [{ id: 'a', slots: ['11:00'] }, { id: 'b' }, { id: 'c', slots: ['14:00'] }];
  assert.equal(end(x).retained, 1);
});
test('zero-cost, no crew, first room too small, no previous venue', () => {
  const x = fixture();
  x.events[0].cost = 0;
  x.budget = 0;
  x.venues[2].cost = 0;
  x.volunteers = [];
  x.events[0].staff = 0;
  delete x.events[0].venue;
  assert.equal(workshop(x).venue, 'C');
});
test('counterexample to choosing a room greedily', () => {
  const x = fixture();
  x.budget = 1000000;
  x.updates = [];
  Object.assign(x.events[0], { staff: 1, allowedSlots: ['11:00'] });
  x.events.push({ ...x.events[0], id: 'BIG', attendance: 240 });
  const r = end(x);
  assert.equal(r.retained, 2);
  assert.deepEqual(
    r.schedule.map((a) => a.venue),
    ['C', 'A']
  );
});
test('reject malformed references, unsupported actions and backward clocks', () => {
  for (const change of [
    (x) => (x.events[0].staff = -1),
    (x) => (x.events[0].attendance = 2.3),
    (x) => (x.venues[1].id = 'A'),
    (x) => (x.budget = '4'),
    (x) => (x.updates[0].type = 'refund'),
    (x) => (x.events[0].slot = 'unknown'),
    (x) => (x.venues[1].slots = ['12:01']),
    (x) =>
      (x.updates = [
        { type: 'advance', afterSlot: '14:00' },
        { type: 'advance', afterSlot: '11:00' },
      ]),
    (x) => (x.updates[0].amount = 20000),
    (x) => (x.events[0].allowedSlots = []),
    (x) => (x.events[0].duration = 3),
  ]) {
    const x = fixture();
    change(x);
    assert.throws(() => plans(x), InputError);
  }
});
test('checker catches deliberate corruption of records, money, crew, capacity and log', () => {
  const x = fixture();
  x.updates = [];
  const r = end(x),
    state = { ...normalize(x), cancelled: [], cursor: 0 };
  for (const breakIt of [
    (a) => (a.schedule[0].venue = 'B'),
    (a) => (a.schedule[0].staffing = ['V2', 'V2']),
    (a) => a.totalSpend++,
    (a) => a.schedule[0].cost++,
    (a) => (a.shifts[0].unassigned = ['V1']),
    (a) => a.schedule.pop(),
    (a) => a.changes.push({ eventId: 'W' }),
  ]) {
    const copy = structuredClone(r);
    breakIt(copy);
    assert.equal(audit(state, copy).passed, false);
  }
});
test('same packet is repeatable, no mutation or cross-request state', () => {
  const x = fixture();
  const a = plans(x);
  plans(demo);
  assert.deepEqual(plans(x), a);
  assert.deepEqual(x, brief);
});
test('protecting an expensive session exposes the count trade-off without breaking a limit', () => {
  const x = fixture();
  x.budget = 100;
  x.updates = [];
  x.events = [];
  x.venues.forEach((v) => (v.cost = 0));
  for (const [id, cost] of [
    ['A', 100],
    ['B', 45],
    ['C', 45],
  ])
    x.events.push({ id, slot: '11:00', cost, attendance: 10, staff: 1 });
  x.updates.push({ type: 'protect_event', event: 'A' });
  const [before, after] = plans(x);
  assert.equal(before.retained, 2);
  assert.equal(after.retained, 1);
  assert.equal(after.protection.achieved, true);
  assert.equal(after.remainingFunds, 0);
  x.updates.unshift({ type: 'cancel_event', event: 'A' });
  assert.equal(end(x).protection.achieved, false);
});
test('exported inputs replay identically after multiple updates', () => {
  const x = structuredClone(demo);
  x.updates.push(
    { type: 'protect_event', event: 'E21' },
    { type: 'cancel_event', event: 'E30' },
    { type: 'volunteer_absent', volunteer: 'V28' }
  );
  const data = normalize(x);
  assert.deepEqual(plans(data), plans(x));
  assert.deepEqual(normalize(data), data);
});
test('independent lower bound proves 28 events would be out of reach', () => {
  const r = end(demo),
    b = r.nextEvent;
  assert.equal(b.cause, 'budget');
  assert.equal(b.target, 28);
  assert.equal(b.minimum, 368850);
  assert.equal(b.gap, 18850);
  assert.equal(b.cheapest.length + r.completed, b.target);
  assert.equal(r.committed + b.cheapest.reduce((n, c) => n + c.cost, 0), b.minimum);
});

test('live review replay: restored funding returns the band without changing completed work', () => {
  const x = structuredClone(demo);
  x.updates.push({ type: 'set_budget', budget: 375000 });
  const r = end(x);
  assert.equal(r.retained, 28);
  assert.equal(r.completed, 14);
  assert.equal(r.totalSpend, 373750);
  assert.deepEqual(
    r.changes.map((c) => [c.eventId, c.type, c.costDelta]),
    [['E21', 'restored', 24000]]
  );
});
