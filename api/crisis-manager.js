'use strict';
const { run, InputError } = require('../lib/engine');
let ready;
const limit = 524288;
async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  const send = (code, value) => {
    res.statusCode = code;
    res.end(JSON.stringify(value));
  };
  if (req.method === 'OPTIONS') return send(204, {});
  if (req.method === 'GET')
    return send(200, {
      service: 'Relay',
      method: 'POST',
      example: '/examples/festival.json',
      output: 'snapshots[]',
    });
  if (req.method !== 'POST') return send(405, { error: 'Use POST with a JSON scenario' });
  try {
    let data = req.body;
    if (data === undefined) {
      let chunks = [],
        n = 0;
      for await (const chunk of req) {
        n += chunk.length;
        if (n > limit) return send(413, { error: 'Maximum input size is 512 KiB' });
        chunks.push(chunk);
      }
      data = Buffer.concat(chunks).toString('utf8');
    }
    if (Buffer.isBuffer(data)) data = data.toString('utf8');
    if (Buffer.byteLength(typeof data === 'string' ? data : JSON.stringify(data)) > limit)
      return send(413, { error: 'Maximum input size is 512 KiB' });
    if (typeof data === 'string') data = JSON.parse(data);
    ready ??= require('highs')();
    const result = run(data, await ready);
    send(200, result);
  } catch (err) {
    if (err instanceof InputError || err instanceof SyntaxError)
      return send(400, { error: err.message });
    send(500, { error: 'Unable to verify this schedule. No plan has been released.' });
  }
}
module.exports = handler;
