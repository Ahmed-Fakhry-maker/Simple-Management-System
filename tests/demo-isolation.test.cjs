const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { openDatabase } = require('../database.cjs');
const { seedDemo } = require('../seed-demo.cjs');
const accounts = require('../accounts.cjs');
const { logins } = require('../demo-credentials.json');

test('only isolated, working demo accounts are advertised and their changes stay in sample data', async t => {
 const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paylane-isolation-'));
 const file = path.join(dir,'private.sqlite');
 const db = openDatabase(file);
 const api = accounts(null,{db,scheduler:false});
 const server = http.createServer(api);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{
  await new Promise(resolve=>server.close(resolve));
  await api.close();
  fs.rmSync(dir,{recursive:true,force:true});
 });
 async function call(endpoint,method='GET',data,cookie,headers={}) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/${endpoint}`,{
   method,headers:{'Content-Type':'application/json',...(cookie ? {Cookie:cookie} : {}),...headers},
   body:data == null ? undefined : JSON.stringify(data)
  });
  return {status:res.status,body:await res.json(),cookie:res.headers.get('set-cookie')?.split(';')[0]};
 }
 const legacy = db.createUser({id:'old-demo',name:'Legacy',email:logins[0].email,role:'admin',salt:'unused',hash:'unused'});
 db.addSession('retired',legacy.id,Date.now()+60000);
 assert.equal((await call('workspace','GET',null,'paylane_session=retired')).status,401);
 assert.equal((await call('signin','POST',logins[0])).status,401);
 assert.equal((await call('signup','POST',logins[1])).status,409);
 const owner = await call('signup','POST',{email:'owner@example.test',name:'Owner',password:'private-workspace-123'});
 assert.equal(owner.body.user.role,'admin');
 assert.deepEqual((await call('session')).body.demoLogins,[]);
 const before = db.workspace();
 before.brand = 'Private team';
 before.proposals.push({id:'pending',employeeId:'emp-1',salary:555000,effectiveDate:'2099-01-01',status:'pending'});
 db.saveWorkspace(before,true);
 db.updateUser(legacy.id,'admin','emp-1');
 assert.equal((await call('users','PUT',{id:owner.body.user.id,role:'admin',employeeId:'emp-1'},owner.cookie)).status,200);
 assert.equal(db.user(legacy.id).employeeId,null);
 const state = db.workspace();
 const missing = {...state,employees:state.employees.slice(1)};
 assert.equal((await call('workspace','PUT',missing,owner.cookie)).status,409);
 const duplicate = {...state,employees:[...state.employees,state.employees[0]]};
 assert.equal((await call('workspace','PUT',duplicate,owner.cookie)).status,400);
 assert.deepEqual(db.workspace(),state);
 assert.equal(db.user(owner.body.user.id).employeeId,'emp-1');

 await seedDemo(file);
 const cards = (await call('session')).body.demoLogins;
 assert.deepEqual(cards.map(card=>card.email),logins.slice(0,2).map(login=>login.email));
 const demo = await call('signin','POST',cards[0]);
 const member = await call('signin','POST',cards[1]);
 assert.equal((await call('session','GET',null,demo.cookie)).body.demo,true);
 assert.equal((await call('session','GET',null,owner.cookie)).body.demo,false);
 assert.equal((await call('users','GET',null,demo.cookie)).body.users.length,13);
 assert.equal((await call('users','GET',null,owner.cookie)).body.users.length,1);
 assert.equal((await call('users','PUT',{id:owner.body.user.id,role:'member'},demo.cookie)).status,400);
 const sample = (await call('workspace','GET',null,demo.cookie)).body;
 assert.equal(sample.brand,'Paylane');
 assert.equal((await call('workspace','PUT',sample,owner.cookie,{'X-Paylane-Workspace':'demo'})).status,409);
 assert.equal((await call('workspace','PUT',state,demo.cookie,{'X-Paylane-Workspace':'private'})).status,409);
 assert.equal((await call('demo/reset','POST',{revision:sample.revision},member.cookie)).status,403);
 const deleted = await call('employees/emp-1','DELETE',{revision:sample.revision},demo.cookie);
 assert.equal(deleted.status,200);
 assert.equal((await call('me','GET',null,member.cookie)).body.employee,null);
 assert.equal((await call('demo/reset','POST',{revision:sample.revision},demo.cookie)).status,409);
 const reset = await call('demo/reset','POST',{revision:deleted.body.revision,brand:'Ignored',employees:[]},demo.cookie);
 assert.equal(reset.body.brand,'Paylane');
 assert.equal(reset.body.employees.length,12);
 assert.equal((await call('me','GET',null,member.cookie)).body.employee.id,'emp-1');
 assert.deepEqual(db.workspace(),state);
 assert.equal(db.user(owner.body.user.id).employeeId,'emp-1');
 const demoDb = db.openDemo();
 demoDb.updateUser(member.body.user.id,'admin','emp-1');
 demoDb.close();
 assert.deepEqual((await call('session')).body.demoLogins.map(c=>c.role),['admin']);
});
