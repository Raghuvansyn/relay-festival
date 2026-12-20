'use strict';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { loadUI } = require('./ui-runtime');
const { run } = require('../lib/engine');
const { normalize } = require('../lib/input');
const festival = require('../examples/festival.json');
const workshop = require('../examples/workshop.json');

let solver, baseline;
before(async () => {
  solver = await require('highs')();
  baseline = run(festival, solver);
});

function open(...updates) {
  const ui = loadUI();
  const raw = { ...festival, updates: [...festival.updates, ...updates] };
  const result = updates.length ? run(raw, solver, { prefix: baseline.snapshots }) : baseline;
  ui.run('data = input; answer = result; step = result.snapshots.length - 1; render()', {
    input: normalize(raw),
    result,
  });
  ui.get = (selector) => ui.document.querySelector(selector);
  ui.click = (action, data = {}) =>
    ui.listeners.click({
      target: { closest: () => ({ dataset: { action, ...data } }) },
    });
  ui.panelMarkup = () => ui.get('#panel').innerHTML;
  ui.html = () => ui.get('#content').innerHTML;
  ui.reply = () => {
    const worker = ui.run('worker');
    const { raw, prefix } = worker.request;
    worker.onmessage({ data: { input: normalize(raw), value: run(raw, solver, { prefix }) } });
  };
  return ui;
}

test('the impact card, explanation and log account for every change after a mixed closure', () => {
  const venue = festival.venues.find((v) => v.name === 'Amphitheatre').id;
  const ui = open({ type: 'close_venue', venue, afterSlot: '12:00' });
  const html = ui.html().replace(/<[^>]+>/g, ' ');
  assert.match(html, /2\s+moved\s+1\s+back\s+2\s+out/);
  assert.match(html, /2 moved · 1 restored · 2 cancelled/);
  assert.match(html, /14 completed · 5 changes/);
  assert.equal(ui.run('current().retained'), 26);
  assert.equal(ui.run('current().totalSpend'), 349600);
  assert.equal((ui.html().match(/class="entry"/g) || []).length, 5);
  const metric = ui.run(
    "changeMetric(changeCounts(current().changes.concat({type: 'restaffed'})))"
  );
  assert.equal((metric.match(/count-item/g) || []).length, 4);
  assert.match(metric, /restaffed/);
});

test('help, assumptions, plan checks and budget proof have separate purposes', () => {
  const ui = open();
  ui.click('guide');
  assert.match(ui.panelMarkup(), /Run your own case/);
  assert.doesNotMatch(ui.panelMarkup(), /Decision rules/);
  ui.click('model');
  assert.match(ui.panelMarkup(), /Decision rules/);
  assert.doesNotMatch(ui.panelMarkup(), /Run your own case/);
  ui.click('audit');
  assert.match(ui.panelMarkup(), /Plan verification/);
  assert.match(ui.panelMarkup(), /88 \/ 101/);
  assert.doesNotMatch(ui.panelMarkup(), /Show minimum charges/);
  ui.click('calculation');
  assert.match(ui.panelMarkup(), /Budget calculation/);
  assert.match(ui.panelMarkup(), /₹3,68,850/);
  assert.match(ui.panelMarkup(), /₹18,850/);
  assert.match(ui.panelMarkup(), /Show minimum charges/);
  assert.doesNotMatch(ui.panelMarkup(), /Shifts checked/);
});

test('one-step protection names the trade-off and expires without altering locked work', () => {
  const ui = open();
  ui.click('event', { i: '20' });
  assert.match(ui.panelMarkup(), /one replan only/);
  ui.click('protect', { i: '20' });
  assert.equal(ui.run('worker.request.prefix.length'), 4);
  ui.reply();
  assert.match(ui.html(), /Protected for this step only/);
  assert.match(ui.html(), /Band battle returns.*Displaced Closing concert/);
  assert.match(ui.html(), /Retained 27 → 27 · Priority 88 → \d+/);
  assert.equal(ui.run('current().totalSpend'), 349350);
  ui.run("branch({ type:'advance', afterSlot:'13:30' })");
  ui.reply();
  assert.match(ui.html(), /priority override for Band battle has ended/);
  assert.equal(ui.run('current().totalSpend'), 349750);
  ui.click('undo');
  ui.click('undo');
  assert.equal(ui.run('answer'), baseline);
  assert.equal(ui.run('step'), 3);
});

