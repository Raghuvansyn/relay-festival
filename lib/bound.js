'use strict';
// A lower bound independent of the solver. Let each future event use its
// cheapest fitting room, even if that room is also given to another event.
// Dropping conflicts, workload limits and crew requirements can only help.
function budgetBound(state, report) {
  const locked = new Set(report.schedule.filter((a) => a.locked).map((a) => a.eventId));
  const prices = [];
  for (const e of state.events) {
    if (locked.has(e.id) || state.cancelled.includes(e.id)) continue;
    let price = Infinity;
    for (const slot of e.allowedSlots) {
      const i = state.slots.indexOf(slot),
        span = state.slots.slice(i, i + e.duration);
      if (i < state.cursor || span.length !== e.duration) continue;
      for (const v of state.venues) {
        if (
          v.capacity >= e.attendance &&
          e.allowedVenues.includes(v.id) &&
          span.every((s) => v.slots.includes(s))
        )
          price = Math.min(price, e.cost + e.duration * v.cost);
      }
    }
    if (Number.isFinite(price)) prices.push({ eventId: e.id, cost: price });
  }
  prices.sort((a, b) => a.cost - b.cost);
  const target = report.retained + 1,
    n = target - locked.size;
  if (n > prices.length)
    return { target, minimum: null, cause: 'inventory', upperLimit: prices.length + locked.size };
  const cheapest = prices.slice(0, n),
    minimum = cheapest.reduce((s, r) => s + r.cost, report.committed);
  return {
    target,
    minimum,
    cheapest,
    cause: minimum > state.budget ? 'budget' : 'undetermined',
    gap: Math.max(0, minimum - state.budget),
  };
}
module.exports = { budgetBound };
