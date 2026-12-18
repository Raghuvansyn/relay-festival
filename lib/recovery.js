'use strict';

// A time limit can leave a fractional relaxation, a weak incumbent, or no solution.
// Reuse the integer model's actual constraints, including continuity of long crews.
// Never round a fractional allocation into a public schedule.
function recover({ choices, objective, rows, eqs, out, prev, protect }) {
  const weights = new Map(objective);
  const constraints = [...rows.values()];
  const uses = new Map();
  for (const [index, row] of constraints.entries()) {
    for (const [name, amount] of row.terms) {
      if (!uses.has(name)) uses.set(name, []);
      uses.get(name).push([index, amount]);
    }
  }
  const lhs = (terms, selected) =>
    terms.reduce((total, [id, n]) => total + (selected.has(id) ? n : 0), 0);
  const valid = (selected) =>
    constraints.every((r) => lhs(r.terms, selected) <= r.limit) &&
    eqs.every((eq) => lhs(eq, selected) === 0);
  const incumbent = new Set();
  let integral = true;
  for (const name of uses.keys()) {
    const value = out.Columns?.[name]?.Primal;
    if (!Number.isFinite(value) || Math.min(Math.abs(value), Math.abs(value - 1)) > 1e-6) {
      integral = false;
      break;
    }
    if (value > 0.5) incumbent.add(name);
  }
  let best = integral && valid(incumbent) ? incumbent : new Set();
  let score = lhs(objective, best),
    source = 'solver';
  const byId = new Map();
  for (const c of choices) {
    if (!byId.has(c.event.id)) byId.set(c.event.id, []);
    byId.get(c.event.id).push(c);
  }
  const groups = [...byId.values()].map((options) => {
    const e = options[0].event;
    const better = (a, b) => weights.get(b.name) - weights.get(a.name);
    const cheap = [...options].sort((a, b) => a.cost - b.cost || better(a, b));
    return {
      id: e.id,
      priority: e.priority,
      count: options.length,
      effort: e.staff * e.duration,
      price: cheap[0].cost,
      cheap,
      preferred: [...options].sort(better),
      old: prev.get(e.id),
    };
  });
  const priority = (a, b) => b.priority - a.priority;
  const orders = [
    (a, b) => Number(!!b.old?.slot) - Number(!!a.old?.slot) || a.count - b.count || priority(a, b),
    (a, b) => a.price - b.price || priority(a, b),
    (a, b) => a.count - b.count || priority(a, b),
    (a, b) => a.effort - b.effort || a.price - b.price || priority(a, b),
    (a, b) => priority(a, b) || a.count - b.count,
  ];
  for (const order of orders) {
    const placed = new Set(),
      remaining = constraints.map((r) => r.limit);
    const fits = (name) => uses.get(name).every(([i, n]) => remaining[i] >= n);
    const take = (name) => {
      for (const [i, n] of uses.get(name)) remaining[i] -= n;
      placed.add(name);
    };
    const queue = [...groups].sort(
      (a, b) => Number(b.id === protect) - Number(a.id === protect) || order(a, b)
    );
    for (const g of queue) {
      for (const c of order === orders[1] ? g.cheap : g.preferred) {
        if (!fits(c.name)) continue;
        const crew = [];
        if (c.crewVars.length) {
          for (const [, name] of c.crewVars) {
            if (fits(name)) crew.push(name);
            if (crew.length === c.event.staff) break;
          }
          if (crew.length < c.event.staff) continue;
        }
        take(c.name);
        crew.forEach(take);
        break;
      }
    }
    const value = lhs(objective, placed);
    if (value > score && valid(placed)) {
      best = placed;
      score = value;
      source = 'fallback';
    }
  }
  return { selected: best, source };
}
module.exports = { recover };
