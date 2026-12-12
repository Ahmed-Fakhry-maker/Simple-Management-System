const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { once } = require('node:events');

const root = path.join(__dirname, '..');
test('all HTML entry pages contain valid UTF-8 and readable loading text', () => {
 for (const file of ['index.html', 'Dashboard.html', 'Departments.html', 'Employees.html', 'EmployeeProfile.html']) {
  const html = new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(path.join(root, file)));
  assert.match(html, /Opening your workspace&hellip;/);
 }
});

async function boot({ user = null, setupTokenRequired = false, fetchError, response, location = { protocol: 'http:', hostname: '127.0.0.1' }, scriptError = false, scriptTimeout = false } = {}) {
 const body = { innerHTML: 'Opening your workspace', append(script) {
  if (scriptTimeout) return;
  queueMicrotask(() => scriptError ? script.onerror() : script.onload());
 } };
 const document = { body, querySelector: () => ({}), addEventListener() {}, createElement: () => ({ remove() {} }) };
 const context = {
  document, window: {}, location, AbortSignal,
  fetch: async (url, options) => {
   assert.ok(options.signal instanceof AbortSignal);
   if (fetchError) throw Error(fetchError);
   return response || new Response(JSON.stringify(url === '/api/session' ? { user, setup: true, setupTokenRequired } : {}), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
  },
  setTimeout: scriptTimeout ? callback => { queueMicrotask(callback); return 1; } : setTimeout,
  clearTimeout, queueMicrotask,
 };
 await vm.runInNewContext(fs.readFileSync(path.join(root, 'auth.js'), 'utf8'), context);
 return body.innerHTML;
}

test('startup reaches account setup for a new workspace', async () => {
 assert.match(await boot(), /Create your admin account/);
});

test('cloud setup requires the private code while local setup stays simple', async () => {
 assert.match(await boot({setupTokenRequired:true}), /Administrator setup code/);
 assert.doesNotMatch(await boot(), /Administrator setup code/);
});
test('startup replaces the loading screen when the API fails', async () => {
 assert.match(await boot({ fetchError: 'Connection failed' }), /Unable to open your workspace.*API is unavailable/);
});

test('static preview responses offer the local server without leaking a JSON parser error', async () => {
 for (const status of [200, 404]) {
  const html = await boot({ response: new Response('The page could not be found', { status, headers: { 'Content-Type': 'text/plain' } }) });
  assert.match(html, /API is unavailable/);
  assert.match(html, /href="http:\/\/127\.0\.0\.1:4173\/"/);
  assert.doesNotMatch(html, /Unexpected token|The page could not be found/);
 }
});

test('invalid JSON, missing JSON content type, and invalid sessions fail with recovery guidance', async () => {
 for (const response of [
  new Response('<html>Missing API</html>', { headers: { 'Content-Type': 'application/json' } }),
  new Response('{"user":null,"setup":true}'),
  ...['null', '[]', '{}'].map(body => new Response(body, { headers: { 'Content-Type': 'application/json' } }))
 ]) assert.match(await boot({ response }), /API is unavailable.*Open local workspace/);
});

test('opening a file directly offers the server URL before attempting a fetch', async () => {
 assert.match(await boot({ location: { protocol: 'file:' }, fetchError: 'Must not fetch' }), /Open local workspace/);
});

test('cloud failures keep cloud recovery guidance and preserve JSON API errors', async () => {
 const html = await boot({ location: { protocol: 'https:', hostname: 'workspace.example.com' }, response: new Response('The page could not be found', { status: 404 }) });
 assert.match(html, /Contact your workspace administrator/);
 assert.doesNotMatch(html, /127\.0\.0\.1|npm start/);
 const unavailable = await boot({ response: new Response(JSON.stringify({ error: 'The workspace is temporarily unavailable. Please try again.' }), { status: 503, headers: { 'Content-Type': 'application/json' } }) });
 assert.match(unavailable, /workspace is temporarily unavailable/);
 assert.doesNotMatch(unavailable, /Open local workspace/);
});
test('startup reports a failed or stalled administrator script load', async () => {
 assert.match(await boot({ user: { role: 'admin' }, scriptError: true }), /workspace script could not be loaded/);
 assert.match(await boot({ user: { role: 'admin' }, scriptTimeout: true }), /workspace script took too long/);
});

function launch(t, port) {
 const child = spawn(process.execPath, ['server.cjs'], { cwd: root, env: { ...process.env, PORT: String(port), PAYLANE_DB_FILE: ':memory:' }, windowsHide: true });
 t.after(() => { if (child.exitCode === null) child.kill(); });
 return child;
}

test('a busy port exits cleanly with instructions and leaves the existing service running', { timeout: 10000 }, async t => {
 const existing = http.createServer((req, res) => res.end('Existing service'));
 await new Promise(resolve => existing.listen(0, '127.0.0.1', resolve));
 t.after(() => new Promise(resolve => existing.close(resolve)));
 const port = existing.address().port;
 const child = launch(t, port);
 let output = '';
 child.stdout.on('data', chunk => output += chunk);
 child.stderr.on('data', chunk => output += chunk);
 const [code] = await once(child, 'close');
 assert.equal(code, 1);
 assert.match(output, new RegExp(`Port ${port} is already in use`));
 assert.match(output, new RegExp(`http://127\\.0\\.0\\.1:${port}/`));
 assert.doesNotMatch(output, /Unhandled|node:events|at Server\./);
 assert.equal(await (await fetch(`http://127.0.0.1:${port}/`)).text(), 'Existing service');
});

test('the local server serves the page and JSON session needed to render account setup', { timeout: 10000 }, async t => {
 const child = launch(t, 0);
 const url = await new Promise((resolve, reject) => {
  let output = '';
  child.stdout.on('data', chunk => {
   output += chunk;
   const match = output.match(/Paylane: (http:\/\/127\.0\.0\.1:\d+)/);
   if (match) resolve(match[1]);
  });
  child.once('error', reject);
  child.once('exit', code => reject(Error(`Server exited before startup: ${code}`)));
 });
 const page = await fetch(url);
 assert.equal(page.status, 200);
 assert.match(await page.text(), /src="auth.js"/);
 const session = await fetch(`${url}/api/session`);
 assert.equal(session.status, 200);
 assert.match(session.headers.get('Content-Type'), /application\/json/);
 assert.match(await boot({ response: session }), /Create your admin account/);
});
