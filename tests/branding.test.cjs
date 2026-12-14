const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const D = require('../data.js');

// Exercise the actual browser persistence code with both server response contracts.
function browserSaves({ acknowledgementOnly=false, malformed=false, processDue=false }={}) {
 const source=fs.readFileSync(path.join(__dirname,'..','script.js'),'utf8');
 const persistence=source.slice(source.indexOf(' const isWorkspace='),source.indexOf(" let currentPage="));
 let stored={...D.seed(),revision:1},reads=0;
 const messages=[],renders=[];
 const context=vm.createContext({
  state:structuredClone(stored),JSON,Array,Error,console,
  toast:message=>messages.push(message),
  $:()=>({open:false}),
  route:()=>renders.push(context.state.proposals.filter(p=>p.status==='pending').length),
  window:{PaylaneAuth:{request:async(url,method,snapshot)=>{
   if(method==='PUT'){
    assert.equal(snapshot.revision,stored.revision);
    assert.deepEqual(snapshot.employees[0].history,stored.employees[0].history);
    assert.equal(snapshot.employees[0].salary,stored.employees[0].salary);
    stored=structuredClone(snapshot);stored.revision++;
    if(processDue && D.applyDue(stored,'2026-12-14'))stored.revision++;
    return malformed?{ok:true}:acknowledgementOnly?{ok:true}:structuredClone(stored);
   }
   reads++;
   return malformed?{ok:true}:structuredClone(stored);
  }}}
 });
 vm.runInContext(persistence+`\nthis.changeBrand=async brand=>{state.brand=brand;persist('Brand updated');await saveQueue;};this.flush=async()=>{await saveQueue;};`,context);
 return {context,messages,renders,getStored:()=>stored,getReads:()=>reads};
}
test('an immediate approval and two queued edits preserve salary, history, activity and the latest name',async()=>{
 const b=browserSaves({processDue:true});
 b.context.state.proposals=[{id:'due',status:'approved',employeeId:'emp-1',salary:555000,effectiveDate:'2026-12-14',reason:'Review'}];
 D.log(b.context.state,'Approved');
 const approval=b.context.changeBrand('Paylane');
 D.log(b.context.state,'Renamed');
 await Promise.all([approval,b.context.changeBrand('One'),b.context.changeBrand('Two')]);
 const saved=b.getStored();
 assert.equal(saved.brand,'Two');
 assert.equal(saved.employees[0].salary,555000);
 assert.equal(saved.employees[0].history.length,2);
 assert.equal(saved.proposals[0].status,'applied');
 assert.equal(saved.proposals[0].attempts,1);
 assert.deepEqual(saved.activity.map(a=>a.message),['Renamed','Applied compensation change for Leanne Graham','Approved']);
});
for(const acknowledgementOnly of [false,true]) {
 test(`repeated branding changes preserve workspace with ${acknowledgementOnly?'acknowledgement':'full workspace'} responses`,async()=>{
  const b=browserSaves({acknowledgementOnly});
  for(const brand of ['Compora','Wagewell','Teamworth','Paygrove','Paylane']){
   await b.context.changeBrand(brand);
   assert.equal(b.context.state.brand,brand);
   assert.equal(b.getStored().brand,brand);
   assert.equal(b.context.state.employees.length,12);
   assert.equal(D.brandMark(b.context.state.brand),D.brandMark(brand));
  }
  assert.equal(b.renders.length,5);
  assert.equal(b.messages.filter(m=>m.startsWith('Changes could not')).length,0);
  assert.equal(b.getReads(),acknowledgementOnly?5:0);
 });
}
test('rapid branding changes serialize saves and retain the last selection',async()=>{
 const b=browserSaves({acknowledgementOnly:true});
 await Promise.all(['Compora','Wagewell','Paygrove'].map(brand=>b.context.changeBrand(brand)));
 await b.context.flush();
 assert.equal(b.getStored().brand,'Paygrove');assert.equal(b.context.state.brand,'Paygrove');
 assert.equal(b.messages.filter(m=>m.startsWith('Changes could not')).length,0);
});
test('incomplete responses never replace valid workspace data',async()=>{
 const b=browserSaves({malformed:true});await b.context.changeBrand('Compora');
 assert.equal(b.context.state.employees.length,12);
 assert.ok(Array.isArray(b.context.state.proposals));
 assert.match(b.messages[0],/incomplete workspace data/);
 assert.equal(b.renders.length,0);
});
