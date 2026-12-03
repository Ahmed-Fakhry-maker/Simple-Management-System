const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('Users & access offers deletion for linked and unlinked employees, never an unlinked account', async () => {
 const source = fs.readFileSync(path.join(__dirname,'..','auth.js'),'utf8');
 const users = [{id:'linked',name:'Linked account',email:'linked@example.test',role:'member',employeeId:'one'},
  {id:'unlinked',name:'Unlinked account',email:'unlinked@example.test',role:'member',employeeId:null}];
 const workspace = {employees:[{id:'one',name:'First employee',email:'one@example.test'},
  {id:'two',name:'Second <employee>',email:'two@example.test'}]};
 const elements = new Map();
 const element = selector => {
  if(!elements.has(selector))elements.set(selector,{value:'',innerHTML:'',textContent:'',querySelectorAll:()=>[]});
  return elements.get(selector);
 };
 const events = {};
 let closed = false;
 const dialog = {classList:{add(){}},setAttribute(){},showModal(){},close(){closed=true;},
  querySelector:element,addEventListener:(name,handler)=>{events[name]=handler;}};
 const context = vm.createContext({
  window:{PaylaneAuth:{user:{role:'admin'}}},
  document:{createElement:()=>dialog,body:{append(){}}},
  esc:value=>String(value).replaceAll('<','&lt;').replaceAll('>','&gt;'),
  request:async url=>url==='/api/users'?{users}:workspace
 });
 vm.runInContext(source.slice(source.indexOf(' async function manage()'),source.indexOf(' function authScreen(')),context);
 await context.manage();
 const picker=element('#access-person'),editor=element('#access-editor');
 picker.value='user:linked';picker.onchange();
 assert.match(editor.innerHTML,/data-action="delete-employee" data-id="one" data-return-to="access"/);
 assert.match(editor.innerHTML,/Employee record: <strong>First employee<\/strong>/);
 assert.match(editor.innerHTML,/type="button" class="btn danger"/);
 picker.value='employee:two';picker.onchange();
 assert.match(editor.innerHTML,/data-id="two"/);
 assert.match(editor.innerHTML,/Second &lt;employee&gt;/);
 picker.value='user:unlinked';picker.onchange();
 assert.doesNotMatch(editor.innerHTML,/data-action="delete-employee"/);
 picker.value='';picker.onchange();assert.equal(editor.innerHTML,'');
 events.click({target:{closest:()=>({})}});assert.equal(closed,true);
 context.window.PaylaneAuth.user.role='member';
 picker.value='employee:two';picker.onchange();
 assert.doesNotMatch(editor.innerHTML,/data-action="delete-employee"/);
});
