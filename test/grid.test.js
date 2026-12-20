'use strict';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { normalize } = require('../lib/input');
const { run } = require('../lib/engine');
const { loadUI } = require('./ui-runtime');
let highs;
before(async () => {
  highs = await require('highs')();
});

// Walk grid columns as placed, so an extra continuation card or a missing empty
// cell fails even when the total number of event buttons happens to be right.
function checkGrid(input, report) {
  const data = normalize(input);
  const html = loadUI().run('data = scenario; step = snapshot.step; grid(snapshot)', {
    scenario: data,
    snapshot: report,
  });
  const rows = html.split('<div class="cell room">').slice(1);
  const seen = new Set();
  assert.equal(rows.length, data.venues.length);
  rows.forEach((row, room) => {
    let column = 0;
    for (const [cell] of row.matchAll(/<(?:button|div) [^>]*class="cell [^"]*"[^>]*>/g)) {
      if (cell.startsWith('<div')) {
        column++;
        continue;
      }
      const index = Number(cell.match(/data-i="(\d+)"/)[1]);
      const event = report.schedule[index];
      assert.equal(seen.has(index), false, 'Each session must have exactly one card');
      seen.add(index);
      assert.equal(event.venue, data.venues[room].id);
      assert.equal(event.slot, data.slots[column]);
      const width = Number(cell.match(/grid-column:\s*span (\d+)/)?.[1] ?? 1);
      assert.equal(width, event.slots.length);
      column += width;
    }
    assert.equal(column, data.slots.length);
  });
  assert.equal(seen.size, report.retained);
  return html;
}

test('Flexible day shows 30 cards spanning 60 blocks, with one control per session', () => {
  const input = require('../examples/flexible.json');
  const html = checkGrid(input, run(input, highs).snapshots[0]);
  assert.equal((html.match(/2 blocks · /g) ?? []).length, 30);
  assert.match(html, /2 blocks · 09:00 through 10:00/);
});

test('single-block sessions keep their time columns through moves and cancellations', () => {
  const input = require('../examples/festival.json');
  for (const snapshot of run(input, highs).snapshots) {
    const html = checkGrid(input, snapshot);
    assert.doesNotMatch(html, /grid-column/);
    assert.match(html, /Moved from request/);
  }
});

test('a running session spans all its blocks next to empty, scheduled and closed slots', () => {
  const input = {
    slots: ['A', 'B & C', 'D', 'E', 'F', 'G'],
    budget: 100,
    venues: [{ id: 'Hall', capacity: 5 }],
    volunteers: [],
    events: [
      { id: 'Next', slot: 'F', allowedSlots: ['F'], attendance: 1, staff: 0 },
      {
        id: '<Film>',
        slot: 'B & C',
        allowedSlots: ['B & C'],
        duration: 3,
        attendance: 1,
        staff: 0,
      },
    ],
    updates: [{ type: 'close_venue', venue: 'Hall', afterSlot: 'B & C', slots: ['G'] }],
  };
  const html = checkGrid(input, run(input, highs).snapshots.at(-1));
  assert.match(html, /class="cell done" style="grid-column: span 3"/);
  assert.match(html, /3 blocks · B &amp; C through E/);
  assert.match(html, /&lt;Film&gt;/);
  assert.doesNotMatch(html, /<Film>/);
  assert.equal((html.match(/class="cell closed"/g) ?? []).length, 1);
});
