const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const D = require('./data.js');
const { checkRoster, isDemoEmail } = require('./workspace-rules.cjs');

const defaultFile = path.join(__dirname, '.paylane', 'paylane.sqlite');
const digest = token => crypto.createHash('sha256').update(token).digest('hex');

const demoFile = file => file + '.demo.sqlite';
function openDatabase(file = defaultFile, { demo = false } = {}) {
 if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
 const sql = new DatabaseSync(file);
 sql.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS workspace (
   id INTEGER PRIMARY KEY CHECK (id = 1),
   document TEXT NOT NULL CHECK (json_valid(document))
  ) STRICT;
  CREATE TABLE IF NOT EXISTS employees (
   id TEXT PRIMARY KEY,
   name TEXT NOT NULL,
   email TEXT NOT NULL,
   profile TEXT NOT NULL CHECK (json_valid(profile))
  ) STRICT;
  CREATE TABLE IF NOT EXISTS users (
   id TEXT PRIMARY KEY,
   name TEXT NOT NULL,
   email TEXT NOT NULL COLLATE NOCASE UNIQUE,
   role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
   employeeId TEXT UNIQUE REFERENCES employees(id) ON DELETE SET NULL,
   salt TEXT NOT NULL,
   hash TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS sessions (
   tokenHash TEXT PRIMARY KEY,
   userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
   expires INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS sessions_expiration ON sessions(expires);
  CREATE TABLE IF NOT EXISTS login_attempts (
   address TEXT PRIMARY KEY,
   count INTEGER NOT NULL,
   expires INTEGER NOT NULL
  ) STRICT;
  PRAGMA user_version = 1;
 `);
 function transaction(action) {
  sql.exec('BEGIN IMMEDIATE');
  try { const result = action(); sql.exec('COMMIT'); return result; }
  catch (error) { sql.exec('ROLLBACK'); throw error; }
 }
 function writeWorkspace(state, { deleteId, reset = false } = {}) {
  const { employees, ...metadata } = state;
  if (!reset) checkRoster(sql.prepare('SELECT id FROM employees').all().map(e => e.id), employees, deleteId);
  metadata.timezone ||= 'UTC';
  const current = sql.prepare('SELECT document FROM workspace WHERE id=1').get();
  metadata.revision = (current ? JSON.parse(current.document).revision || 0 : 0) + 1;
  sql.prepare('INSERT INTO workspace(id, document) VALUES(1, ?) ON CONFLICT(id) DO UPDATE SET document = excluded.document').run(JSON.stringify(metadata));
  const upsert = sql.prepare('INSERT INTO employees(id, name, email, profile) VALUES(?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, email=excluded.email, profile=excluded.profile');
  if (reset) sql.exec('DELETE FROM employees');
  if (deleteId) sql.prepare('DELETE FROM employees WHERE id = ?').run(deleteId);
  for (const e of employees) upsert.run(e.id, e.name, e.email, JSON.stringify(e));
  if (reset) sql.exec('UPDATE users SET employeeId = (SELECT id FROM employees WHERE lower(employees.email) = lower(users.email))');
 }
 function insertUser(user) {
  sql.prepare('INSERT INTO users(id, name, email, role, employeeId, salt, hash) VALUES(?, ?, ?, ?, ?, ?, ?)')
   .run(user.id, user.name, user.email.toLowerCase(), user.role, user.employeeId || null, user.salt, user.hash);
 }
 // Import the earlier JSON store only when initializing a new database.
 if (!sql.prepare('SELECT id FROM workspace WHERE id=1').get()) {
  try {
   const legacyFile = demo || file === ':memory:' ? null : path.join(path.dirname(file), 'store.json');
   const legacy = legacyFile && fs.existsSync(legacyFile) ? JSON.parse(fs.readFileSync(legacyFile, 'utf8')) : null;
   transaction(() => {
    writeWorkspace(legacy?.workspace || D.seed());
    for (const user of legacy?.users || []) insertUser(user);
   });
  } catch (error) { sql.close(); throw error; }
 }
 const store = {
  file, demo,
  openDemo: () => !demo && file !== ':memory:' && fs.existsSync(demoFile(file)) ? openDatabase(demoFile(file), { demo: true }) : null,
  close: () => sql.close(),
  users: () => sql.prepare('SELECT id, name, email, role, employeeId FROM users ORDER BY rowid').all(),
  findUser: email => sql.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE').get(email),
  user: id => sql.prepare('SELECT * FROM users WHERE id = ?').get(id),
  createUser: input => transaction(() => {
   const role = input.role || (store.users().some(u => !isDemoEmail(u.email)) ? 'member' : 'admin');
   const user = { ...input, role, employeeId: input.employeeId || null };
   insertUser(user); return user;
  }),
  updateUser: (id, role, employeeId) => transaction(() => {
   // A retired sample login can still have a legacy link until the owner reassigns it.
   if (!demo && employeeId) {
    const linked = sql.prepare('SELECT id,email FROM users WHERE employeeId = ?').get(employeeId);
    if (linked && isDemoEmail(linked.email)) sql.prepare('UPDATE users SET employeeId = NULL WHERE id = ?').run(linked.id);
   }
   return sql.prepare('UPDATE users SET role = ?, employeeId = ? WHERE id = ?').run(role, employeeId || null, id);
  }),
  employee: id => {
   const row = sql.prepare('SELECT profile FROM employees WHERE id = ?').get(id || '');
   return row ? JSON.parse(row.profile) : null;
  },
  metadata: () => JSON.parse(sql.prepare('SELECT document FROM workspace WHERE id=1').get().document),
  workspace: () => transaction(() => ({ ...store.metadata(), employees: sql.prepare('SELECT profile FROM employees ORDER BY rowid').all().map(e => JSON.parse(e.profile)) })),
  saveWorkspace: (state, checkRevision = false, deleteId) => transaction(() => {
   if (checkRevision && (state.revision || 0) !== (store.metadata().revision || 0)) {
    throw Object.assign(new Error('The workspace changed on the server. Reload the latest data before saving again.'), { status: 409 });
   }
   writeWorkspace(state, { deleteId });
   return store.metadata().revision;
  }),
  resetDemo: revision => transaction(() => {
   if (!demo) throw Object.assign(Error('Reset is only available in the demo.'), { status: 403 });
   if (revision !== store.metadata().revision) throw Object.assign(Error('Reload the demo before resetting.'), { status: 409 });
   writeWorkspace(D.seed(), { reset: true });
  }),
  applyDue: (now = new Date(), retryId) => transaction(() => {
   const state = { ...store.metadata(), employees: sql.prepare('SELECT profile FROM employees ORDER BY rowid').all().map(e => JSON.parse(e.profile)) };
   if (retryId) {
    const proposal = state.proposals.find(p => p.id === retryId);
    if (!proposal || proposal.status !== 'failed') throw Object.assign(new Error('Choose a failed request to retry.'), { status: 400 });
    proposal.status = 'approved';
    delete proposal.processingError;
   }
   const changed = D.applyDue(state, D.today(state.timezone || 'UTC', now), now.toISOString());
   if (changed || retryId) writeWorkspace(state);
   return changed;
  }),
  sessionUser: token => token ? sql.prepare('SELECT users.* FROM sessions JOIN users ON users.id=sessions.userId WHERE tokenHash = ? AND expires > ?').get(digest(token), Date.now()) : null,
  addSession: (token, userId, expires) => {
   sql.prepare('DELETE FROM sessions WHERE expires <= ?').run(Date.now());
   sql.prepare('INSERT INTO sessions(tokenHash,userId,expires) VALUES(?,?,?)').run(digest(token), userId, expires);
  },
  removeSession: token => { if (token) sql.prepare('DELETE FROM sessions WHERE tokenHash = ?').run(digest(token)); },
  consumeAttempt: (address, now) => transaction(() => {
   sql.prepare('DELETE FROM login_attempts WHERE expires <= ?').run(now);
   sql.prepare('INSERT INTO login_attempts(address,count,expires) VALUES(?,1,?) ON CONFLICT(address) DO UPDATE SET count = count + 1').run(address, now + 900000);
   return sql.prepare('SELECT count FROM login_attempts WHERE address = ?').get(address).count;
  })
 };
 return store;
}
module.exports = { openDatabase, defaultFile, demoFile };
