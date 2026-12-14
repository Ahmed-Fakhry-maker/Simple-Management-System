const crypto = require('node:crypto');
const scrypt = require('node:util').promisify(crypto.scrypt);
const { Pool } = require('@neondatabase/serverless');
const { logins } = require('./demo-credentials.json');
const { openPostgres } = require('./postgres.cjs');

async function syncDemoCloud(connectionString, schema = 'paylane_demo') {
 if (process.env.PAYLANE_DEMO_ENABLED === '0') throw Error('Demo provisioning is disabled.');
 if (!connectionString) throw Error('DATABASE_URL is required.');
 const demo = await openPostgres(connectionString, {schema, demo:true, provision:true});
 await demo.close();
 const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 10000 });
 let client;
 try {
  client = await pool.connect();
  await client.query('BEGIN');
  await client.query(`SET LOCAL search_path TO "${schema}"`);
  await client.query('SELECT pg_advisory_xact_lock(703070, 1)');
  let created = 0;
  for (const login of logins) {
   let employeeId = null;
   if (login.role === 'member') {
    const records = (await client.query('SELECT id,name FROM employees WHERE lower(email)=lower($1)', [login.email])).rows;
    if (records.length !== 1 || records[0].name !== login.name) throw Error(`No matching demo employee for ${login.email}.`);
    employeeId = records[0].id;
   }
   const existing = (await client.query('SELECT * FROM users WHERE lower(email)=lower($1)', [login.email])).rows[0];
   if (existing) {
    const hash = await scrypt(login.password, existing.salt, 64);
    if (existing.name !== login.name || existing.role !== login.role || existing.employeeId !== employeeId || !crypto.timingSafeEqual(hash, Buffer.from(existing.hash, 'hex'))) {
     throw Error(`An existing account differs from the published demo login: ${login.email}. No accounts were changed.`);
    }
    continue;
   }
   const salt = crypto.randomBytes(16).toString('hex');
   const hash = (await scrypt(login.password, salt, 64)).toString('hex');
   await client.query('INSERT INTO users(id,name,email,role,"employeeId",salt,hash) VALUES($1,$2,$3,$4,$5,$6,$7)', [crypto.randomUUID(),login.name,login.email,login.role,employeeId,salt,hash]);
   created++;
  }
  await client.query('COMMIT');
  return { created, verified: logins.length };
 } catch (error) {
  if (client) await client.query('ROLLBACK').catch(() => {});
  throw error;
 } finally { client?.release(); await pool.end(); }
}
module.exports = { syncDemoCloud };
if (require.main === module) syncDemoCloud(process.env.DATABASE_URL)
 .then(result => console.log(JSON.stringify(result)))
 .catch(error => { console.error(error.message); process.exitCode = 1; });
