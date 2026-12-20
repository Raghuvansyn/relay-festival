'use strict';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { loadUI } = require('./ui-runtime');
const { run } = require('../lib/engine');
const { normalize } = require('../lib/input');
const festival = require('../examples/festival.json');
let highs;
before(async () => {
  highs = await require('highs')();
});

// Execute the actual dialog handlers against a small control stub. Each replacement of
// the parameter markup discards its old control, as it would in the browser.
function open(input = festival) {
  const data = normalize(input);
  const answer = run(input, highs);
  const r = answer.snapshots.at(-1);
  const apply = {},
    reminder = {};
  const nodes = {
    '#panel .error': {},
    '#panel [data-action="apply"]': apply,
    '#protectionNote': reminder,
    '#when': { value: r.afterSlot ?? '' },
    '#kind': { value: 'close_venues' },
    '#params': {
      set innerHTML(html) {
        this.html = html;
        nodes['#param'] = html.includes('<input')
          ? { type: 'number', value: html.match(/value="([^"]*)"/)[1], validity: { valid: true } }
          : html.includes('<select')
            ? {}
            : null;
      },
    },
  };
  const context = loadUI();
  const query = context.document.querySelector;
  context.document.querySelector = (key) => (key in nodes ? nodes[key] : query(key));
  context.run('data = scenario; answer = result; step = result.snapshots.length - 1; incident()', {
    scenario: data,
    result: answer,
  });
  return {
    apply,
    reminder,
    get html() {
      return nodes['#params'].html;
    },
    get control() {
      return nodes['#param'];
    },
    kind(value) {
      nodes['#kind'].value = value;
      nodes['#kind'].onchange();
    },
    time(value) {
      nodes['#when'].value = value;
      nodes['#when'].onchange();
    },
    choose(...ids) {
      this.control.value = ids[0];
      this.control.selectedOptions = ids.map((value) => ({ value }));
      this.control.onchange();
    },
    eligible(id) {
      return context.eligibleEvent(r.schedule.find((a) => a.eventId === id));
    },
  };
}

test('changing the time retains budget edits, including zero and an unfinished blank', () => {
  const f = open();
  f.kind('set_budget');
  assert.equal(f.control.value, '350000');
  for (const [value, when] of [
    ['375000', '13:30'],
    ['', '15:00'],
    ['0', '12:00'],
  ]) {
    f.control.value = value;
    f.control.validity.valid = !!value;
    f.control.oninput();
    f.time(when);
    assert.equal(f.control.value, value);
    assert.equal(f.apply.disabled, !value);
  }
});

test('room selections survive a time change, even after visiting an empty end-of-day list', () => {
  const f = open();
  f.choose('R2', 'R3');
  f.time('16:30');
  assert.equal(f.apply.disabled, true);
  assert.match(f.html, /No rooms/);
  f.time('13:30');
  assert.equal(f.apply.disabled, false);
  assert.match(f.html, /value="R2" selected/);
  assert.match(f.html, /value="R3" selected/);
  assert.doesNotMatch(f.html, /value="R1" selected|value="R[56]"/);
});

test('expired choices require a new selection, and a withdrawn event cannot be protected', () => {
  const f = open();
  assert.equal(f.eligible('E06'), false);
  assert.equal(f.eligible('E21'), true);
  f.kind('protect_event');
  assert.match(f.reminder.textContent, /this step only/);
  f.choose('E21');
  f.time('13:30');
  assert.match(f.html, /value="E21" selected/);
  f.time('15:00');
  assert.match(f.html, /Choose again/);
  assert.equal(f.apply.disabled, true);
  f.choose('E30');
  assert.equal(f.apply.disabled, false);
  f.time('16:30');
  assert.equal(f.apply.disabled, true);
  const done = open({
    ...festival,
    updates: [...festival.updates, { type: 'advance', afterSlot: '16:30' }],
  });
  assert.equal(done.eligible('E21'), false);
  done.kind('advance');
  assert.equal(done.apply.disabled, true);
});

test('absence choices exclude people whose shifts ended or were already removed', () => {
  const f = open({
    ...festival,
    updates: [...festival.updates, { type: 'volunteer_absent', volunteer: 'V13' }],
  });
  f.kind('volunteer_absent');
  assert.doesNotMatch(f.html, /value="V(01|12|13)"/);
  assert.match(f.html, /value="V14"/);
  f.choose('V15');
  f.time('13:30');
  assert.match(f.html, /value="V15" selected/);
  f.time('16:30');
  assert.equal(f.apply.disabled, true);
});

test('the next update warns that priority expires until the event has actually started', () => {
  const f = open({
    ...festival,
    updates: [...festival.updates, { type: 'protect_event', event: 'E21' }],
  });
  f.kind('advance');
  assert.equal(f.apply.disabled, true);
  f.time('13:30');
  assert.equal(f.apply.disabled, false);
  assert.match(f.reminder.textContent, /Band battle.*ends/);
  f.time('15:00');
  assert.equal(f.reminder.hidden, true);
});

test('speaker choice survives a change to the time when other speakers finish', () => {
  const x = structuredClone(require('../examples/guest.json'));
  x.events[1].speaker = 'Dee';
  const f = open(x);
  f.kind('speaker_cancel');
  f.choose('Maya');
  f.time('11:00');
  assert.doesNotMatch(f.html, /value="Dee"/);
  assert.match(f.html, /value="Maya" selected/);
  assert.equal(f.apply.disabled, false);
});

test('rooms, crew and speakers cannot be withdrawn mid-session', () => {
  const x = structuredClone(require('../examples/guest.json'));
  x.events.splice(1, 1);
  x.events[0].duration = 2;
  const f = open(x);
  for (const kind of ['close_venues', 'volunteer_absent', 'speaker_cancel']) {
    f.time('10:00');
    f.kind(kind);
    assert.equal(f.apply.disabled, true);
    f.time('11:00');
    assert.equal(f.apply.disabled, false);
  }
});
