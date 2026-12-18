'use strict';
const { recover } = require('./recovery');
const { InputError } = require('./input');
const sum = (list, f) => list.reduce((n, e) => n + f(e), 0);
const includesAll = (list, wanted) => wanted.every((s) => list.includes(s));
const same = (a, b) => a?.slot === b?.slot && a?.venue === b?.venue;
function reserve(locks, slots) {
  const busy = new Map(
    slots.map((s) => [
      s,
      { venues: new Set(), people: new Set(), speakers: new Set(), groups: new Set(), crowd: 0 },
    ])
  );
  for (const a of locks)
    for (const s of a.slots) {
      const q = busy.get(s);
      q.venues.add(a.venue);
      q.crowd += a.attendance;
      for (const id of a.staffing) q.people.add(id);
      if (a.speaker) q.speakers.add(a.speaker);
      if (a.group) q.groups.add(a.group);
    }
  return busy;
}
// Binary placement variables. Long events also select one continuous crew.
// For one-block events interchangeable staff can be matched exactly afterwards.
function schedule(state, prior, highs, seconds) {
  const { events, slots, venues, volunteers, budget, cursor, cancelled, attendees } = state;
  const prev = new Map((prior?.schedule ?? []).map((a) => [a.eventId, a]));
  const frozen = new Map();
  for (const a of prev.values()) {
    if (!a.slot || slots.indexOf(a.slot) >= cursor) continue;
    const finished = slots.indexOf(a.slot) + a.slots.length <= cursor;
    if (!finished) {
      const room = venues.find((v) => v.id === a.venue);
      if (
        !includesAll(room.slots, a.slots) ||
        a.staffing.some((id) => !includesAll(volunteers.find((v) => v.id === id).slots, a.slots)) ||
        cancelled.includes(a.eventId)
      )
        throw new InputError(
          'Update interrupts ' +
            a.eventId +
            '. Split a running session into blocks before changing its resources.'
        );
    }
    frozen.set(a.eventId, { ...a, status: finished ? 'completed' : 'in_progress', locked: true });
  }
  const spent = sum([...frozen.values()], (a) => a.cost),
    cap = budget - spent;
  const busy = reserve(frozen.values(), slots);
  const free = new Map(
    slots.map((s) => [
      s,
      volunteers.filter((v) => v.slots.includes(s) && !busy.get(s).people.has(v.id)).map((v) => v.id),
    ])
  );
  const choices = [],
    byEvent = new Map(),
    vars = [],
    objective = [],
    rows = new Map(),
    eqs = [];
  function add(kind, k1, k2, limit, v, c = 1) {
    if (!c) return;
    const key = JSON.stringify([kind, k1, k2]);
    if (!rows.has(key)) rows.set(key, { terms: [], limit });
    rows.get(key).terms.push([v, c]);
  }
  const countWeight = 1 + sum(events, (e) => e.priority);
  const selected = new Map(frozen);
  function variable() {
    if (vars.length >= 18000)
      throw new InputError('Too many choices. Narrow allowedSlots or allowedVenues.');
    const id = 'x' + vars.length;
    vars.push(id);
    return id;
  }
  for (const e of events) {
    const options = [];
    byEvent.set(e.id, options);
    if (frozen.has(e.id) || cancelled.includes(e.id) || cap < 0) continue;
    const old = prev.get(e.id);
    for (const slot of e.allowedSlots) {
      const t = slots.indexOf(slot),
        span = slots.slice(t, t + e.duration);
      if (
        t < cursor ||
        span.length !== e.duration ||
        span.some((s) => {
          const b = busy.get(s);
          return (
            b.crowd + e.attendance > attendees ||
            free.get(s).length < e.staff ||
            b.speakers.has(e.speaker) ||
            b.groups.has(e.group)
          );
        })
      )
        continue;
      const crew =
        e.duration > 1 && e.staff
          ? free.get(slot).filter((id) => span.every((s) => free.get(s).includes(id)))
          : [];
      if (e.duration > 1 && crew.length < e.staff) continue;
      const alternatives = [];
      for (const v of venues) {
        if (
          !e.allowedVenues.includes(v.id) ||
          v.capacity < e.attendance ||
          !includesAll(v.slots, span) ||
          span.some((s) => busy.get(s).venues.has(v.id))
        )
          continue;
        const cost = e.cost + v.cost * e.duration;
        if (cost > cap) continue;
        const name = variable(),
          target = old?.slot ? old : e;
        const move =
          (slot !== target.slot ? 0.26 : 0) + (target.venue && v.id !== target.venue ? 0.13 : 0);
        const penalty =
          (0.43 * cost) / Math.max(1, cap) +
          0.11 * (1 - e.attendance / v.capacity) +
          move +
          (0.04 * Math.abs(t - slots.indexOf(e.slot))) / slots.length;
        // Total penalties across any schedule are strictly less than a single priority unit.
        objective.push([
          name,
          Math.round(
            ((countWeight +
              e.priority +
              (state.protect === e.id ? countWeight * (events.length + 1) : 0)) *
              events.length -
              penalty) *
              10000
          ),
        ]);
        const c = { event: e, slot, slots: span, venue: v.id, cost, name, staffing: [], crewVars: [] };
        choices.push(c);
        options.push(c);
        alternatives.push(c);
        add('event', e.id, 0, 1, name);
        add('money', 0, 0, cap, name, cost);
        for (const s of span) {
          add('room', s, v.id, 1, name);
          add('staff', s, 0, free.get(s).length, name, e.staff);
          add('attendance', s, 0, attendees - busy.get(s).crowd, name, e.attendance);
          if (e.speaker) add('speaker', s, e.speaker, 1, name);
          if (e.group) add('group', s, e.group, 1, name);
        }
      }
      if (alternatives.length && crew.length) {
        const crewVars = crew.map((id) => {
          const y = variable();
          for (const s of span) add('person', s, id, 1, y);
          return [id, y];
        });
        for (const c of alternatives) c.crewVars = crewVars;
        eqs.push([...crewVars.map(([, y]) => [y, 1]), ...alternatives.map((c) => [c.name, -e.staff])]);
      }
    }
  }
  let status = 'Optimal',
    source = choices.length ? 'solver' : 'fixed';
  if (choices.length) {
    const expression = (terms) =>
      terms.map(([v, c]) => (c < 0 ? ' - ' : ' + ') + Math.abs(c) + ' ' + v).join('');
    const lp = ['Maximize', ' obj:' + expression(objective), 'Subject To'];
    let i = 0;
    for (const { terms, limit } of rows.values())
      lp.push(' c' + i++ + ':' + expression(terms) + ' <= ' + limit);
    for (const eq of eqs) lp.push(' c' + i++ + ':' + expression(eq) + ' = 0');
    lp.push('Binary', vars.join(' '), 'End', '');
    const out = highs.solve(lp.join('\n'), {
      output_flag: false,
      mip_rel_gap: 0,
      mip_abs_gap: 0,
      time_limit: seconds,
      random_seed: 7,
    });
    status = out.Status;
    if (!['Optimal', 'Time limit reached', 'Time limit'].includes(status))
      throw new Error('Solver stopped: ' + status);
    let active = (v) => (out.Columns?.[v]?.Primal ?? 0) > 0.5;
    if (status !== 'Optimal') {
      const result = recover({ choices, objective, rows, eqs, out, prev, protect: state.protect });
      active = (v) => result.selected.has(v);
      source = result.source;
    }
    const chosen = choices.filter((c) => active(c.name));
    const assigned = new Map(slots.map((s) => [s, new Set()]));
    for (const c of chosen)
      for (const [id, y] of c.crewVars)
        if (active(y)) {
          c.staffing.push(id);
          for (const s of c.slots) assigned.get(s).add(id);
        }
    // Give returning crews first refusal, then balance the remaining shifts.
    const loads = new Map(volunteers.map((v) => [v.id, 0]));
    for (const a of [...frozen.values(), ...chosen])
      for (const id of a.staffing) loads.set(id, loads.get(id) + a.slots.length);
    const single = chosen
      .filter((c) => c.slots.length === 1)
      .sort((a, b) => slots.indexOf(a.slot) - slots.indexOf(b.slot));
    for (const c of single) {
      const p = prev.get(c.event.id);
      if (c.slot === p?.slot)
        for (const id of p.staffing)
          if (free.get(c.slot).includes(id) && !assigned.get(c.slot).has(id)) {
            c.staffing.push(id);
            assigned.get(c.slot).add(id);
            loads.set(id, loads.get(id) + 1);
          }
    }
    for (const c of single) {
      const available = free
        .get(c.slot)
        .filter((id) => !assigned.get(c.slot).has(id))
        .sort((a, b) => loads.get(a) - loads.get(b));
      for (const id of available.slice(0, c.event.staff - c.staffing.length)) {
        c.staffing.push(id);
        assigned.get(c.slot).add(id);
        loads.set(id, loads.get(id) + 1);
      }
    }
    for (const c of chosen) selected.set(c.event.id, c);
  }
  const plan = events.map((e) => {
    if (frozen.has(e.id)) return frozen.get(e.id);
    const c = selected.get(e.id);
    return {
      eventId: e.id,
      name: e.name,
      attendance: e.attendance,
      priority: e.priority,
      staffRequired: e.staff,
      speaker: e.speaker,
      group: e.group,
      slot: c?.slot ?? null,
      slots: c?.slots ?? [],
      venue: c?.venue ?? null,
      staffing: c?.staffing ?? [],
      cost: c?.cost ?? 0,
      status: c ? 'scheduled' : 'cancelled',
      locked: false,
    };
  });
  return { plan, status: cap < 0 ? 'Budget shortfall' : status, spent, byEvent, prev, free, source };
}
module.exports = { schedule, same, sum };
