'use strict';
class InputError extends Error {}
function check(ok, msg) {
  if (!ok) throw new InputError(msg);
}
function list(x, name, max, min = 1) {
  check(
    Array.isArray(x) && x.length >= min && x.length <= max,
    name + ' must contain ' + min + '–' + max + ' items'
  );
  return x;
}
function integer(n, name, min = 0, max = 1e8) {
  check(
    Number.isSafeInteger(n) && n >= min && n <= max,
    name + ' must be an integer from ' + min + ' to ' + max
  );
  return n;
}
function label(x, name) {
  check(
    typeof x === 'string' && x.trim() && x.length <= 120 && !/[\u0000-\u001f]/.test(x),
    name + ' must be a short, non-empty string'
  );
  return x.trim();
}
function key(x, name) {
  check(['number', 'string'].includes(typeof x), name + ' must be an ID');
  return label(String(x), name);
}
function object(x, n) {
  check(x && typeof x === 'object' && !Array.isArray(x), 'Expected an object for ' + n);
  return x;
}
function records(rows, name, max, fn, min = 1) {
  const used = new Set();
  return list(rows, name, max, min).map((row, i) => {
    const o = object(row, name + '[' + i + ']'),
      id = key(o.id, name + ' id');
    check(!used.has(id), 'Duplicate ' + name + ' id ' + id);
    used.add(id);
    return { id, name: label(o.name ?? o.title ?? id, id + ' name'), ...fn(o, id) };
  });
}
function refs(ids, allowed, field, min = 1) {
  const a = list(ids, field, Math.max(allowed.length, 1), min).map((x) => key(x, field));
  for (const v of a) check(allowed.includes(v), 'Unknown ID in ' + field + ': ' + v);
  check(new Set(a).size === a.length, 'Duplicate ID in ' + field);
  return a;
}
function normalize(input) {
  const x = object(input, 'scenario');
  const name = label(x.name ?? 'Festival', 'name'),
    budget = integer(x.budget ?? x.budgetINR, 'budget');
  const attendees = integer(x.attendees ?? 5000, 'attendees', 1, 1e6);
  const slots = list(x.slots ?? x.timeSlots, 'slots', 20).map((s) => key(s?.id ?? s, 'slot'));
  check(new Set(slots).size === slots.length, 'Duplicate slot ID');
  const venues = records(x.venues ?? x.rooms, 'venues', 25, (v, id) => ({
    capacity: integer(v.capacity, id + ' capacity', 1, 1e6),
    cost: integer(v.cost ?? v.costPerSlot ?? 0, id + ' room cost'),
    slots: refs(v.slots ?? v.availableSlots ?? slots, slots, id + ' room slots', 0),
  }));
  const rooms = venues.map((v) => v.id);
  const volunteers = records(
    x.volunteers,
    'volunteers',
    200,
    (v, id) => ({
      slots: refs(v.slots ?? v.shifts ?? v.availableSlots ?? slots, slots, id + ' shifts', 0),
    }),
    0
  );
  const events = records(x.events, 'events', 80, (e, id) => {
    const slot = refs([e.slot ?? e.preferredSlot], slots, id + ' slot')[0];
    const venue = e.venue ?? e.venueId ?? e.room ?? e.preferredVenue;
    const allowed = refs(e.allowedSlots ?? e.slots ?? slots, slots, id + ' allowedSlots');
    const duration = integer(e.duration ?? 1, id + ' duration', 1, slots.length);
    return {
      slot,
      venue: venue == null ? null : refs([venue], rooms, id + ' venue')[0],
      allowedSlots: allowed,
      allowedVenues: refs(e.allowedVenues ?? rooms, rooms, id + ' allowedVenues'),
      duration,
      attendance: integer(
        e.attendance ?? e.attendees ?? e.expectedAttendance,
        id + ' attendance',
        1,
        1e6
      ),
      staff: integer(e.staff ?? e.minVolunteers ?? e.minStaff, id + ' staff', 0, 500),
      cost: integer(e.cost ?? e.baseCost ?? 0, id + ' cost'),
      priority: integer(e.priority ?? 1, id + ' priority', 1, 100),
      speaker: e.speaker == null ? null : key(e.speaker, id + ' speaker'),
      group: e.group == null ? null : key(e.group, id + ' group'),
    };
  });
  let cursor = 0;
  const updates = list(x.updates ?? [], 'updates', 20, 0).map((row, i) => {
    const u = object(row, 'update ' + (i + 1)),
      type = u.type;
    const afterSlot = u.afterSlot == null ? null : refs([u.afterSlot], slots, 'afterSlot')[0];
    const next = afterSlot === null ? cursor : slots.indexOf(afterSlot) + 1;
    check(next >= cursor, 'Updates cannot move time backwards');
    cursor = next;
    const a = { type, afterSlot: slots[cursor - 1] ?? null, cursor };
    if (type === 'protect_event') {
      a.event = a.protect = refs(
        [u.event ?? u.eventId],
        events.map((e) => e.id),
        'protected event'
      )[0];
    } else if (type === 'close_venue' || type === 'close_venues') {
      a.venues = refs(u.venues ?? [u.venue ?? u.venueId], rooms, 'closed venues');
      a.slots = refs(u.slots ?? slots.slice(cursor), slots, 'closed slots', 0);
      check(
        a.slots.every((s) => slots.indexOf(s) >= cursor),
        'Cannot close a past slot'
      );
    } else if (type === 'speaker_cancel' || type === 'cancel_event') {
      if (u.speaker != null) {
        a.speaker = key(u.speaker, 'speaker');
        check(
          events.some((e) => e.speaker === a.speaker),
          'Unknown speaker ' + a.speaker
        );
        a.events = events.filter((e) => e.speaker === a.speaker).map((e) => e.id);
      } else {
        a.events = refs(
          [u.event ?? u.eventId],
          events.map((e) => e.id),
          'cancelled event'
        );
        a.event = a.events[0];
      }
    } else if (type === 'budget_cut' || type === 'set_budget') {
      const choices = [u.budget ?? u.newBudget, u.percent, u.amount].filter((v) => v != null);
      check(choices.length === 1, 'Choose exactly one of budget, percent or amount');
      if (u.percent != null) a.percent = integer(u.percent, 'percent', 0, 100);
      else if (u.amount != null) a.amount = integer(u.amount, 'amount');
      else a.budget = integer(u.budget ?? u.newBudget, 'new budget');
    } else if (type === 'volunteer_absent') {
      a.volunteers = refs(
        u.volunteers ?? [u.volunteer],
        volunteers.map((v) => v.id),
        'absent volunteers'
      );
      a.slots = refs(u.slots ?? slots.slice(cursor), slots, 'absent slots', 0);
      check(
        a.slots.every((s) => slots.indexOf(s) >= cursor),
        'Cannot change a past shift'
      );
    } else
      check(
        type === 'advance' && afterSlot !== null,
        'Unknown update type or missing advance.afterSlot'
      );
    a.label = label(u.label ?? type.replaceAll('_', ' '), 'update label');
    return a;
  });
  return { name, attendees, budget, slots, venues, volunteers, events, updates };
}
function applyUpdate(state, u) {
  const data = structuredClone(state);
  if (u.budget != null) data.budget = u.budget;
  if (u.percent != null) data.budget = Math.floor((data.budget * (100 - u.percent)) / 100);
  if (u.amount != null) data.budget = Math.max(0, data.budget - u.amount);
  if (u.events) data.cancelled.push(...u.events);
  // An operator can override the default objective for just this replan.
  data.protect = u.protect ?? null;
  for (const [names, pool] of [
    [u.venues, data.venues],
    [u.volunteers, data.volunteers],
  ])
    if (names)
      for (const r of pool)
        if (names.includes(r.id)) r.slots = r.slots.filter((s) => !u.slots.includes(s));
  data.cursor = u.cursor;
  return data;
}
module.exports = { normalize, applyUpdate, InputError };
