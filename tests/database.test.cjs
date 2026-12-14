const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { openDatabase } = require('../database.cjs');
const { seedDemo } = require('../seed-demo.cjs');
const accounts = require('../accounts.cjs');
const D = require('../data.js');

test('legacy JSON data migrates once and employee links remain relational', t => {
 const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paylane-migration-'));
 t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
 const file = path.join(dir,'test.sqlite'), workspace = D.seed(); workspace.brand = 'Migrated company';
 const salt = 'legacy-salt', hash = crypto.scryptSync('legacy-password',salt,64).toString('hex');
 fs.writeFileSync(path.join(dir,'store.json'), JSON.stringify({workspace,users:[{id:'legacy',name:'Legacy Admin',email:'legacy@example.com',role:'admin',employeeId:'emp-1',salt,hash}]}));
 let db = openDatabase(file);
 assert.equal(db.findUser('LEGACY@example.com').hash,hash);
 assert.equal(db.workspace().brand,'Migrated company');
 const edited = db.workspace(); edited.employees[0].salary = 700000; db.saveWorkspace(edited);
 assert.equal(db.user('legacy').employeeId,'emp-1');
 db.close(); db = openDatabase(file);
 try {
  assert.equal(db.employee('emp-1').salary,700000); // Old JSON is not imported again.
  const before = db.workspace(), invalid = structuredClone(before);
  invalid.brand = 'Must roll back'; invalid.employees[0].name = null;
  assert.throws(() => db.saveWorkspace(invalid));
  assert.equal(db.workspace().brand,'Migrated company');
  const removed = db.workspace(); removed.employees = removed.employees.filter(e => e.id !== 'emp-1');
  assert.throws(() => db.saveWorkspace(removed), /employee is missing/);
  assert.equal(db.user('legacy').employeeId, 'emp-1');
  db.saveWorkspace(removed, true, 'emp-1');
  assert.equal(db.user('legacy').employeeId,null);
 } finally { db.close(); }
 assert.ok(fs.existsSync(path.join(dir,'store.json'))); // Source retained for backup.
});

test('seed creates usable admin and 12 linked employee logins without resetting accounts', async t => {
 const dir = fs.mkdtempSync(path.join(os.tmpdir(),'paylane-seed-')), file = path.join(dir,'test.sqlite');
 let api, server;
 t.after(async () => { if(server) await new Promise(resolve => server.close(resolve)); fs.rmSync(dir,{recursive:true,force:true}); });
 const first = await seedDemo(file), credentials = require('../demo-credentials.json');
 assert.equal(first.created,13);
 assert.equal((await seedDemo(file)).created,0);
 assert.notEqual(first.databaseFile, file);
 const primary = openDatabase(file);
 assert.equal(primary.users().length,0);
 const db = primary.openDemo();
 primary.close();
 assert.equal(db.users().filter(u => u.role === 'admin').length,1);
 assert.equal(db.users().filter(u => u.role === 'member' && u.employeeId).length,12);
 const employees = db.workspace().employees; db.close();
 api = accounts(file); server = http.createServer(api); server.on('close',() => api.close());
 await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
 const base = `http://127.0.0.1:${server.address().port}/api`;
 for (const login of credentials.logins) {
  const response = await fetch(base+'/signin',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(login)});
  assert.equal(response.status,200,login.email);
  const result = await response.json(); assert.equal(result.user.role,login.role);
  const cookie = response.headers.get('set-cookie').split(';')[0];
  const profile = await (await fetch(base+'/me',{headers:{Cookie:cookie}})).json();
  if(login.role === 'member') {
   assert.equal(profile.employee.id,employees.find(e => e.email === login.email).id);
   assert.equal((await fetch(base+'/workspace',{headers:{Cookie:cookie}})).status,403);
  } else assert.equal((await fetch(base+'/workspace',{headers:{Cookie:cookie}})).status,200);
 }
});
