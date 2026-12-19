'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { normalize } = require('../lib/input');
const { run } = require('../lib/engine');

// A synchronous worker stand-in passes the UI handlers’ actual messages
// to the same engine as the demo.
function incidentForm(input, solver) {
  const nodes = { '#content': { setAttribute() {} }, '#panel': { close() {} } };
  const el = (key) => (nodes[key] ??= {});
  let latest;
  const ui = {
    source: '',
    samples: [input],
    Blob,
    URL,
    clearTimeout,
    document: { querySelector: el, addEventListener() {} },
    Worker: class {
      postMessage({ raw, prefix }) {
        const value = run(raw, solver, { prefix });
        latest = value.snapshots.at(-1);
        this.onmessage({ data: { input: normalize(raw), value } });
      }
    },
  };
  vm.runInNewContext(fs.readFileSync('public/app.js', 'utf8'), ui);
  el('#when').value = 'Morning';
  return {
    show(type) {
      el('#kind').value = type;
      ui.fields();
      return el('#params').innerHTML;
    },
    apply(value) {
      assert.equal(el('#panel [data-action="apply"]').disabled, false);
      el('#param').value = value;
      ui.applyIncident();
      assert.ok(latest.audit.passed);
      return latest;
    },
  };
}

test('speaker withdrawal covers all future talks, while single-event cancellation stays local', async () => {
  const solver = await require('highs')();
  const slots = ['Morning', 'Noon', 'Afternoon', 'Evening'];
  const input = {
    slots,
    budget: 500000,
    venues: [{ id: 'Main', capacity: 220 }],
    volunteers: [{ id: 'V1' }],
    events: slots.map((slot, i) => ({
      // A session without a speaker shares its ID with the other talks’ speaker.
      id: i === 3 ? 'Maya' : 'Talk' + i,
      speaker: i === 3 ? null : 'Maya',
      attendance: 200,
      staff: 1,
      cost: 5000,
      slot,
      allowedSlots: [slot],
    })),
    updates: [{ type: 'advance', afterSlot: 'Morning' }],
  };
  const form = incidentForm(input, solver);
  assert.match(form.show('speaker_cancel'), /Maya · 2 sessions/);
  const result = form.apply('Maya');
  assert.deepEqual(
    result.schedule.map((a) => a.status),
    ['completed', 'cancelled', 'cancelled', 'scheduled']
  );
  assert.equal(result.totalSpend, 10000);
  assert.doesNotMatch(form.show('speaker_cancel'), /<option/);
  assert.match(form.show('cancel_event'), /Maya · Evening/);
  assert.equal(form.apply('Maya').retained, 1);

  const single = incidentForm(input, solver);
  assert.match(single.show('cancel_event'), /Talk1 · Noon/);
  assert.equal(single.apply('Talk1').retained, 3);
  assert.match(single.show('speaker_cancel'), /Maya · 1 session/);
  assert.equal(single.apply('Maya').retained, 2);
});
