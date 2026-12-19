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
// Volunteers who are available in exactly the same remaining blocks can
// share one integer count. A member can be assigned later because each job
// uses a contiguous interval. Processing starts in order ensures that every
// earlier assignment overlapping the new interval is busy at its first slot.
function shiftTeams(volunteers, slots, cursor, busy) {
  const groups = new Map();
  for (const v of volunteers) {
    const available = slots
      .slice(cursor)
      .filter((s) => v.slots.includes(s) && !busy.get(s).people.has(v.id));
    if (available.length < 2) continue;
    const key = JSON.stringify(available);
    if (!groups.has(key)) groups.set(key, { slots: available, ids: [], index: groups.size });
    groups.get(key).ids.push(v.id);
  }
  return [...groups.values()].sort((a, b) => a.slots.length - b.slots.length);
}

// Keep the browser's memory bounded. Count both variables and coefficients
// before allocating the constraint matrix. Even on the backup path, every
// eligible placement remains available for comparison.
function optimize({ starts, choices, objective, limits, cap, highs, seconds }) {
  let variables = choices.length,
    terms = 0;
  for (const { alternatives, teams, span, event } of starts) {
    variables += teams.length;
    terms +=
      alternatives.length *
      (2 + span.length * (3 + Number(!!event.speaker) + Number(!!event.group)));
    if (teams.length) terms += teams.length * (span.length + 1) + alternatives.length;
  }
  if (variables > 18000 || terms > 200000) return { status: 'Model size limit', incumbent: null };
  const rows = new Map(),
    eqs = [],
    integers = [];
  function add(kind, k1, k2, limit, v, c = 1) {
    if (!c) return;
    const key = JSON.stringify([kind, k1, k2]);
    if (!rows.has(key)) rows.set(key, { terms: [], limit });
    rows.get(key).terms.push([v, c]);
  }
  for (const { alternatives, teams, span, event: e } of starts) {
    for (const { name, cost, venue } of alternatives) {
      add('event', e.id, 0, 1, name);
      add('money', 0, 0, cap, name, cost);
      for (const s of span) {
        add('room', s, venue, 1, name);
        add('staff', s, 0, limits.get(s).staff, name, e.staff);
        add('attendance', s, 0, limits.get(s).crowd, name, e.attendance);
        if (e.speaker) add('speaker', s, e.speaker, 1, name);
        if (e.group) add('group', s, e.group, 1, name);
      }
    }
    if (!teams.length) continue;
    const crewVars = teams.map((team) => {
      const y = 'y' + integers.length;
      integers.push(y);
      for (const s of span) add('team', s, team.index, team.ids.length, y);
      return [team, y];
    });
    for (const c of alternatives) c.crewVars = crewVars;
    eqs.push([...crewVars.map(([, y]) => [y, 1]), ...alternatives.map((c) => [c.name, -e.staff])]);
  }
  const expression = (terms) =>
    terms.map(([v, c]) => (c < 0 ? ' - ' : ' + ') + Math.abs(c) + ' ' + v).join('');
  const lp = ['Maximize', ' obj:' + expression(objective), 'Subject To'];
  let i = 0;
  for (const { terms, limit } of rows.values())
    lp.push(' c' + i++ + ':' + expression(terms) + ' <= ' + limit);
  for (const eq of eqs) lp.push(' c' + i++ + ':' + expression(eq) + ' = 0');
  lp.push('Binary', choices.map((c) => c.name).join(' '));
  if (integers.length) lp.push('General', integers.join(' '));
  lp.push('End', '');
  const out = highs.solve(lp.join('\n'), {
    output_flag: false,
    mip_rel_gap: 0,
    mip_abs_gap: 0,
    time_limit: seconds,
    random_seed: 7,
  });
  const status = out.Status;
  if (!['Optimal', 'Time limit reached', 'Time limit'].includes(status))
    throw new Error('Solver stopped: ' + status);

  // A timeout can leave partial, infeasible or fractional values. Never
  // interpret one of those as a usable allocation.
  const value = (name) => out.Columns?.[name]?.Primal;
  const integer = (name) => Math.round(value(name));
  const valid = (name, max) =>
    Number.isFinite(value(name)) &&
    Math.abs(value(name) - integer(name)) <= 1e-6 &&
    integer(name) >= 0 &&
    integer(name) <= max;
  const lhs = (row) => sum(row, ([name, n]) => n * integer(name));
  if (
    !choices.every((c) => valid(c.name, 1)) ||
    !integers.every((y) => valid(y, Infinity)) ||
    ![...rows.values()].every((r) => lhs(r.terms) <= r.limit) ||
    !eqs.every((eq) => lhs(eq) === 0)
  ) {
    if (status === 'Optimal') throw new Error('Solver returned an invalid assignment');
    return { status, incumbent: null };
  }
  const incumbent = choices
    .filter((c) => integer(c.name))
    .map((c) => ({
      ...c,
      crew: c.crewVars.map(([team, y]) => [team, integer(y)]).filter(([, n]) => n),
    }));
  return { status, incumbent };
}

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
      volunteers
        .filter((v) => v.slots.includes(s) && !busy.get(s).people.has(v.id))
        .map((v) => v.id),
    ])
  );
  const choices = [],
    byEvent = new Map(),
    objective = [],
    starts = [];
  const limits = new Map(
    slots.map((s) => [s, { staff: free.get(s).length, crowd: attendees - busy.get(s).crowd }])
  );
  const teams = shiftTeams(volunteers, slots, cursor, busy);
  const countWeight = 1 + sum(events, (e) => e.priority);
  // Compare charges against the average funding available to one pending
  // event. Dividing by the whole festival budget made even large savings
  // count less than changing a preferred room on a full-size schedule.
  const pending = events.filter((e) => !frozen.has(e.id) && !cancelled.includes(e.id)).length;
  const selected = new Map(frozen);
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
      const eligible =
        e.duration > 1 && e.staff ? teams.filter((g) => includesAll(g.slots, span)) : [];
      if (e.duration > 1 && sum(eligible, (g) => g.ids.length) < e.staff) continue;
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
        const name = 'x' + choices.length,
          target = old?.slot ? old : e;
        const move =
          (slot !== target.slot ? 0.12 : 0) +
          (target.venue && v.id !== target.venue ? (old?.slot ? 0.075 : 0.06) : 0);
        const penalty =
          (0.65 * pending * cost) / Math.max(1, cap) +
          0.1 * (1 - e.attendance / v.capacity) +
          move +
          (0.02 * Math.abs(t - slots.indexOf(e.slot))) / slots.length;
        // Across a feasible plan, charges sum to at most cap. The total
        // penalty is at most 0.965 * pending, below one scaled priority unit.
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
        const c = {
          event: e,
          slot,
          slots: span,
          venue: v.id,
          cost,
          name,
          staffing: [],
          crewVars: [],
          teams: eligible,
        };
        choices.push(c);
        options.push(c);
        alternatives.push(c);
      }
      if (alternatives.length) starts.push({ alternatives, teams: eligible, span, event: e });
    }
  }
  let status = 'Optimal',
    source = 'fixed';
  if (choices.length) {
    const result = optimize({ starts, choices, objective, limits, cap, highs, seconds });
    status = result.status;
    const { chosen, source: used } =
      status === 'Optimal'
        ? { chosen: result.incumbent, source: 'solver' }
        : recover({
            byEvent,
            objective,
            prev,
            protect: state.protect,
            limits,
            cap,
            incumbent: result.incumbent,
          });
    source = used;
    const assigned = new Map(slots.map((s) => [s, new Set()]));
    const loads = new Map(volunteers.map((v) => [v.id, 0]));
    for (const a of frozen.values())
      for (const id of a.staffing) loads.set(id, loads.get(id) + a.slots.length);
    const long = chosen
      .filter((c) => c.slots.length > 1)
      .sort((a, b) => slots.indexOf(a.slot) - slots.indexOf(b.slot));
    for (const c of long) {
      const prior = prev.get(c.event.id);
      const returning = new Set(prior?.slot === c.slot ? prior.staffing : []);
      for (const [team, n] of c.crew) {
        const people = team.ids
          .filter((id) => !assigned.get(c.slot).has(id))
          .sort(
            (a, b) =>
              Number(returning.has(b)) - Number(returning.has(a)) || loads.get(a) - loads.get(b)
          );
        for (const id of people.slice(0, n)) {
          c.staffing.push(id);
          for (const s of c.slots) assigned.get(s).add(id);
          loads.set(id, loads.get(id) + c.slots.length);
        }
      }
    }
    // Single-block sessions can use any remaining people at their start.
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
  return {
    plan,
    status: cap < 0 ? 'Budget shortfall' : status,
    spent,
    byEvent,
    prev,
    free,
    source,
  };
}
module.exports = { schedule, same, sum };
