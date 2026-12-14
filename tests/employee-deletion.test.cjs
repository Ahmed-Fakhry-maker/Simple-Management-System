const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const accounts = require('../accounts.cjs');
const { openDatabase } = require('../database.cjs');

test('only admins can delete employees, removing requests and unlinking accounts atomically', async t => {
 const db = openDatabase(':memory:');
 const api = accounts(null, { db, scheduler:false });
 const server = http.createServer(api);
 await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
 t.after(async () => { await new Promise(resolve => server.close(resolve)); api.close(); });
 async function call(endpoint, method='GET', data, cookie, extraHeaders={}) {
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/${endpoint}`, {
   method, headers:{'Content-Type':'application/json', ...(cookie ? {Cookie:cookie} : {}), ...extraHeaders},
   body:data === undefined ? undefined : JSON.stringify(data)
  });
  return {status:response.status, body:await response.json(), cookie:response.headers.get('set-cookie')?.split(';')[0]};
 }
 const admin = await call('signup','POST',{name:'Admin',email:'admin@example.test',password:'admin-password-123'});
 const member = await call('signup','POST',{name:'Member',email:'member@example.test',password:'member-password-123'});
 db.updateUser(member.body.user.id, 'member', 'emp-1');
 let state = db.workspace();
 const target = state.employees[0], other = structuredClone(state.employees[1]);
 state.proposals = ['pending','approved','applied','rejected','failed'].map((status,i) => ({
  id:`request-${i}`,employeeId:target.id,status,salary:550000,effectiveDate:'2099-01-01'
 }));
 const unrelated = {id:'unrelated',employeeId:other.id,status:'pending',salary:550000,effectiveDate:'2099-01-01'};
 state.proposals.push(unrelated);
 db.saveWorkspace(state);
 state = db.workspace();
 const endpoint = `employees/${target.id}`, input = {revision:state.revision};
 const simple = {...state, proposals: []};
 // Direct store writes must also protect links and reject duplicate IDs.
 assert.throws(()=>db.saveWorkspace({...simple,employees:simple.employees.slice(1)},true),/missing/);
 assert.throws(()=>db.saveWorkspace({...simple,employees:[...simple.employees,other]},true),/unique/);
 assert.equal((await call('workspace','PUT',{...state,resetDemo:true},admin.cookie)).status,400);
 assert.equal((await call('demo/reset','POST',input,admin.cookie)).status,403);
 assert.equal((await call(endpoint,'DELETE',input)).status,401);
 assert.equal((await call(endpoint,'DELETE',input,member.cookie)).status,403);
 assert.equal((await call(endpoint,'DELETE',input,admin.cookie,{Origin:'https://untrusted.example'})).status,403);
 assert.equal((await call(endpoint,'DELETE',{},admin.cookie)).status,400);
 assert.equal((await call(endpoint,'DELETE',null,admin.cookie)).status,400);
 assert.equal((await call(endpoint,'DELETE',{revision:state.revision-1},admin.cookie)).status,409);
 assert.equal((await call('employees/missing','DELETE',input,admin.cookie)).status,404);
 assert.equal((await call('employees/%E0%A4%A','DELETE',input,admin.cookie)).status,400);
 assert.deepEqual(db.workspace(),state);
 assert.equal(db.user(member.body.user.id).employeeId,target.id);

 const deleted = await call(endpoint,'DELETE',input,admin.cookie);
 assert.equal(deleted.status,200);
 assert.equal(deleted.body.employees.length,state.employees.length-1);
 assert.equal(deleted.body.employees.some(e => e.id === target.id),false);
 assert.deepEqual(deleted.body.proposals,[unrelated]);
 assert.deepEqual(deleted.body.employees.find(e => e.id === other.id),other);
 assert.equal(deleted.body.revision,state.revision+1);
 assert.equal(deleted.body.activity[0].message,`Deleted employee ${target.name}`);
 assert.equal(db.employee(target.id),null);
 assert.equal(db.user(member.body.user.id).employeeId,null);
 const personal = await call('me','GET',undefined,member.cookie);
 assert.equal(personal.status,200);
 assert.equal(personal.body.employee,null);
 assert.equal(personal.body.user.role,'member');
 assert.equal((await call(endpoint,'DELETE',{revision:deleted.body.revision},admin.cookie)).status,404);
 assert.equal((await call('workspace','PUT',{...state,proposals:[]},admin.cookie)).status,409);
 assert.equal(db.employee(target.id),null);

 // Archived employees can also be removed. Concurrent deletions cannot undo each other.
 state = db.workspace();state.employees[0].status='archived';db.saveWorkspace(state);
 state = db.workspace();
 const results = await Promise.all(state.employees.slice(0,2).map(e => call(`employees/${e.id}`,'DELETE',{revision:state.revision},admin.cookie)));
 assert.deepEqual(results.map(r => r.status).sort(),[200,409]);
 assert.equal(db.workspace().employees.length,state.employees.length-1);
});
