const crypto = require('node:crypto');
const scrypt = require('node:util').promisify(crypto.scrypt);
const { isDemoEmail } = require('./workspace-rules.cjs');
const { logins } = require('./demo-credentials.json');
const featured = ['admin', 'member'].map(role => logins.find(login => login.role === role));

async function matchesPassword(account, password) {
 const hash = await scrypt(password, account?.salt || 'invalid-account-salt', 64);
 const stored = Buffer.from(account?.hash || '', 'hex');
 return stored.length === hash.length && crypto.timingSafeEqual(hash, stored);
}

async function availableDemos(db) {
 if (!db?.demo) return [];
 const cards = await Promise.all(featured.map(async ({ role, email, password }) => {
  const user = await db.findUser(email);
  if (user?.role === role && await matchesPassword(user, password)) return { role, email, password };
 }));
 return cards.filter(Boolean);
}

function accounts(file, options = {}) {
 const primary = options.db || require('./database.cjs').openDatabase(file);
 let demo, openingDemo, closed = false;
 async function demoStore() {
  if (process.env.PAYLANE_DEMO_ENABLED === '0') return null;
  if (demo) return demo;
  openingDemo ||= Promise.resolve(primary.openDemo());
  try {
   const sample = await openingDemo;
   if (sample && !sample.demo) throw Error('Expected an isolated demo workspace.');
   demo = sample;
   return demo;
  } finally { openingDemo = null; }
 }
 const processDue = async () => {
  try {
   const now = options.now ? options.now() : new Date();
   await primary.applyDue(now);
   if (!closed) await (await demoStore())?.applyDue(now);
  }
  catch (error) { console.error('Salary scheduler failed; will retry on the next tick:', error.message); }
 };
 const timer = options.scheduler === false ? null : setInterval(processDue, options.intervalMs || 60000);
 timer?.unref();
 if (timer) processDue();
 const publicUser = ({ id, name, email, role, employeeId }) => ({ id, name, email, role, employeeId });
 const activeUsers = async store => (await store.users()).filter(u => isDemoEmail(u.email) === store.demo);
 const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
 async function body(req) {
  if (req.body !== undefined) {
   const raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
   if (Buffer.byteLength(raw) > 2000000) fail(413, 'Request too large');
   try { return JSON.parse(raw); } catch { fail(400, 'Invalid JSON'); }
  }
  let raw = ''; for await (const chunk of req) { raw += chunk; if (Buffer.byteLength(raw) > 2000000) fail(413, 'Request too large'); }
  try { return JSON.parse(raw || '{}'); } catch { fail(400, 'Invalid JSON'); }
 }
 const handler = async (req, res) => {
  const json = (status, value) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); };
  try {
   if (req.method !== 'GET' && (req.headers['sec-fetch-site'] === 'cross-site' || (req.headers.origin && ![`http://${req.headers.host}`, `https://${req.headers.host}`].includes(req.headers.origin)))) fail(403, 'Invalid request origin');
   const token = /(?:^|;\s*)paylane_session=([^;]+)/.exec(req.headers.cookie || '')?.[1];
   const endpoint = `${req.method} ${new URL(req.url, 'http://localhost').pathname}`;
   // The prefix selects a store only. Each store validates its own complete token.
   const sessionDb = token?.startsWith('demo.') ? await demoStore() : primary;
   if (['POST /api/signup', 'POST /api/signin'].includes(endpoint)) {
    const now = Date.now(), key = options.clientAddress ? options.clientAddress(req) : req.socket.remoteAddress;
    if (await primary.consumeAttempt(key, now) > 30) fail(429, 'Too many attempts. Try again in 15 minutes.');
    const input = await body(req), email = String(input.email || '').trim().toLowerCase(), password = String(input.password || '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 150 || password.length > 128) fail(400, 'Enter a valid email and password.');
    const published = isDemoEmail(email);
    if (published && endpoint === 'POST /api/signup') fail(409, 'This address is reserved for a sample account.');
    const db = published ? await demoStore() : primary;
    let account;
    if (endpoint === 'POST /api/signup') {
     const name = String(input.name || '').trim();
     if (!name || name.length > 80 || password.length < 12) fail(400, 'Enter your name and a password of 12–128 characters.');
     const salt = crypto.randomBytes(16).toString('hex'), hash = (await scrypt(password, salt, 64)).toString('hex');
     if (await db.findUser(email)) fail(409, 'This email already has an account.');
     try { account = await db.createUser({ id: crypto.randomUUID(), name, email, salt, hash }, input.setupToken); }
     catch (error) { if (error.code === '23505' || error.message.includes('UNIQUE constraint')) fail(409, 'This email already has an account.'); throw error; }
    } else {
     account = await db?.findUser(email);
     if (!await matchesPassword(account, password)) fail(401, 'Email or password is incorrect.');
    }
    const newToken = (published ? 'demo.' : '') + crypto.randomBytes(32).toString('hex');
    await sessionDb?.removeSession(token);
    await db.addSession(newToken, account.id, now + 28800000);
    res.setHeader('Set-Cookie', `paylane_session=${newToken}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${options.secureCookie || process.env.COOKIE_SECURE === '1' ? '; Secure' : ''}`);
    return json(200, { user: publicUser(account) });
   }
   const db = sessionDb;
   const account = await db?.sessionUser(token);
   // Retire legacy public logins and their sessions in the private store.
   const user = account && isDemoEmail(account.email) === db.demo ? account : null;
   if (endpoint === 'GET /api/session') {
    let demoLogins = [];
    if (!user) {
     try { demoLogins = await availableDemos(await demoStore()); }
     catch (error) { console.error('Demo accounts unavailable:', error.code || error.name); }
    }
    return json(200, { user: user ? publicUser(user) : null, setup: !user && !(await activeUsers(primary)).length,
     setupTokenRequired: !!options.setupTokenRequired, demo: !!(user && db.demo), demoLogins });
   }
   if (!user) fail(401, 'Please sign in to continue.');
   // A second tab may have signed in to the other workspace since this page loaded.
   const expected = req.headers['x-paylane-workspace'];
   if (expected && expected !== (db.demo ? 'demo' : 'private')) fail(409, 'The active workspace changed. Reload before continuing.');
   if (endpoint === 'POST /api/signout') { await db.removeSession(token); res.setHeader('Set-Cookie', 'paylane_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'); return json(200, { ok: true }); }
   if (endpoint === 'GET /api/me') {
    await db.applyDue();
    const e = await db.employee(user.employeeId), metadata = await db.metadata();
    return json(200, { user: publicUser(user), brand: metadata.brand, currency: metadata.currency, employee: e ? { ...e, department: metadata.departments.find(d => d.id === e.departmentId)?.name } : null });
   }
   if (user.role !== 'admin') fail(403, 'Administrator access is required.');
   if (endpoint.startsWith('DELETE /api/employees/')) {
    let id;
    try { id = decodeURIComponent(endpoint.slice('DELETE /api/employees/'.length)); }
    catch { fail(400, 'Invalid employee ID.'); }
    const input = await body(req);
    if (!Number.isSafeInteger(input?.revision) || input.revision < 0) fail(400, 'Include the current workspace revision.');
    const state = await db.workspace(), employee = state.employees.find(e => e.id === id);
    if (!employee) fail(404, 'Employee not found.');
    if (input.revision !== state.revision) fail(409, 'The workspace changed on the server. Reload the latest data before deleting this employee.');
    state.employees = state.employees.filter(e => e.id !== id);
    state.proposals = state.proposals.filter(p => p.employeeId !== id);
    require('./data.js').log(state, `Deleted employee ${employee.name}`);
    await db.saveWorkspace(state, true, id);
    return json(200, await db.workspace());
   }
   if (endpoint === 'POST /api/demo/reset') {
    if (!db.demo) fail(403, 'Reset is only available in the demo.');
    const input = await body(req);
    await db.resetDemo(input?.revision);
    return json(200, await db.workspace());
   }
   if (endpoint === 'GET /api/workspace') { await db.applyDue(); return json(200, await db.workspace()); }
   if (endpoint === 'PUT /api/workspace') {
    const s = await body(req);
    if (s?.version !== 1 || 'resetDemo' in s || s.currency !== 'USD' || typeof s.brand !== 'string' || !s.brand.trim() || s.brand.length > 30 || !['employees', 'departments', 'proposals', 'scenarios', 'activity'].every(k => Array.isArray(s[k])) || s.employees.some(e => !e?.id || typeof e.name !== 'string' || !Number.isSafeInteger(e.salary) || e.salary < 0 || !Array.isArray(e.history))) fail(400, 'Invalid workspace data.');
    s.timezone ||= 'UTC';
    try { new Intl.DateTimeFormat('en-US', {timeZone:s.timezone}).format(); } catch { fail(400, 'Choose a valid IANA timezone, such as Africa/Cairo.'); }
    const current = await db.workspace();
    for (const e of s.employees) {
     const old = current.employees.find(x => x.id === e.id);
     if (old && (old.salary !== e.salary || JSON.stringify(old.history) !== JSON.stringify(e.history))) fail(409, 'Salary and history are managed by the server. Reload the workspace.');
    }
    const openEmployees = new Set();
    for (const p of s.proposals) {
     if (!p.id || !['pending','approved','rejected','applied','failed'].includes(p.status) || !Number.isSafeInteger(p.salary) || p.salary < 1 || typeof p.effectiveDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(p.effectiveDate) || Number.isNaN(Date.parse(p.effectiveDate)) || new Date(p.effectiveDate).toISOString().slice(0,10) !== p.effectiveDate) fail(400, 'Invalid salary proposal.');
     if (['pending','approved','failed'].includes(p.status)) {
      if (openEmployees.has(p.employeeId)) fail(400, 'Only one open compensation request is allowed per employee.');
      openEmployees.add(p.employeeId);
     }
     const old = current.proposals.find(x => x.id === p.id);
     if (['applied','failed'].includes(p.status) || old && ['approved','applied','failed'].includes(old.status)) {
      if (JSON.stringify(old) !== JSON.stringify(p)) fail(409, 'Scheduled and processed requests are managed by the server. Reload the workspace.');
     }
    }
    if (new Set(s.proposals.map(p => p.id)).size !== s.proposals.length) fail(400, 'Proposal IDs must be unique.');
    if (current.proposals.some(p => ['approved','applied','failed'].includes(p.status) && !s.proposals.some(x => x.id === p.id))) fail(409, 'Scheduled and processed requests cannot be removed.');
    await db.saveWorkspace(s, true);
    await db.applyDue();
    return json(200, await db.workspace());
   }
   if (endpoint === 'POST /api/compensation/retry') {
    const input = await body(req);
    await db.applyDue(new Date(), input.id || 'missing');
    return json(200, await db.workspace());
   }
   if (endpoint === 'GET /api/users') return json(200, { users: await activeUsers(db) });
   if (endpoint === 'PUT /api/users') {
    const input = await body(req), target = await db.user(input.id || '');
    if (!target || isDemoEmail(target.email) !== db.demo || !['admin', 'member'].includes(input.role)) fail(400, 'Choose a valid account and role.');
    if (target.id === user.id && input.role !== 'admin') fail(400, 'You cannot remove your own administrator access.');
    const employeeId = input.employeeId || null;
    if (employeeId && (!await db.employee(employeeId) || (await activeUsers(db)).some(u => u.id !== target.id && u.employeeId === employeeId))) fail(400, 'Choose an employee not linked to another account.');
    try { await db.updateUser(target.id, input.role, employeeId); }
    catch (error) { if (['23505','23503'].includes(error.code)) fail(409, 'The account link changed. Reload and choose an available employee.'); throw error; }
    return json(200, { user: publicUser(await db.user(target.id)) });
   }
   fail(404, 'Endpoint not found');
  } catch (error) { if (!error.status) console.error('Account API failed:', error.code || error.name); json(error.status || 500, { error: error.status ? error.message : 'The server could not complete this request.' }); }
 };
 handler.close = () => { closed = true; clearInterval(timer); return Promise.all([primary.close(), demo?.close()]); };
 return handler;
}
module.exports = accounts;
