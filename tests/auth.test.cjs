const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const accounts = require('../accounts.cjs');
const { openDatabase } = require('../database.cjs');
test('accounts persist and permissions protect corporate and personal records', async t => {
 const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paylane-auth-')), file = path.join(dir, 'test.sqlite');
 let server, api;
 async function start() { api = accounts(file); server = http.createServer(api); server.on('close', () => api.close()); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); }
 await start();
 t.after(async () => { await new Promise(resolve => server.close(resolve)); fs.rmSync(dir, { recursive:true, force:true }); });
 async function call(endpoint, method='GET', data, cookie) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/${endpoint}`, { method, headers: { ...(cookie ? { Cookie:cookie } : {}), ...(data ? {'Content-Type':'application/json'} : {}) }, body:data ? JSON.stringify(data) : undefined });
  return { status:res.status, body:await res.json(), cookie:res.headers.get('set-cookie')?.split(';')[0], headers:res.headers };
 }
 assert.equal((await call('session')).body.setup, true);
 assert.equal((await call('workspace')).status, 401);
 const admin = await call('signup','POST',{name:'Admin',email:'admin@test.com',password:'admin-password-123',role:'member'});
 assert.equal(admin.body.user.role, 'admin'); assert.match(admin.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
 const member = await call('signup','POST',{name:'Member',email:'member@test.com',password:'member-password-123',role:'admin',employeeId:'emp-1'});
 assert.equal(member.body.user.role,'member'); assert.equal(member.body.user.employeeId,null);
 assert.equal((await call('signup','POST',{name:'Duplicate',email:'MEMBER@test.com',password:'another-password'})).status,409);
 for (const endpoint of ['workspace','users']) assert.equal((await call(endpoint,'GET',null,member.cookie)).status,403);
 assert.equal((await call('workspace','PUT',{},member.cookie)).status,403);
 assert.equal((await call('users','PUT',{id:member.body.user.id,role:'admin'},member.cookie)).status,403);
 assert.equal((await call('me','GET',null,member.cookie)).body.employee,null);
 const workspace = (await call('workspace','GET',null,admin.cookie)).body;
 assert.equal(workspace.employees.length,12);
 assert.equal((await call('users','PUT',{id:member.body.user.id,role:'member',employeeId:'emp-1'},admin.cookie)).status,200);
 const personal = (await call('me','GET',null,member.cookie)).body;
 assert.equal(personal.employee.id,'emp-1'); assert.equal(personal.employees,undefined); assert.equal(personal.departments,undefined);
 assert.equal((await call('users','PUT',{id:admin.body.user.id,role:'member'},admin.cookie)).status,400);
 assert.equal((await call('users','PUT',{id:admin.body.user.id,role:'admin',employeeId:'emp-1'},admin.cookie)).status,400);
 workspace.brand='Example Corporation';
 assert.equal((await call('workspace','PUT',workspace,admin.cookie)).status,200);
 assert.equal((await call('signin','POST',{email:'admin@test.com',password:'wrong-password'})).status,401);
 assert.equal((await call('signout','POST',{},member.cookie)).status,200);
 assert.equal((await call('me','GET',null,member.cookie)).status,401);
 assert.equal(fs.readFileSync(file).includes(Buffer.from('admin-password-123')),false);
 await new Promise(resolve => server.close(resolve)); await start();
 assert.equal((await call('workspace','GET',null,admin.cookie)).status,200);
 const login = await call('signin','POST',{email:'ADMIN@test.com',password:'admin-password-123'});
 assert.equal(login.status,200);
 assert.equal((await call('workspace','GET',null,login.cookie)).body.brand,'Example Corporation');
 // Role changes take effect for existing sessions, rather than trusting the browser.
 const loginMember = await call('signin','POST',{email:'member@test.com',password:'member-password-123'});
 await call('users','PUT',{id:member.body.user.id,role:'admin',employeeId:'emp-1'},login.cookie);
 assert.equal((await call('users','GET',null,loginMember.cookie)).status,200);
 await call('users','PUT',{id:member.body.user.id,role:'member',employeeId:'emp-1'},login.cookie);
 assert.equal((await call('users','GET',null,loginMember.cookie)).status,403);
 // An employeeId supplied in a URL does not select another employee's record.
 assert.equal((await call('me?employeeId=emp-2','GET',null,loginMember.cookie)).body.employee.id,'emp-1');
 // Separate API instances query shared SQL state rather than keeping stale snapshots.
 const db = openDatabase(file);
 const shared = db.workspace(); shared.brand = 'Shared database'; db.saveWorkspace(shared); db.close();
 assert.equal((await call('workspace','GET',null,login.cookie)).body.brand,'Shared database');
});
