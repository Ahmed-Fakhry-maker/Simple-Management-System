const crypto = require('node:crypto');
const scrypt = require('node:util').promisify(crypto.scrypt);
const { openDatabase, defaultFile, demoFile } = require('./database.cjs');
const publishedLogins = require('./demo-credentials.json').logins;

async function seedDemo(file = defaultFile) {
 if (process.env.PAYLANE_DEMO_ENABLED === '0') throw Error('Demo provisioning is disabled.');
 const databaseFile = demoFile(file);
 const db = openDatabase(databaseFile, { demo: true });
 let created = 0;
 try {
  const employees = db.workspace().employees;
  for (const { name, email, role, password } of publishedLogins) {
   // Running the command again never changes existing passwords, roles or links.
   if (db.findUser(email)) continue;
   const employeeId = employees.find(e => e.email === email && e.name === name)?.id;
   if (role === 'member' && !employeeId) throw Error('Missing sample employee. Reset the demo before seeding.');
   const salt = crypto.randomBytes(16).toString('hex');
   const hash = (await scrypt(password, salt, 64)).toString('hex');
   db.createUser({ name, email, role, employeeId, id: crypto.randomUUID(), salt, hash });
   created++;
  }
  return { created, users: db.users().length, databaseFile };
 } finally { db.close(); }
}
module.exports = { seedDemo };
if (require.main === module) seedDemo(process.env.PAYLANE_DB_FILE || defaultFile)
 .then(result => console.log(JSON.stringify(result, null, 2)))
 .catch(error => { console.error(error.message); process.exitCode = 1; });
