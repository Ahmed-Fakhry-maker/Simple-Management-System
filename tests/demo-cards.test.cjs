const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { logins } = require('../demo-credentials.json');

async function signInScreen(demoLogins = logins.slice(0, 2)) {
 const toggle = { setAttribute(name, value) { this[name] = value; } };
 const rows = ['Email', 'Password'].map(label => {
  const button = { classList: new Set() };
  button.classList.remove = button.classList.delete;
  const status = { textContent: label }, value = { textContent: 'sample ' + label };
  const elements = { '.demo-copy': button, '.demo-credential-value': value, '[role="status"]': status };
  return { button, status, value, querySelector: selector => elements[selector] };
 });
 const back = { inert: true, querySelectorAll: () => rows };
 const card = { querySelector: selector => ({ '.demo-card-toggle': toggle, '.demo-card-back': back })[selector] };
 const body = {}, clipboard = {}, selection = { selectAllChildren(node) { this.selected = node; } };
 const context = {
  document: { body, querySelector: () => ({}), querySelectorAll: () => [card] },
  window: { getSelection: () => selection }, navigator: { clipboard }, location: { protocol: 'https:' },
  fetch: async () => Response.json({ setup: false, user: null, demoLogins }), AbortSignal,
  setTimeout: callback => callback, clearTimeout() {}
 };
 await vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'auth.js'), 'utf8'), context);
 return { html: body.innerHTML, toggle, back, rows, clipboard, selection };
}

test('private sign-in omits demo cards and only verified demo roles are advertised', async () => {
 assert.doesNotMatch((await signInScreen([])).html, /demo-access|demo-copy/);
 const { html } = await signInScreen([logins[1]]);
 assert.match(html, /Copy email for Member demo/);
 assert.doesNotMatch(html, /Admin demo/);
});

test('each demo card renders separate copy buttons for the published email and password', async () => {
 const { html } = await signInScreen();
 const cards = html.split('<div class="demo-flip-card">').slice(1);
 assert.equal(cards.length, 2);
 for (const [index, role] of ['Admin', 'Member'].entries()) {
  const card = cards[index];
  assert.match(card, /aria-expanded="false"[^>]*><\/button>/);
  assert.match(card, /class="demo-card-face demo-card-back"[^>]* inert>/);
  const values = Array.from(card.matchAll(/class="demo-credential-value">([^<]+)<\/span>/g), match => match[1]);
  const login = logins.find(item => item.email === values[0]);
  assert.equal(login?.role, role.toLowerCase());
  assert.deepEqual(values, [login.email, login.password]);
  assert.match(card, new RegExp(`aria-label="Copy email for ${role} demo"`));
  assert.match(card, new RegExp(`aria-label="Copy password for ${role} demo"`));
 }
});

test('copying each value leaves the card open and denied access selects only that value', async () => {
 const { toggle, back, rows, clipboard, selection } = await signInScreen();
 toggle.onclick();
 const writes = [];
 clipboard.writeText = async text => writes.push(text);
 for (const { button, status, value } of rows) {
  const label = status.textContent;
  await button.onclick();
  assert.equal(writes.at(-1), value.textContent);
  assert.equal(status.textContent, `${label} copied`);
  assert.ok(button.classList.has('copied'));
  assert.equal(toggle['aria-expanded'], 'true');
  assert.equal(back.inert, false);
 }
 assert.equal(writes.length, 2);
 clipboard.writeText = async () => { throw Error('Permission denied'); };
 await rows[1].button.onclick();
 assert.equal(selection.selected, rows[1].value);
 assert.match(rows[1].status.textContent, /manually/);
 assert.ok(!rows[1].button.classList.has('copied'));
 assert.equal(back.inert, false);
 toggle.onclick();
 assert.equal(toggle['aria-expanded'], 'false');
 assert.equal(back.inert, true);
});
