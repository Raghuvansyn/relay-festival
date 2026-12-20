'use strict';
const { normalize, applyUpdate, InputError } = require('./input');
const { schedule, same, sum } = require('./solve');
const { budgetBound } = require('./bound');
const { audit } = require('./audit');
const money = (n) => '₹' + n.toLocaleString('en-IN');
function explain(e, old, row, state, result, report) {
  const { slots, venues, cursor, budget, cancelled } = state;
  const v = venues.find((r) => r.id === old.venue),
    start = slots.indexOf(old.slot);
  const span = slots.slice(start, start + e.duration);
  if (cancelled.includes(e.id))
    return 'Organizer withdrew this session or its speaker. Its slot, room and crew are released.';
  if (row.locked) return 'Already started. Time, venue, crew and cost are locked.';
  if (result.spent > budget)
    return 'Committed costs alone exceed the budget. Future allocations are suspended.';
  if (!row.slot) {
    const open = venues.filter((r) => e.allowedVenues.includes(r.id) && r.capacity >= e.attendance);
    if (!open.length) return 'No permitted venue has ' + e.attendance + ' seats.';
    const starts = e.allowedSlots
      .map((s) => slots.indexOf(s))
      .filter((t) => t >= cursor && t + e.duration <= slots.length);
    if (!starts.length) return 'All permitted start times have passed or end too late.';
    const fits = starts.flatMap((t) =>
      open.filter((r) => slots.slice(t, t + e.duration).every((s) => r.slots.includes(s)))
    );
    if (!fits.length)
      return 'No open room fits ' + e.attendance + ' people in the permitted time window.';
    const min = e.cost + Math.min(...fits.map((r) => r.cost)) * e.duration;
    if (min > report.remainingFunds)
      return (
        'Minimum cost ' +
        money(min) +
        ' exceeds ' +
        money(report.remainingFunds) +
        ' left after retained events.'
      );
    if (!result.byEvent.get(e.id).length)
      return 'No valid combination of shifts, attendance and unlocked resources fits this session.';
    if (result.status === 'Model size limit')
      return 'The backup planner found no placement under the model size limit. A different assignment may still fit.';
    if (result.status !== 'Optimal')
      return 'No placement survived the time-limited search. A different assignment may still fit.';
    return 'This session cannot fit without moving, restaffing or dropping another event.';
  }
  if (!old.slot && state.protect === e.id)
    return 'The operator gave this event first choice for this step only. All constraints still apply.';
  if (!old.slot) return 'An opening in the revised schedule allows this session to return.';
  if (v && span.some((s) => !v.slots.includes(s)))
    return (
      v.name +
      ' is unavailable. The new room seats ' +
      venues.find((r) => r.id === row.venue).capacity +
      ' for ' +
      e.attendance +
      ' guests.'
    );
  if (v && v.capacity < e.attendance)
    return v.name + ' seats ' + v.capacity + '. This event needs ' + e.attendance + ' seats.';
  if (
    old.staffing?.some((id) =>
      span.some((s) => !state.volunteers.find((v) => v.id === id)?.slots.includes(s))
    )
  )
    return 'A volunteer is unavailable. Reassigned the crew to maintain required coverage.';
  if (same(old, row)) return 'Crew rebalanced to maintain coverage across the shift.';
  if (v && row.cost < e.cost + v.cost * e.duration)
    return (
      'This room fits the audience and saves ' +
      money(e.cost + v.cost * e.duration - row.cost) +
      ' compared with ' +
      v.name +
      '.'
    );
  if (
    report.schedule.some(
      (a) => a.eventId !== e.id && a.venue === old.venue && a.slots.some((s) => span.includes(s))
    )
  )
    return 'Another retained event needs the original room in this block.';
  return 'Rebalanced available space, shifts and timing to keep sessions running.';
}
function run(input, highs, options = {}) {
  const data = normalize(input);
  const { updates, ...base } = data;
  let state = { ...base, cancelled: [], cursor: 0 };
  const snapshots = [];
  const seconds = options.seconds ?? Math.min(2.5, 12 / (updates.length + 1));
  for (const update of [null, ...updates]) {
    if (update) state = applyUpdate(state, update);
    // The UI passes only its own already rendered prefix when adding an incident.
    // Preserve each decision exactly, even after a time-limited solve. Imported
    // JSON and the Node endpoint always recompute from the raw scenario.
    if (options.prefix && snapshots.length < options.prefix.length) {
      const prior = snapshots.at(-1);
      const saved = options.prefix[snapshots.length];
      const check = audit(state, saved, prior);
      if (
        saved.step !== snapshots.length ||
        saved.afterSlot !== (update?.afterSlot ?? null) ||
        !saved.audit ||
        JSON.stringify(check) !== JSON.stringify(saved.audit)
      )
        throw new InputError('Previous plan no longer matches this scenario. Reopen the input.');
      snapshots.push(saved);
      continue;
    }
    const prior = snapshots.at(-1),
      result = schedule(state, prior, highs, seconds),
      plan = result.plan;
    const live = plan.filter((a) => a.slot),
      totalSpend = sum(live, (a) => a.cost);
    const report = {
      step: snapshots.length,
      label: update?.label ?? 'Initial plan',
      afterSlot: update?.afterSlot ?? null,
      solverStatus: result.status,
      planSource: result.source,
      budget: state.budget,
      totalSpend,
      remainingFunds: state.budget - totalSpend,
      committed: result.spent,
      retained: live.length,
      completed: live.filter((a) => a.status === 'completed').length,
      priorityKept: sum(live, (a) => a.priority),
      schedule: plan,
      changes: [],
      shifts: state.slots.map((slot) => {
        const active = live.filter((a) => a.slots.includes(slot));
        const assigned = new Set(active.flatMap((a) => a.staffing));
        const on = state.volunteers.filter((v) => v.slots.includes(slot)).map((v) => v.id);
        return {
          slot,
          attendance: sum(active, (a) => a.attendance),
          assigned: assigned.size,
          available: on.length,
          unassigned: on.filter((id) => !assigned.has(id)),
        };
      }),
    };
    const protectedEvent = state.protect && live.find((a) => a.eventId === state.protect);
    if (state.protect) report.protection = { eventId: state.protect, achieved: !!protectedEvent };
    for (const [i, e] of state.events.entries()) {
      const row = plan[i],
        old = result.prev.get(e.id) ?? e;
      // An unchanged cancellation can have a new cause after a later update.
      if (!row.slot) {
        // Describe the actual override and resource conflict. A protection
        // request can reduce both event count and priority.
        let context = '';
        if (
          prior?.protection?.achieved &&
          prior.protection.eventId === e.id &&
          state.protect !== e.id
        )
          context = 'Protection ended after the previous step. ';
        if (prior && old.slot && protectedEvent && !protectedEvent.locked) {
          const overlap =
            old.venue === protectedEvent.venue &&
            old.slots.find((s) => protectedEvent.slots.includes(s));
          context += protectedEvent.name + ' had first choice for this step';
          if (overlap) context += ' and now uses the same room at ' + overlap;
          context += '. ';
        }
        row.reason = context + explain(e, old, row, state, result, report);
      }
      const type = !row.slot
        ? 'cancelled'
        : !old.slot
          ? 'restored'
          : !same(old, row) && (prior || e.venue || old.slot !== row.slot)
            ? 'moved'
            : 'restaffed';
      if (
        prior
          ? !same(old, row) || old.staffing.join('\0') !== row.staffing.join('\0')
          : !row.slot || row.slot !== e.slot || (e.venue && row.venue !== e.venue)
      ) {
        report.changes.push({
          eventId: e.id,
          type,
          from: { slot: old.slot, venue: old.venue },
          to: { slot: row.slot, venue: row.venue },
          costDelta: row.cost - (prior ? old.cost : 0),
          reason: row.reason ?? explain(e, old, row, state, result, report),
        });
      }
    }
    report.impact = {
      retainedDelta: report.retained - (prior?.retained ?? 0),
      spendDelta: totalSpend - (prior?.totalSpend ?? 0),
      budgetDelta: state.budget - (prior?.budget ?? state.budget),
      moves: report.changes.filter((c) => c.type === 'moved').length,
      cancellations: report.changes.filter((c) => c.type === 'cancelled').length,
    };
    report.audit = audit(state, report, prior);
    report.nextEvent = budgetBound(state, report);
    if (report.audit.violations.some((v) => v !== 'Committed costs exceed the revised budget'))
      throw new Error('Schedule audit failed: ' + report.audit.violations.join(', '));
    snapshots.push(report);
  }
  return { name: state.name, caseId: input.caseId ?? input.case_id ?? null, snapshots };
}
module.exports = { run, InputError };
