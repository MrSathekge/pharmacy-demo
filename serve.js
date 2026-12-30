// Tiny static server: node serve.js, then open http://localhost:4173
const http = require('http'), fs = require('fs'), path = require('path');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const port = process.env.PORT || 4173;
http.createServer((q, r) => {
  let name;
  try { name = decodeURIComponent(q.url.split('?')[0]); } catch { r.writeHead(400).end(); return; }
  const f = path.join(__dirname, name === '/' ? 'index.html' : name);
  if (!f.startsWith(__dirname + path.sep)) { r.writeHead(403).end(); return; }
  fs.readFile(f, (e, d) => {
    if (e) { r.writeHead(404).end('Not found'); return; }
    r.writeHead(200, { 'Content-Type': (types[path.extname(f)] || 'application/octet-stream') + '; charset=utf-8', 'Cache-Control': 'no-store' });
    r.end(d);
  });
}).listen(port, '127.0.0.1', () => console.log('Open http://localhost:' + port));
