const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const { Pool } = require('@neondatabase/serverless');
const { openPostgres } = require('../postgres.cjs');
const accounts = require('../accounts.cjs');
const { syncDemoCloud } = require('../sync-demo-cloud.cjs');
const { logins } = require('../demo-credentials.json');

test('cloud database preserves accounts, permissions, revisions and exactly-once salary processing', { skip: !process.env.DATABASE_URL }, async t => {
 const schema = `paylane_test_${crypto.randomBytes(8).toString('hex')}`;
 const pool = new Pool({ connectionString: process.env.DATABASE_URL });
 await pool.query(`CREATE SCHEMA "${schema}"`);
 let db, second, server, api;
 t.after(async () => {
  if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  if (api) await api.close();
  else if (db) await db.close();
  if (second) await second.close();
  // Delete only this randomly named test schema, never application tables.
  assert.match(schema,/^paylane_test_[0-9a-f]{16}$/);
  await pool.query(`DROP SCHEMA IF EXISTS "${schema}_demo" CASCADE`);
  await pool.query(`DROP SCHEMA "${schema}" CASCADE`);
  await pool.end();
 });
 db = await openPostgres(process.env.DATABASE_URL, { schema, setupToken: 'private-test-code' });
 api = accounts(null, { db, scheduler: false, setupTokenRequired: true, secureCookie: true });
 server = http.createServer(api);
 await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
 async function call(endpoint, method='GET', data, cookie) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/${endpoint}`, { method, headers: { 'Content-Type':'application/json', ...(cookie ? {Cookie:cookie} : {}) }, body: data ? JSON.stringify(data) : undefined });
  return { status: res.status, body: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0], headers: res.headers };
 }
 assert.deepEqual((await call('session')).body, { user:null,setup:true,setupTokenRequired:true,demo:false,demoLogins:[] });
 const details = { name:'Cloud test',email:'admin@example.test',password:'test-password-only-123' };
 assert.equal((await call('signup','POST',details)).status,403);
 assert.equal((await db.users()).length,0);
 const first = await Promise.all([
  call('signup','POST',{...details,setupToken:'private-test-code'}),
  call('signup','POST',{...details,email:'member@example.test',setupToken:'private-test-code',role:'admin'})
 ]);
 assert.ok(first.every(r => r.status === 200));
 const admin = first.find(r => r.body.user.role === 'admin'), member = first.find(r => r.body.user.role === 'member');
 assert.ok(admin); assert.ok(member);
 assert.match(admin.headers.get('set-cookie'),/; Secure/);
 assert.equal((await call('workspace','GET',null,member.cookie)).status,403);
 assert.equal((await call('signup','POST',{...details,setupToken:'private-test-code'})).status,409);
 assert.equal((await call('users','PUT',{id:member.body.user.id,role:'member',employeeId:'emp-1'},admin.cookie)).status,200);
 assert.equal((await call('me?employeeId=emp-2','GET',null,member.cookie)).body.employee.id,'emp-1');
 const state = (await call('workspace','GET',null,admin.cookie)).body;
 assert.equal(state.employees.length,12);
 const invalid = structuredClone(state); invalid.brand='Must roll back'; invalid.employees[0].name=null;
 await assert.rejects(db.saveWorkspace(invalid,true));
 assert.equal((await db.workspace()).brand,state.brand);
 second = await openPostgres(process.env.DATABASE_URL,{schema,setupToken:'private-test-code'});
 assert.equal((await second.sessionUser(admin.cookie.split('=')[1])).role,'admin');
 const one = structuredClone(state), two = structuredClone(state);
 one.brand='Concurrent one'; two.brand='Concurrent two';
 const competing = await Promise.allSettled([db.saveWorkspace(one,true),second.saveWorkspace(two,true)]);
 assert.equal(competing.filter(r => r.status === 'fulfilled').length,1);
 assert.equal(competing.find(r => r.status === 'rejected').reason.status,409);
 const scheduled = await db.workspace();
 scheduled.proposals.push({id:'cloud-salary',employeeId:'emp-1',previousSalary:500000,salary:550000,effectiveDate:'2031-01-01',createdAt:'2030-12-01',reason:'Cloud test',status:'approved'});
 await db.saveWorkspace(scheduled,true);
 await Promise.all([db.applyDue(new Date('2031-01-01Z')),second.applyDue(new Date('2031-01-01Z'))]);
 const applied = await second.workspace();
 assert.equal(applied.proposals.at(-1).status,'applied');
 assert.equal(applied.proposals.at(-1).attempts,1);
 assert.equal(applied.employees[0].salary,550000);
 assert.equal(applied.employees[0].history.length,2);
 const incomplete = structuredClone(applied);
 incomplete.employees.shift();
 assert.equal((await call('workspace','PUT',incomplete,admin.cookie)).status,409);
 const duplicate = structuredClone(applied);
 duplicate.employees.push(duplicate.employees[0]);
 assert.equal((await call('workspace','PUT',duplicate,admin.cookie)).status,400);
 assert.deepEqual(await db.workspace(),applied);
 assert.equal((await db.user(member.body.user.id)).employeeId,'emp-1');
 assert.equal((await call('demo/reset','POST',{revision:applied.revision},admin.cookie)).status,403);

 // Provision only the paired throwaway demo schema and verify independent sessions and writes.
 assert.equal((await syncDemoCloud(process.env.DATABASE_URL,schema+'_demo')).created,13);
 const available = (await call('session')).body.demoLogins;
 assert.deepEqual(available.map(l=>l.email),logins.slice(0,2).map(l=>l.email));
 const sample = await call('signin','POST',available[0]);
 assert.equal(sample.status,200);
 assert.equal((await call('session','GET',null,sample.cookie)).body.demo,true);
 assert.equal((await call('users','GET',null,sample.cookie)).body.users.length,13);
 const demo = (await call('workspace','GET',null,sample.cookie)).body;
 assert.equal(demo.brand,'Paylane');
 const removed = await call('employees/emp-1','DELETE',{revision:demo.revision},sample.cookie);
 assert.equal(removed.status,200);
 const restored = await call('demo/reset','POST',{revision:removed.body.revision},sample.cookie);
 assert.equal(restored.status,200);
 assert.equal(restored.body.employees.length,12);
 assert.deepEqual(await db.workspace(),applied);
 assert.equal((await call('employees/emp-1','DELETE',{revision:applied.revision},member.cookie)).status,403);
 assert.equal((await call('employees/emp-1','DELETE',{revision:applied.revision-1},admin.cookie)).status,409);
 const deleted = await call('employees/emp-1','DELETE',{revision:applied.revision},admin.cookie);
 assert.equal(deleted.status,200);
 assert.equal(deleted.body.employees.some(e => e.id === 'emp-1'),false);
 assert.equal(deleted.body.proposals.some(p => p.employeeId === 'emp-1'),false);
 assert.equal(await second.employee('emp-1'),null);
 assert.equal((await second.user(member.body.user.id)).employeeId,null);
 assert.equal((await call('me','GET',null,member.cookie)).body.employee,null);
 assert.equal((await call('signout','POST',{},member.cookie)).status,200);
 assert.equal((await call('me','GET',null,member.cookie)).status,401);
});

test('private scheduler rejects invalid runs before opening the database', async () => {
 const handler = require('../api/salary-schedule.js');
 const response = { writeHead(status) { this.status=status; }, end(body) { this.body=JSON.parse(body); } };
 await handler({method:'POST',headers:{}},response);
 assert.equal(response.status,400);
 assert.deepEqual(response.body,{error:'Invalid scheduled run'});
});