test('an expired event keeps the original explanation and cannot create a bogus branch', () => {
  const ui = open({ type: 'advance', afterSlot: '16:30' });
  ui.click('event', { i: '20' });
  assert.match(ui.panelMarkup(), /All permitted start times/);
  assert.match(ui.panelMarkup(), /Step 3 · Sponsor withdraws/);
  assert.match(ui.panelMarkup(), /₹24,000 exceeds ₹250/);
  assert.doesNotMatch(ui.panelMarkup(), /Try protecting/);
  ui.click('protect', { i: '20' });
  assert.equal(ui.run('working'), false);
  assert.match(ui.html(), /Final tally/);
});

test('filters survive timeline and tab changes, escape user input and clear on request', () => {
  const ui = open();
  ui.get('#query').value = 'E21';
  ui.get('#filter').value = 'cancelled';
  ui.click('tab', { tab: 'events' });
  ui.click('step', { i: '2' });
  assert.match(ui.html(), /id="query" value="E21"/);
  assert.match(ui.html(), /value="cancelled" selected/);
  assert.match(ui.get('#rows').innerHTML, /No events match/);
  ui.click('tab', { tab: 'crew' });
  ui.click('tab', { tab: 'events' });
  ui.click('step', { i: '3' });
  assert.match(ui.get('#rows').innerHTML, /Band battle/);
  assert.doesNotMatch(ui.get('#rows').innerHTML, /Light show/);
  ui.get('#query').value = '"><i>unsafe';
  ui.run('filterList()');
  assert.match(ui.run('eventList()'), /&quot;&gt;&lt;i&gt;unsafe/);
  ui.click('resetFilters');
  assert.equal(ui.get('#query').value, '');
  assert.equal(ui.get('#filter').value, 'all');
  assert.match(ui.get('#rows').innerHTML, /Light show/);
});

test('a custom case, its selected step and Undo history survive visits to several demos', () => {
  const ui = open();
  ui.run("branch({ type: 'set_budget', budget: 375000 })");
  ui.reply();
  const custom = ui.run('answer');
  ui.click('step', { i: '2' });
  ui.run("chooseScenario('1')");
  ui.reply();
  assert.match(ui.html(), /Last custom case/);
  ui.run("chooseScenario('3')");
  ui.reply();
  ui.run("chooseScenario('custom')");
  assert.equal(ui.run('answer'), custom);
  assert.equal(ui.run('step'), 2);
  assert.equal(ui.run('history.length'), 1);
  ui.click('undo');
  assert.equal(ui.run('answer'), baseline);
  assert.equal(ui.run('step'), 3);
});

test('JSON and file imports reopen the selected step, recompute the plan and ignore forged snapshots', async () => {
  const ui = open();
  ui.get('#guided').hidden = true;
  const file = { input: workshop, snapshots: [{ totalSpend: 7 }], selectedStep: 0 };
  const json = JSON.stringify(file);
  await ui.listeners.change({
    target: {
      id: 'file',
      isConnected: true,
      files: [{ size: json.length, text: async () => json }],
    },
  });
  assert.equal(JSON.parse(ui.get('#json').value).selectedStep, 0);
  ui.click('run');
  assert.equal(ui.run('worker.request.prefix'), undefined);
  ui.reply();
  assert.equal(ui.run('step'), 0);
  assert.notEqual(ui.run('current().totalSpend'), 7);
  ui.get('#json').value = JSON.stringify({ ...file, selectedStep: 1 });
  ui.click('run');
  ui.reply();
  assert.equal(ui.run('step'), 1);
  ui.get('#json').value = JSON.stringify({ ...file, selectedStep: 100 });
  ui.click('run');
  ui.reply();
  assert.equal(ui.run('step'), 2);
  ui.click('undo');
  assert.equal(ui.run('step'), 1);
});
