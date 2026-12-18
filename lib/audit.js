'use strict';
// This checker consumes the published schedule. It never reads the LP or solver state.
function audit(data, report, previous) {
  const faults = [],
    { events, venues, slots, volunteers, cursor } = data,
    seen = new Set(),
    busy = new Set();
  const people = new Map(slots.map((s) => [s, new Set()])),
    crowd = new Map(slots.map((s) => [s, 0]));
  let spend = 0,
    sunk = 0,
    kept = 0,
    finished = 0,
    priority = 0;
  function ok(condition, reason) {
    if (!condition) faults.push(reason);
  }
  function book(k, s, id) {
    if (id == null) return;
    const key = JSON.stringify([k, s, id]);
    ok(!busy.has(key), k + ' ' + id + ' double-booked at ' + s);
    busy.add(key);
  }
  const diff = new Map();
  let moves = 0,
    cancellations = 0;
  for (const row of report.schedule) {
    const id = row.eventId,
      e = events.find((t) => t.id === id);
    ok(e && !seen.has(id), 'Unknown or repeated event ' + id);
    seen.add(id);
    if (!e) continue;
    const old = previous?.schedule.find((t) => t.eventId === id);
    const locked = !!old?.slot && slots.indexOf(old.slot) < cursor;
    const fields = (a) => JSON.stringify([a.slot, a.slots, a.venue, a.staffing, a.cost]);
    ok(row.locked === locked, id + ' incorrect lock');
    if (locked) ok(fields(row) === fields(old), id + ' changed after start');
    ok(
      row.attendance === e.attendance &&
        row.priority === e.priority &&
        row.staffRequired === e.staff &&
        row.speaker === e.speaker &&
        row.group === e.group,
      id + ' wrong requirements'
    );
    if (
      old
        ? fields(row) !== fields(old)
        : !row.slot || row.slot !== e.slot || (e.venue && e.venue !== row.venue)
    ) {
      const type =
        row.status === 'cancelled'
          ? 'cancelled'
          : old && !old.slot
            ? 'restored'
            : !old || old.slot !== row.slot || old.venue !== row.venue
              ? 'moved'
              : 'restaffed';
      diff.set(id, type);
      if (type === 'moved') moves++;
      if (type === 'cancelled') cancellations++;
    }
    if (row.status === 'cancelled') {
      ok(typeof row.reason === 'string' && row.reason.trim(), id + ' missing cancellation reason');
      ok(
        !row.slot &&
          !row.venue &&
          !row.slots.length &&
          !row.staffing.length &&
          row.cost === 0 &&
          !locked,
        id + ' cancelled but allocated'
      );
      continue;
    }
    kept++;
    priority += e.priority;
    const t = slots.indexOf(row.slot),
      span = slots.slice(t, t + e.duration),
      v = venues.find((a) => a.id === row.venue);
    ok(
      t >= 0 &&
        span.length === e.duration &&
        JSON.stringify(span) === JSON.stringify(row.slots) &&
        e.allowedSlots.includes(row.slot),
      id + ' invalid slot'
    );
    const expected = locked ? (t + e.duration <= cursor ? 'completed' : 'in_progress') : 'scheduled';
    ok(row.status === expected, id + ' wrong status');
    if (expected === 'completed') finished++;
    if (!locked) ok(t >= cursor && !data.cancelled.includes(id), id + ' cancelled or in the past');
    ok(
      v && e.allowedVenues.includes(v.id) && v.capacity >= e.attendance,
      id + ' invalid or undersized venue'
    );
    ok(row.staffing.length === e.staff, id + ' incorrect headcount');
    const charge = e.cost + (v?.cost ?? 0) * e.duration;
    spend += charge;
    if (locked) sunk += charge;
    ok(row.cost === charge, id + ' incorrect charge');
    for (const s of span) {
      book('room', s, row.venue);
      book('speaker', s, e.speaker);
      book('group', s, e.group);
      ok(v?.slots.includes(s), id + ' room closed at ' + s);
      crowd.set(s, crowd.get(s) + e.attendance);
      for (const person of row.staffing) {
        book('volunteer', s, person);
        people.get(s).add(person);
        ok(
          volunteers.some((v) => v.id === person && v.slots.includes(s)),
          person + ' off shift at ' + s
        );
      }
    }
  }
  for (const e of events) ok(seen.has(e.id), 'Missing event ' + e.id);
  ok(
    report.budget === data.budget &&
      spend === report.totalSpend &&
      sunk === report.committed &&
      data.budget - spend === report.remainingFunds,
    'Ledger mismatch'
  );
  if (sunk > data.budget) {
    ok(
      spend === sunk && report.schedule.every((r) => r.locked || r.status === 'cancelled'),
      'New allocation during budget shortfall'
    );
    faults.push('Committed costs exceed the revised budget');
  } else ok(spend <= data.budget, 'Plan exceeds the revised budget');
  ok(
    report.impact?.budgetDelta === data.budget - (previous?.budget ?? data.budget) &&
      report.impact?.spendDelta === spend - (previous?.totalSpend ?? 0) &&
      report.impact?.retainedDelta === kept - (previous?.retained ?? 0) &&
      report.impact?.moves === moves &&
      report.impact?.cancellations === cancellations,
    'Incorrect impact totals'
  );
  ok(
    report.retained === kept && report.completed === finished && report.priorityKept === priority,
    'Totals mismatch'
  );
  for (const s of slots) {
    ok(crowd.get(s) <= data.attendees, 'Crowd limit exceeded in ' + s);
    const spare = volunteers
      .filter((v) => v.slots.includes(s) && !people.get(s).has(v.id))
      .map((v) => v.id);
    const r = report.shifts.find((a) => a.slot === s);
    ok(
      r &&
        JSON.stringify(r.unassigned) === JSON.stringify(spare) &&
        r.assigned === people.get(s).size &&
        r.available === spare.length + people.get(s).size &&
        r.attendance === crowd.get(s),
      'Shift mismatch ' + s
    );
  }
  ok(report.shifts.length === slots.length, 'Wrong number of shifts');
  for (const log of report.changes) {
    const a = report.schedule.find((x) => x.eventId === log.eventId),
      b = previous?.schedule.find((x) => x.eventId === log.eventId);
    const ref = events.find((x) => x.id === log.eventId);
    ok(
      diff.has(log.eventId) &&
        log.type === diff.get(log.eventId) &&
        diff.delete(log.eventId) &&
        (a?.status !== 'cancelled' || log.reason === a?.reason) &&
        log.reason &&
        log.to.slot === a?.slot &&
        log.to.venue === a?.venue &&
        log.from.slot === (b ? b.slot : ref?.slot) &&
        log.from.venue === (b ? b.venue : ref?.venue) &&
        log.costDelta === a?.cost - (b?.cost ?? 0),
      'Bad change for ' + log.eventId
    );
  }
  ok(diff.size === 0, 'Missing change records');
  if (previous)
    ok(
      report.changes.reduce((n, c) => n + c.costDelta, 0) === spend - previous.totalSpend,
      'Change ledger does not reconcile'
    );
  return {
    passed: !faults.length,
    violations: faults,
    eventsChecked: events.length,
    shiftsChecked: slots.length,
  };
}
module.exports = { audit };
