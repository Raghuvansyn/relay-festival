'use strict';
const http = require('node:http'),
  fs = require('node:fs'),
  path = require('node:path');
const handler = require('./api/crisis-manager');
const pages = {
  '/': 'docs/index.html',
  '/index.html': 'docs/index.html',
  '/examples/festival.json': 'examples/festival.json',
  '/examples/workshop.json': 'examples/workshop.json',
};
function server() {
  return http.createServer((req, res) => {
    const key = req.url.split('?')[0];
    if (key === '/api/crisis-manager' || key === '/api/crisis-manager/') return handler(req, res);
    if (key === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end('{"ok":true}');
    }
    if (!Object.hasOwn(pages, key)) {
      res.writeHead(404);
      return res.end('Not found');
    }
    fs.readFile(path.join(__dirname, pages[key]), (err, body) => {
      if (err) {
        res.writeHead(503);
        return res.end('Run npm run build first');
      }
      res.setHeader(
        'Content-Type',
        key.endsWith('json') ? 'application/json' : 'text/html; charset=utf-8'
      );
      res.end(body);
    });
  });
}
if (require.main === module)
  server().listen(Number(process.env.PORT || 3814), process.env.HOST || '127.0.0.1', () =>
    console.log('Relay listening on ' + (process.env.PORT || 3814))
  );
module.exports = server;
