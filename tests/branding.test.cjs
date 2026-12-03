const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const D = require('../data.js');

// Exercise the actual browser persistence code with both server response contracts.
function browserSaves({ acknowledgementOnly=false, malformed=false }={}) {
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
    stored=structuredClone(snapshot);stored.revision++;
    return malformed?{ok:true}:acknowledgementOnly?{ok:true}:structuredClone(stored);
   }
   reads++;
   return malformed?{ok:true}:structuredClone(stored);
  }}}
 });
 vm.runInContext(persistence+`\nthis.changeBrand=async brand=>{state.brand=brand;persist('Brand updated');await saveQueue;};this.flush=async()=>{await saveQueue;};`,context);
 return {context,messages,renders,getStored:()=>stored,getReads:()=>reads};
}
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
