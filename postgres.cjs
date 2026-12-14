const crypto = require('node:crypto');
const { Pool } = require('@neondatabase/serverless');
const D = require('./data.js');
const { checkRoster, demoEmails } = require('./workspace-rules.cjs');

const digest = token => crypto.createHash('sha256').update(token).digest('hex');
const publicColumns = 'id, name, email, role, "employeeId"';

async function openPostgres(connectionString, { schema = 'public', setupToken, demo = false, provision = false } = {}) {
 if (!connectionString) throw Error('DATABASE_URL is required on Vercel.');
 if (!/^[a-z_][a-z0-9_]*$/.test(schema)) throw Error('Invalid database schema.');
 if (demo && !schema.endsWith('_demo')) throw Error('Demo accounts require a dedicated demo schema.');
 const demoSchema = schema === 'public' ? 'paylane_demo' : schema + '_demo';
 const pool = new Pool({ connectionString, max: 2, connectionTimeoutMillis: 10000 });
 async function transaction(action) {
  const client = await pool.connect();
  try {
   await client.query('BEGIN');
   await client.query(`SET LOCAL search_path TO "${schema}"`);
   // All mutations share this transaction lock, including first-admin creation.
   await client.query('SELECT pg_advisory_xact_lock(703070, 1)');
   const result = await action(client);
   await client.query('COMMIT');
   return result;
  } catch (error) {
   await client.query('ROLLBACK').catch(() => {});
   throw error;
  } finally { client.release(); }
 }
 async function query(text, values) {
  const client = await pool.connect();
  try {
   await client.query(`SET search_path TO "${schema}"`);
   return await client.query(text, values);
  } finally { client.release(); }
 }
 const metadata = async client => (await client.query('SELECT document FROM workspace WHERE id=1')).rows[0].document;
 const workspace = async client => ({ ...await metadata(client), employees: (await client.query('SELECT profile FROM employees ORDER BY position, id')).rows.map(e => e.profile) });
 async function writeWorkspace(client, state, { deleteId, reset = false } = {}) {
  const { employees, ...document } = state;
  if (!reset) checkRoster((await client.query('SELECT id FROM employees')).rows.map(e => e.id), employees, deleteId);
  const previous = (await client.query('SELECT document FROM workspace WHERE id=1')).rows[0];
  document.timezone ||= 'UTC';
  document.revision = (previous?.document.revision || 0) + 1;
  await client.query('INSERT INTO workspace(id,document) VALUES(1,$1) ON CONFLICT(id) DO UPDATE SET document=EXCLUDED.document', [JSON.stringify(document)]);
  if (reset) await client.query('DELETE FROM employees');
  if (deleteId) await client.query('DELETE FROM employees WHERE id=$1', [deleteId]);
  for (const [position, employee] of employees.entries()) {
   await client.query('INSERT INTO employees(id,name,email,profile,position) VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO UPDATE SET name=EXCLUDED.name,email=EXCLUDED.email,profile=EXCLUDED.profile,position=EXCLUDED.position', [employee.id, employee.name, employee.email, JSON.stringify(employee), position]);
  }
  if (reset) await client.query('UPDATE users SET "employeeId" = (SELECT id FROM employees WHERE lower(employees.email) = lower(users.email))');
  return document.revision;
 }
 try {
  await transaction(async client => {
   if (demo && provision) await client.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
   await client.query(`CREATE TABLE IF NOT EXISTS workspace (id integer PRIMARY KEY CHECK(id=1), document jsonb NOT NULL);
    CREATE TABLE IF NOT EXISTS employees (id text PRIMARY KEY, name text NOT NULL, email text NOT NULL, profile jsonb NOT NULL, position integer NOT NULL);
    CREATE TABLE IF NOT EXISTS users (id text PRIMARY KEY, name text NOT NULL, email text NOT NULL, role text NOT NULL CHECK(role IN ('admin','member')), "employeeId" text UNIQUE REFERENCES employees(id) ON DELETE SET NULL, salt text NOT NULL, hash text NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users(lower(email));
    CREATE TABLE IF NOT EXISTS sessions ("tokenHash" text PRIMARY KEY, "userId" text NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires bigint NOT NULL);
    CREATE INDEX IF NOT EXISTS sessions_expiration ON sessions(expires);
    CREATE TABLE IF NOT EXISTS login_attempts (address text PRIMARY KEY, count integer NOT NULL, expires bigint NOT NULL);`);
   if (!(await client.query('SELECT id FROM workspace WHERE id=1')).rowCount) await writeWorkspace(client, D.seed());
  });
 } catch (error) { await pool.end(); throw error; }
 const store = {
  demo,
  openDemo: async () => {
   if (demo || !(await query('SELECT to_regclass($1) AS name', [demoSchema + '.workspace'])).rows[0].name) return null;
   return openPostgres(connectionString, { schema: demoSchema, demo: true });
  },
  close: () => pool.end(),
  users: async () => (await query(`SELECT ${publicColumns} FROM users ORDER BY name,id`)).rows,
  findUser: async email => (await query('SELECT * FROM users WHERE lower(email)=lower($1)', [email])).rows[0],
  user: async id => (await query('SELECT * FROM users WHERE id=$1', [id])).rows[0],
  createUser: (input, suppliedSetupToken) => transaction(async client => {
   const first = !demo && !(await client.query('SELECT id FROM users WHERE lower(email) <> ALL($1::text[]) LIMIT 1', [demoEmails])).rowCount;
   if (first && (!setupToken || !suppliedSetupToken || digest(suppliedSetupToken) !== digest(setupToken))) {
    throw Object.assign(Error('Enter the private setup code to create the administrator account.'), { status: 403 });
   }
   const user = { ...input, role: demo ? input.role : first ? 'admin' : 'member', employeeId: demo ? input.employeeId : null };
   await client.query('INSERT INTO users(id,name,email,role,"employeeId",salt,hash) VALUES($1,$2,$3,$4,$5,$6,$7)', [user.id,user.name,user.email.toLowerCase(),user.role,user.employeeId,user.salt,user.hash]);
   return user;
  }),
  updateUser: (id, role, employeeId) => transaction(async client => {
   if (!demo && employeeId) await client.query('UPDATE users SET "employeeId"=NULL WHERE "employeeId"=$1 AND lower(email)=ANY($2::text[])', [employeeId,demoEmails]);
   return client.query('UPDATE users SET role=$2,"employeeId"=$3 WHERE id=$1', [id,role,employeeId]);
  }),
  employee: async id => (await query('SELECT profile FROM employees WHERE id=$1', [id || ''])).rows[0]?.profile || null,
  metadata: () => transaction(metadata),
  workspace: () => transaction(workspace),
  saveWorkspace: (state, checkRevision = false, deleteId) => transaction(async client => {
   if (checkRevision && (state.revision || 0) !== (await metadata(client)).revision) throw Object.assign(Error('The workspace changed on the server. Reload the latest data before saving again.'), { status: 409 });
   return writeWorkspace(client,state,{deleteId});
  }),
  resetDemo: revision => transaction(async client => {
   if (!demo) throw Object.assign(Error('Reset is only available in the demo.'), { status: 403 });
   if (revision !== (await metadata(client)).revision) throw Object.assign(Error('Reload the demo before resetting.'), { status: 409 });
   await writeWorkspace(client, D.seed(), {reset:true});
  }),
  applyDue: (now = new Date(), retryId) => transaction(async client => {
   const state = await workspace(client);
   if (retryId) {
    const proposal = state.proposals.find(p => p.id === retryId);
    if (!proposal || proposal.status !== 'failed') throw Object.assign(Error('Choose a failed request to retry.'), { status: 400 });
    proposal.status = 'approved'; delete proposal.processingError;
   }
   const changed = D.applyDue(state, D.today(state.timezone || 'UTC',now), now.toISOString());
   if (changed || retryId) await writeWorkspace(client,state);
   return changed;
  }),
  sessionUser: async token => token ? (await query('SELECT users.* FROM sessions JOIN users ON users.id=sessions."userId" WHERE "tokenHash"=$1 AND expires>$2', [digest(token),Date.now()])).rows[0] : null,
  addSession: (token, userId, expires) => transaction(async client => {
   await client.query('DELETE FROM sessions WHERE expires<=$1', [Date.now()]);
   await client.query('INSERT INTO sessions("tokenHash","userId",expires) VALUES($1,$2,$3)', [digest(token),userId,expires]);
  }),
  removeSession: token => token ? query('DELETE FROM sessions WHERE "tokenHash"=$1', [digest(token)]) : undefined,
  consumeAttempt: (address, now) => transaction(async client => {
   await client.query('DELETE FROM login_attempts WHERE expires<=$1', [now]);
   return (await client.query('INSERT INTO login_attempts(address,count,expires) VALUES($1,1,$2) ON CONFLICT(address) DO UPDATE SET count=login_attempts.count+1 RETURNING count', [address,now+900000])).rows[0].count;
  })
 };
 return store;
}
module.exports = { openPostgres };
