const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
test('all HTML entry pages contain valid UTF-8 and readable loading text', () => {
 for (const file of ['index.html', 'Dashboard.html', 'Departments.html', 'Employees.html', 'EmployeeProfile.html']) {
  const html = new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(path.join(root, file)));
  assert.match(html, /Opening your workspace&hellip;/);
 }
});

async function boot({ user = null, setupTokenRequired = false, fetchError, scriptError = false, scriptTimeout = false } = {}) {
 const body = { innerHTML: 'Opening your workspace', append(script) {
  if (scriptTimeout) return;
  queueMicrotask(() => scriptError ? script.onerror() : script.onload());
 } };
 const document = { body, querySelector: () => ({}), addEventListener() {}, createElement: () => ({ remove() {} }) };
 const context = {
  document, window: {}, location: {}, AbortSignal,
  fetch: async (url, options) => {
   assert.ok(options.signal instanceof AbortSignal);
   if (fetchError) throw Error(fetchError);
   return { ok: true, json: async () => url === '/api/session' ? { user, setup: true, setupTokenRequired } : {} };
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
 assert.match(await boot({ fetchError: 'Connection failed' }), /Unable to open your workspace.*Connection failed/);
});
test('startup reports a failed or stalled administrator script load', async () => {
 assert.match(await boot({ user: { role: 'admin' }, scriptError: true }), /workspace script could not be loaded/);
 assert.match(await boot({ user: { role: 'admin' }, scriptTimeout: true }), /workspace script took too long/);
});
