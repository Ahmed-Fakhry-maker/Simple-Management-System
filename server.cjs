const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = __dirname;
const api = require('./accounts.cjs')(process.env.PAYLANE_DB_FILE);
const port = Number(process.env.PORT || 4173);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const allowed = new Set(['index.html', 'Dashboard.html', 'Departments.html', 'Employees.html', 'EmployeeProfile.html', 'script.js', 'data.js', 'style.css', 'assets/paylane-mark.svg', 'assets/paylane-logo.svg']);
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/api/')) { api(req, res); return; }
  let name;
  try { name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).slice(1) || 'index.html'; }
  catch { res.writeHead(400); res.end('Bad request'); return; }
  if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405); res.end('Method not allowed'); return; }
  if (!allowed.has(name) && name !== 'auth.js') { res.writeHead(404); res.end('Not found'); return; }
  fs.readFile(path.join(root, name), (error, content) => {
    if (error) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': types[path.extname(name)] || 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : content);
  });
});
server.on('close', () => api.close());
if (require.main === module) {
 server.listen(port, '127.0.0.1', () => console.log(`Paylane: http://127.0.0.1:${port}`));
 for (const signal of ['SIGINT','SIGTERM']) process.once(signal, () => server.close());
}
module.exports = server;
