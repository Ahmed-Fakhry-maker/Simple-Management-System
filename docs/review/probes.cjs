/* Review diagnostics: all writes use an isolated in-memory SQLite database.
 * This records current behavior; it is not a regression suite for desired behavior.
 * Run from the repository root: node docs/review/probes.cjs
 */
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { openDatabase } = require('../../database.cjs');
const accounts = require('../../accounts.cjs');
const D = require('../../data.js');
const source = fs.readFileSync(path.join(__dirname, '../../script.js'), 'utf8');

async function fixture(run) {
 const db = openDatabase(':memory:');
 const admin = db.createUser({id:'review-admin',name:'Review admin',email:'admin@example.test',salt:'unused',hash:'unused'});
 const token = crypto.randomBytes(32).toString('hex');
 db.addSession(token,admin.id,Date.now()+60000);
 const api = accounts(null,{db,scheduler:false});
 const server = http.createServer(api);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 async function call(endpoint,method='GET',body,cookie=`paylane_session=${token}`) {
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/${endpoint}`,{
   method,headers:{Cookie:cookie,'Content-Type':'application/json'},
   body:body===undefined?undefined:JSON.stringify(body)
  });
  return {status:response.status,body:await response.json()};
 }
 try { return await run({db,call,admin,token}); }
 finally { await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});api.close(); }
}
const observations=[];
async function observe(id,run) { observations.push({id,...await fixture(run)}); }

(async()=>{
 await observe('R02-reset-bypasses-salary-protection',async({db,call})=>{
  const state=db.workspace();state.resetDemo=true;state.employees[0].salary=1;state.employees[0].history=[];
  const result=await call('workspace','PUT',state);
  assert.equal(result.status,200);assert.equal(db.employee('emp-1').salary,1);
  return {status:result.status,salaryCents:db.employee('emp-1').salary,historyEntries:db.employee('emp-1').history.length};
 });
 await observe('R03-stored-html-injection',async({db,call})=>{
  const state=db.workspace();state.departments[0].color='red"><img src=x onerror="globalThis.__reviewXss=true">';
  const result=await call('workspace','PUT',state);assert.equal(result.status,200);
  const stored=db.workspace();
  const context=vm.createContext({state:stored,D,active:()=>stored.employees.filter(e=>e.status==='active'),heading:()=>'',icon:()=>'',money:String,esc:value=>String(value).replaceAll('<','&lt;').replaceAll('>','&gt;'),button:()=>''});
  vm.runInContext(source.slice(source.indexOf(' function departmentsPage()'),source.indexOf(' function profile(')),context);
  const html=context.departmentsPage();assert.ok(html.includes('<img src=x onerror="globalThis.__reviewXss=true">'));
  return {status:result.status,unescapedImageAndEventHandlerInRenderedHtml:true,browserExecutionTested:false};
 });
 await observe('R04-incomplete-record-validation',async({db,call})=>{
  const state=db.workspace();Object.assign(state.employees[0],{role:null,status:'unexpected',startDate:'not-a-date',departmentId:'missing',email:state.employees[1].email});
  state.departments[0].budget=-100;state.scenarios=[{id:'bad',name:'Bad inputs',percent:'not numeric',hires:-5}];
  const result=await call('workspace','PUT',state);assert.equal(result.status,200);
  return {status:result.status,invalidStatus:db.employee('emp-1').status,invalidRole:db.employee('emp-1').role,negativeBudget:db.metadata().departments[0].budget};
 });
 await observe('R04-duplicate-employee-ids',async({db,call})=>{
  const state=db.workspace();state.employees.push(structuredClone(state.employees[0]));
  const result=await call('workspace','PUT',state);assert.equal(result.status,200);
  return {status:result.status,submittedRecords:state.employees.length,persistedRecords:result.body.employees.length};
 });
 await observe('R05-new-approved-backdated-proposal',async({db,call})=>{
  const state=db.workspace();state.proposals.push({id:'review-proposal',employeeId:'emp-1',previousSalary:-999,salary:777777,effectiveDate:'2000-01-01',status:'approved'});
  const result=await call('workspace','PUT',state);assert.equal(result.status,200);assert.equal(db.employee('emp-1').salary,777777);
  return {status:result.status,salaryCents:db.employee('emp-1').salary,proposalStatus:result.body.proposals[0].status,reviewer:result.body.proposals[0].reviewedBy??null};
 });
 await observe('R05-archive-with-open-request',async({db,call})=>{
  const state=db.workspace();state.employees[0].status='archived';state.proposals.push({id:'open',employeeId:'emp-1',salary:550000,effectiveDate:'2099-01-01',status:'pending'});
  const result=await call('workspace','PUT',state);assert.equal(result.status,200);
  return {status:result.status,employeeStatus:db.employee('emp-1').status,proposalStatus:result.body.proposals[0].status};
 });
 await observe('R06-workspace-save-bypasses-delete-action',async({db,call})=>{
  const state=db.workspace();state.proposals.push({id:'orphan',employeeId:'emp-1',salary:550000,effectiveDate:'2099-01-01',status:'pending'});
  db.saveWorkspace(state);const next=db.workspace();next.employees=next.employees.filter(e=>e.id!=='emp-1');
  const result=await call('workspace','PUT',next);assert.equal(result.status,200);
  return {status:result.status,employeeRemoved:db.employee('emp-1')===null,orphanedProposal:result.body.proposals[0].employeeId,activityEntries:result.body.activity.length};
 });
 await observe('R07-editable-activity-history',async({db,call})=>{
  const state=db.workspace();D.log(state,'Original event');db.saveWorkspace(state);
  const next=db.workspace();next.activity=[{id:'forged',message:'Fabricated event',at:'1900-01-01'}];
  const result=await call('workspace','PUT',next);assert.equal(result.status,200);
  return {status:result.status,storedMessage:db.metadata().activity[0].message};
 });
 await observe('R08-concurrent-admin-demotions',async({db,call,admin})=>{
  const other=db.createUser({id:'other-admin',name:'Other admin',email:'other@example.test',role:'admin',salt:'unused',hash:'unused'});
  const otherToken=crypto.randomBytes(32).toString('hex');db.addSession(otherToken,other.id,Date.now()+60000);
  const results=await Promise.all([
   call('users','PUT',{id:other.id,role:'member'}),
   call('users','PUT',{id:admin.id,role:'member'},`paylane_session=${otherToken}`)
  ]);
  return {statuses:results.map(r=>r.status),remainingAdmins:db.users().filter(u=>u.role==='admin').length};
 });
 await observe('R09-queued-saves-after-server-salary-update',async({db,call})=>{
  const state=db.workspace(),messages=[];
  const context=vm.createContext({state,JSON,Array,Error,console,toast:m=>messages.push(m),$:()=>({open:false}),route:()=>{},window:{PaylaneAuth:{request:async(url,method,body)=>{
   const result=await call(url.replace('/api/',''),method,body);
   if(result.status>=400)throw Error(result.body.error);
   return result.body;
  }}}});
  const persistence=source.slice(source.indexOf(' const isWorkspace='),source.indexOf(' let currentPage='));
  vm.runInContext(persistence+`\nthis.run=async()=>{state.proposals.push({id:'queued',employeeId:'emp-1',salary:550000,effectiveDate:'2000-01-01',status:'approved'});persist();state.brand='Queued brand';persist();await saveQueue;return {saveFailed};};`,context);
  const result=await context.run();assert.equal(result.saveFailed,true);
  return {saveFailed:result.saveFailed,salaryCents:db.employee('emp-1').salary,persistedBrand:db.metadata().brand,error:messages.at(-1)};
 });
 await observe('R04-null-json-produces-500',async({call})=>{
  const result=await call('workspace','PUT',null);assert.equal(result.status,500);return {status:result.status};
 });
 console.log(JSON.stringify({scope:'Local memory database only; no production access or existing data changes',observations},null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
