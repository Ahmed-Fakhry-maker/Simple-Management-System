const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { DatabaseSync } = require('node:sqlite');
const { setTimeout: delay } = require('node:timers/promises');
const { openDatabase } = require('../database.cjs');
const accounts = require('../accounts.cjs');
const D = require('../data.js');
function fixture(t) {
 const dir = fs.mkdtempSync(path.join(os.tmpdir(),'paylane-scheduler-'));
 const file = path.join(dir,'test.sqlite'), db = openDatabase(file);
 const fixture={db,file};
 t.after(async()=>{if(fixture.beforeClose)await fixture.beforeClose();db.close();fs.rmSync(dir,{recursive:true,force:true});});
 return fixture;
}
function proposal(id='scheduled', extra={}) {
 return {id,employeeId:'emp-1',previousSalary:500000,salary:550000,effectiveDate:'2027-01-01',createdAt:'2026-12-01',reason:'Annual review',status:'approved',...extra};
}
test('timezone dates follow local midnight including daylight-saving boundaries',()=>{
 assert.equal(D.today('Africa/Cairo',new Date('2026-12-31T21:59:59Z')),'2026-12-31');
 assert.equal(D.today('Africa/Cairo',new Date('2026-12-31T22:00:00Z')),'2027-01-01');
 assert.equal(D.today('America/New_York',new Date('2027-03-14T06:59:59Z')),'2027-03-14');
 assert.equal(D.today('America/New_York',new Date('2027-03-14T07:00:00Z')),'2027-03-14');
});
test('timer applies at workspace midnight without requests or browsers and stops on close',async t=>{
 const {db,file}=fixture(t),s=db.workspace();s.timezone='Africa/Cairo';
 s.proposals=[proposal(),proposal('future',{employeeId:'emp-2',effectiveDate:'2027-01-02'}),proposal('pending',{employeeId:'emp-3',status:'pending'}),proposal('rejected',{employeeId:'emp-4',status:'rejected'})];db.saveWorkspace(s);
 let now=new Date('2026-12-31T21:59:59Z');const api=accounts(file,{intervalMs:20,now:()=>now});
 try {
  assert.equal(db.workspace().proposals[0].status,'approved');
  now=new Date('2026-12-31T22:00:00Z');
  const deadline=Date.now()+3000;
  while(db.workspace().proposals[0].status!=='applied'&&Date.now()<deadline)await delay(20);
  const result=db.workspace();assert.equal(result.employees[0].salary,550000);
  assert.equal(result.proposals[0].appliedAt,now.toISOString());assert.equal(result.proposals[0].attempts,1);
  assert.deepEqual(result.proposals.slice(1).map(p=>p.status),['approved','pending','rejected']);
  await delay(50);assert.equal(db.employee('emp-1').history.length,2);
 }finally{api.close();}
 const after=db.workspace();after.proposals.push(proposal('closed',{employeeId:'emp-5'}));db.saveWorkspace(after);
 await delay(50);assert.equal(db.workspace().proposals.at(-1).status,'approved');
});
test('startup catches overdue changes and separate workers cannot duplicate application',t=>{
 const {db,file}=fixture(t),s=db.workspace();s.proposals=[proposal()];db.saveWorkspace(s);
 for(let i=0;i<2;i++){const api=accounts(file,{now:()=>new Date('2027-02-01Z')});api.close();}
 assert.equal(db.employee('emp-1').history.length,2);assert.equal(db.workspace().proposals[0].attempts,1);
 const worker=openDatabase(file);try{assert.equal(worker.applyDue(new Date('2027-02-02Z')),false);}finally{worker.close();}
});
test('failed changes preserve salaries and retry safely after fixing employee status',t=>{
 const {db}=fixture(t),s=db.workspace();s.employees[0].status='archived';s.proposals=[proposal()];db.saveWorkspace(s);
 db.applyDue(new Date('2027-01-01Z'));let saved=db.workspace();
 assert.equal(saved.proposals[0].status,'failed');assert.match(saved.proposals[0].processingError,/Restore/);
 assert.equal(saved.employees[0].salary,500000);assert.equal(saved.employees[0].history.length,1);
 assert.equal(db.applyDue(new Date('2027-01-02Z')),false);
 saved.employees[0].status='active';db.saveWorkspace(saved);db.applyDue(new Date('2027-01-02Z'),'scheduled');
 saved=db.workspace();assert.equal(saved.proposals[0].status,'applied');assert.equal(saved.proposals[0].attempts,2);
 assert.equal(saved.proposals[0].processingError,undefined);assert.equal(saved.employees[0].history.length,2);
 assert.throws(()=>db.applyDue(new Date('2027-01-02Z'),'scheduled'),/failed request/);
});
test('write failure rolls salary, history, status and activity back together; next check recovers',t=>{
 const {db,file}=fixture(t),s=db.workspace();s.proposals=[proposal()];db.saveWorkspace(s);const before=db.workspace();
 const sql=new DatabaseSync(file);
 try{
  sql.exec("CREATE TRIGGER block_update BEFORE UPDATE ON employees BEGIN SELECT RAISE(ABORT, 'simulated disk failure'); END;");
  assert.throws(()=>db.applyDue(new Date('2027-01-01Z')),/simulated disk failure/);
  assert.deepEqual(db.workspace(),before);
  sql.exec('DROP TRIGGER block_update;');db.applyDue(new Date('2027-01-01Z'));
  assert.equal(db.workspace().proposals[0].status,'applied');assert.equal(db.employee('emp-1').history.length,2);
 }finally{sql.close();}
});
test('API rejects stale saves, invalid timezones, forged processing and member retries',async t=>{
 const f=fixture(t),{db,file}=f,api=accounts(file),server=http.createServer(api);
 server.on('close',()=>api.close());await new Promise(r=>server.listen(0,'127.0.0.1',r));
 f.beforeClose=()=>new Promise(r=>{server.close(r);server.closeAllConnections();});
 const base=`http://127.0.0.1:${server.address().port}/api`;
 async function call(endpoint,method='GET',data,cookie){const res=await fetch(base+endpoint,{method,headers:{'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:data?JSON.stringify(data):undefined});return {status:res.status,body:await res.json(),cookie:res.headers.get('set-cookie')?.split(';')[0]};}
 const admin=await call('/signup','POST',{name:'Admin',email:'admin@test.com',password:'long-password-123'});
 const member=await call('/signup','POST',{name:'Member',email:'member@test.com',password:'long-password-123'});
 assert.equal((await call('/compensation/retry','POST',{id:'scheduled'},member.cookie)).status,403);
 let s=(await call('/workspace','GET',null,admin.cookie)).body;
 assert.equal((await call('/workspace','PUT',{...s,timezone:'Invalid/Zone'},admin.cookie)).status,400);
 assert.equal((await call('/workspace','PUT',{...s,proposals:[proposal('forged',{status:'applied'})]},admin.cookie)).status,409);
 const stale=structuredClone(s);s.proposals=[proposal('scheduled',{effectiveDate:'2020-01-01'})];
 let result=await call('/workspace','PUT',s,admin.cookie);assert.equal(result.status,200);assert.equal(result.body.proposals[0].status,'applied');
 assert.equal((await call('/workspace','PUT',stale,admin.cookie)).status,409);
 s=result.body;s.brand='New brand';result=await call('/workspace','PUT',s,admin.cookie);assert.equal(result.status,200);assert.equal(db.employee('emp-1').salary,550000);
 s=result.body;s.employees[1].status='archived';s.proposals.push(proposal('retry',{employeeId:'emp-2',effectiveDate:'2020-01-01'}));
 result=await call('/workspace','PUT',s,admin.cookie);assert.equal(result.body.proposals.at(-1).status,'failed');
 s=result.body;s.employees[1].status='active';await call('/workspace','PUT',s,admin.cookie);
 result=await call('/compensation/retry','POST',{id:'retry'},admin.cookie);assert.equal(result.status,200);assert.equal(result.body.proposals.at(-1).status,'applied');
 assert.equal((await call('/compensation/retry','POST',{id:'retry'},admin.cookie)).status,400);
 await call('/users','PUT',{id:member.body.user.id,role:'member',employeeId:'emp-2'},admin.cookie);
 const personal=await call('/me','GET',null,member.cookie);assert.equal(personal.body.employee.salary,550000);assert.equal(personal.body.employee.history.length,2);
});
