'use strict';
// This exhaustive reference is intentionally independent of the production input,
// state-update, model, staff-assignment and audit functions.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('../lib/engine');

function choose(ids, n) {
  if (n === 0) return [[]];
  if (n > ids.length) return [];
  const [id, ...rest] = ids;
  return [...choose(rest, n - 1).map((group) => [id, ...group]), ...choose(rest, n)];
}
function optimum(x, previous, step) {
  const locked = previous?.schedule.filter((r) => r.slot === 'A') ?? [];
  const paid = locked.reduce((n, r) => n + r.cost, 0);
  const stages = step === 0 ? ['A', 'B', 'C'] : ['B', 'C'];
  const rooms = x.venues.filter((v) => step < 2 || v.id !== '1');
  const people = x.volunteers.filter((v) => step < 3 || v.id !== '2');
  const budget = step === 4 ? Math.floor(x.budget * 0.7) : x.budget;
  const variants = [];
  for (const e of x.events) {
    if (locked.some((r) => r.eventId === e.id) || (step >= 1 && e.speaker === 'S')) continue;
    const choices = [];
    for (const s of e.allowedSlots) {
      if (!stages.includes(s)) continue;
      const t = stages.indexOf(s),
        span = stages.slice(t, t + e.duration);
      if (span.length < e.duration) continue;
      const crew = choose(
        people.filter((v) => span.every((b) => v.slots.includes(b))).map((v) => v.id),
        e.staff
      );
      for (const room of rooms) {
        if (
          room.capacity < e.attendance ||
          !e.allowedVenues.includes(room.id) ||
          !span.every((b) => room.slots.includes(b))
        )
          continue;
        for (const team of crew)
          choices.push({ room: room.id, span, e, team, price: e.cost + room.cost * e.duration });
      }
    }
    variants.push(choices);
  }
  let leaves = 0,
    best = [-1, -1];
  function walk(i, placed, spent, p) {
    if (i === variants.length) {
      leaves++;
      const count = placed.length + locked.length;
      if (count > best[0] || (count === best[0] && p > best[1])) best = [count, p];
      return;
    }
    walk(i + 1, placed, spent, p);
    for (const a of variants[i]) {
      if (spent + a.price > budget) continue;
      const conflict = a.span.some((s) => {
        const sameTime = placed.filter((b) => b.span.includes(s));
        return (
          sameTime.reduce((n, b) => n + b.e.attendance, a.e.attendance) > x.attendees ||
          sameTime.some(
            (b) =>
              a.room === b.room ||
              a.team.some((person) => b.team.includes(person)) ||
              (a.e.group && a.e.group === b.e.group) ||
              (a.e.speaker && a.e.speaker === b.e.speaker)
          )
        );
      });
      if (!conflict) walk(i + 1, [...placed, a], spent + a.price, p + a.e.priority);
    }
  }
  walk(
    0,
    [],
    paid,
    locked.reduce((n, r) => n + r.priority, 0)
  );
  return { best, leaves };
}
function packet(seed) {
  let next = seed;
  function roll(bound) {
    next = (Math.imul(1664525, next) + 1013904223) >>> 0;
    return Math.floor((next / 2 ** 32) * bound);
  }
  const slots = ['A', 'B', 'C'];
  const rows = (count, f) => Array.from({ length: count }, (_, i) => ({ id: String(i), ...f(i) }));
  return {
    budget: 240 + roll(80),
    attendees: 12 + roll(16),
    slots,
    venues: rows(3, (i) => ({
      capacity: 10 + roll(15),
      cost: 4 + roll(13),
      slots: i === 0 ? slots : slots.filter((s) => s !== 'A' && roll(6) > 0),
    })),
    volunteers: rows(4, (i) => ({ slots: i === 0 ? slots : slots.filter(() => roll(4) > 0) })),
    events: rows(5, (i) => {
      const long = i === 1 || (i > 1 && roll(4) === 0);
      return {
        slot: i === 0 ? 'A' : 'B',
        duration: long ? 2 : 1,
        staff: 1 + roll(2),
        priority: 1 + roll(5),
        attendance: 5 + roll(12),
        allowedSlots: i === 0 ? ['A'] : long ? ['B'] : ['B', 'C'],
        allowedVenues: roll(4) === 0 ? ['1', '2'] : ['0', '1', '2'],
        speaker: i === 4 ? 'S' : roll(6) === 0 ? 'S' : null,
        group: roll(3) === 0 ? 'G' : null,
        cost: 15 + roll(48),
      };
    }),
    updates: [
      { type: 'speaker_cancel', speaker: 'S', afterSlot: 'A' },
      { type: 'close_venue', venue: '1' },
      { type: 'volunteer_absent', volunteer: '2' },
      { type: 'budget_cut', percent: 30 },
    ],
  };
}
test('100 unseen mixed-duration festivals match exhaustive named-crew search over 500 stages', async (t) => {
  const h = await require('highs')();
  let leaves = 0,
    checks = 0;
  for (let i = 1; i <= 100; i++) {
    const x = packet(i * 47297);
    const rs = run(x, h).snapshots;
    for (let j = 0; j < rs.length; j++) {
      const q = optimum(x, rs[j - 1], j);
      assert.deepEqual([rs[j].retained, rs[j].priorityKept], q.best, 'seed ' + i + ' stage ' + j);
      assert.ok(rs[j].audit.passed);
      checks++;
      leaves += q.leaves;
    }
  }
  assert.equal(checks, 500);
  t.diagnostic(JSON.stringify({ checks, leaves }));
});
