const { run } = require('../lib/engine');
const { readFileSync } = require('node:fs');
const input = JSON.parse(readFileSync(process.argv[2] || 'examples/festival.json', 'utf8'));
require('highs')()
  .then((h) => console.log(JSON.stringify(run(input, h), null, 2)))
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
