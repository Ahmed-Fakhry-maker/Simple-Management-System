const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const scrypt = require('node:util').promisify(crypto.scrypt);
const { openDatabase, defaultFile } = require('./database.cjs');
const publishedLogins = require('./demo-credentials.json').logins;

async function seedDemo(file = defaultFile) {
 const db = openDatabase(file);
 const credentialsFile = path.join(path.dirname(file), 'demo-credentials.json');
 const logins = fs.existsSync(credentialsFile) ? JSON.parse(fs.readFileSync(credentialsFile, 'utf8')).logins : [];
 let created = 0;
 try {
  const employees = db.workspace().employees;
  const accounts = [{ name: 'Workspace Admin', email: 'workspace.admin@paylane.com', role: 'admin', employeeId: null },
   ...employees.map(e => ({ name: e.name, email: e.email.toLowerCase(), role: 'member', employeeId: e.id }))];
  for (const input of accounts) {
   // Running the command again never changes existing passwords, roles or links.
   if (db.findUser(input.email)) continue;
   const password = publishedLogins.find(login => login.email === input.email)?.password || crypto.randomBytes(18).toString('base64url');
   const salt = crypto.randomBytes(16).toString('hex');
   const hash = (await scrypt(password, salt, 64)).toString('hex');
   db.createUser({ ...input, id: crypto.randomUUID(), salt, hash });
   logins.push({ name: input.name, email: input.email, role: input.role, password });
   // Save after each account so an interrupted run retains the generated logins.
   fs.writeFileSync(credentialsFile, JSON.stringify({ note: 'Local demo credentials. Keep this file private; it is excluded from Git and is never served by the app.', logins }, null, 2) + '\n', { mode: 0o600 });
   created++;
  }
  return { created, users: db.users().length, credentialsFile, databaseFile: file };
 } finally { db.close(); }
}
module.exports = { seedDemo };
if (require.main === module) seedDemo(process.env.PAYLANE_DB_FILE || defaultFile)
 .then(result => console.log(JSON.stringify(result, null, 2)))
 .catch(error => { console.error(error.message); process.exitCode = 1; });
