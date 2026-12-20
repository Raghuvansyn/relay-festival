'use strict';
const fs = require('node:fs');
const vm = require('node:vm');

// Exercise the shipped UI functions without starting a demo or downloading anything.
// This stub holds controls by selector. It does not parse markup or simulate layout.
const script = new vm.Script(
  fs.readFileSync('public/app.js', 'utf8').replace(/\ncompute\(samples\[0\], '0'\);\s*$/, ''),
  { filename: 'public/app.js' }
);
const fixtures = ['festival', 'workshop', 'sapphire', 'guest', 'flexible'].map((name) =>
  require('../examples/' + name + '.json')
);

function loadUI(additions = {}) {
  const nodes = new Map();
  const listeners = {};
  const noop = () => {};
  const document = {
    addEventListener(name, fn) {
      listeners[name] = fn;
    },
    querySelector(selector) {
      if (!nodes.has(selector))
        nodes.set(selector, {
          value: '',
          dataset: {},
          innerHTML: '',
          open: false,
          scrollTop: 0,
          getBoundingClientRect: () => ({ top: 0, bottom: 0 }),
          setAttribute: noop,
          scrollIntoView: noop,
          focus: noop,
          remove: noop,
          showModal() {
            this.open = true;
          },
          close() {
            this.open = false;
          },
        });
      return nodes.get(selector);
    },
  };
  const ui = vm.createContext({
    document,
    listeners,
    window: { addEventListener: noop },
    Worker: class {
      postMessage(request) {
        this.request = structuredClone(request);
      }
      terminate() {}
    },
    source: '',
    samples: structuredClone(fixtures),
    setTimeout: noop,
    clearTimeout: noop,
    URL: { createObjectURL: () => 'blob:test', revokeObjectURL: noop },
    Blob,
    structuredClone,
    ...additions,
  });
  script.runInContext(ui);
  ui.run = (code, bindings = {}) => {
    Object.assign(ui, bindings);
    return vm.runInContext(code, ui);
  };
  return ui;
}

module.exports = { loadUI };
