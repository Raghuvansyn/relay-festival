'use strict';

// Use only individually eligible room/start choices from the same optimization
// problem. Reserve all shared resources directly so that a very large case
// does not have to materialize any LP rows, even for the backup planner.
function recover({ byEvent, objective, prev, protect, limits, cap, incumbent }) {
  const weights = new Map(objective);
  const score = (plan) => plan.reduce((total, c) => total + weights.get(c.name), 0);
  let best = incumbent ?? [],
    bestScore = score(best);
  const groups = [];
  for (const options of byEvent.values()) {
    if (!options.length) continue;
    const e = options[0].event;
    const better = (a, b) => weights.get(b.name) - weights.get(a.name);
    const cheap = [...options].sort((a, b) => a.cost - b.cost || better(a, b));
    groups.push({
      id: e.id,
      priority: e.priority,
      count: options.length,
      effort: e.staff * e.duration,
      price: cheap[0].cost,
      cheap,
      preferred: [...options].sort(better),
      old: prev.get(e.id),
    });
  }
  const priority = (a, b) => b.priority - a.priority;
  const orders = [
    (a, b) => Number(!!b.old?.slot) - Number(!!a.old?.slot) || a.count - b.count || priority(a, b),
    (a, b) => a.price - b.price || priority(a, b),
    (a, b) => a.count - b.count || priority(a, b),
    (a, b) => a.effort - b.effort || a.price - b.price || priority(a, b),
    (a, b) => priority(a, b) || a.count - b.count,
  ];
  for (const order of orders) {
    const placed = [];
    let funds = cap;
    const available = new Map();
    for (const [s, limit] of limits)
      available.set(s, {
        ...limit,
        rooms: new Set(),
        speakers: new Set(),
        groups: new Set(),
        used: new Map(),
      });
    const queue = [...groups].sort(
      (a, b) => Number(b.id === protect) - Number(a.id === protect) || order(a, b)
    );
    for (const g of queue) {
      const blocked = new Set();
      for (const c of order === orders[1] ? g.cheap : g.preferred) {
        if (c.cost > funds || blocked.has(c.slot)) continue;
        const e = c.event,
          span = c.slots.map((s) => available.get(s));
        if (
          span.some(
            (r) =>
              r.rooms.has(c.venue) ||
              r.speakers.has(e.speaker) ||
              r.groups.has(e.group) ||
              r.staff < e.staff ||
              r.crowd < e.attendance
          )
        )
          continue;
        const crew = [];
        if (e.duration > 1 && e.staff) {
          let need = e.staff;
          for (const team of c.teams) {
            const n = Math.min(need, ...span.map((r) => team.ids.length - (r.used.get(team) ?? 0)));
            if (n) crew.push([team, n]);
            need -= n;
            if (!need) break;
          }
          if (need) {
            blocked.add(c.slot);
            continue;
          }
        }
        for (const r of span) {
          r.rooms.add(c.venue);
          if (e.speaker) r.speakers.add(e.speaker);
          if (e.group) r.groups.add(e.group);
          r.staff -= e.staff;
          r.crowd -= e.attendance;
          for (const [team, n] of crew) r.used.set(team, (r.used.get(team) ?? 0) + n);
        }
        funds -= c.cost;
        placed.push({ ...c, crew });
        break;
      }
    }
    const value = score(placed);
    if (value > bestScore) {
      best = placed;
      bestScore = value;
    }
  }
  return { chosen: best, source: best === incumbent ? 'solver' : 'fallback' };
}
module.exports = { recover };
