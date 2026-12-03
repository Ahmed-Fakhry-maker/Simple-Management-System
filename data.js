(function(root){
 'use strict';
 const KEY='paylane.workspace.v1';
 const names=['Leanne Graham','Ervin Howell','Clementine Bauch','Patricia Lebsack','Chelsey Dietrich','Glenna Reichert','Kurtis Weissnat','Nicholas Runolfsdottir','Clementina DuBuque','Dennis Schulist','Michael Scott','Richard Watterson'];
 const roles=['Product Designer','Software Engineer','QA Engineer','People Partner','HR Specialist','Operations Lead','Talent Partner','Marketing Lead','IT Specialist','Finance Analyst','Design Lead','Research Lead'];
 const deptIds=['design','engineering','engineering','people','people','operations','people','marketing','engineering','operations','design','engineering'];
 const salaries=[5000,3750,3750,5000,5000,4000,5000,10000,1875,4000,5000,11000];
 const today=(timeZone='UTC',now=new Date())=>{const parts=new Intl.DateTimeFormat('en-US',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);const part=type=>parts.find(p=>p.type===type).value;return `${part('year')}-${part('month')}-${part('day')}`;};
 function uid(){return root.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`;}
 function seed(){return {version:1,brand:'Paylane',currency:'USD',timezone:'UTC',departments:[{id:'design',name:'Design',color:'#7964d8',budget:1800000},{id:'engineering',name:'Engineering',color:'#258aab',budget:2500000},{id:'people',name:'People & Culture',color:'#d08a35',budget:1900000},{id:'marketing',name:'Marketing',color:'#d16683',budget:1600000},{id:'operations',name:'Operations',color:'#398b72',budget:1900000}],employees:names.map((name,i)=>({id:`emp-${i+1}`,name,email:name.toLowerCase().split(' ').join('.')+'@paylane.com',role:roles[i],departmentId:deptIds[i],salary:salaries[i]*100,status:'active',startDate:`${2017+i%7}-${String(i%12+1).padStart(2,'0')}-15`,history:[{date:`${2017+i%7}-${String(i%12+1).padStart(2,'0')}-15`,salary:salaries[i]*100,reason:'Opening compensation record'}]})),proposals:[],scenarios:[],activity:[]};}
 function total(s,dept){return s.employees.filter(e=>e.status==='active'&&(!dept||e.departmentId===dept)).reduce((n,e)=>n+e.salary,0);}
 function log(s,message){s.activity.unshift({id:uid(),message,at:new Date().toISOString()});s.activity=s.activity.slice(0,100);}
 function applyDue(s,date=today(s.timezone||'UTC'),now=new Date().toISOString()){
  let changed=false;
  s.proposals.filter(p=>p.status==='approved'&&p.effectiveDate<=date).sort((a,b)=>a.effectiveDate.localeCompare(b.effectiveDate)||String(a.createdAt||'').localeCompare(String(b.createdAt||''))).forEach(p=>{
   const e=s.employees.find(e=>e.id===p.employeeId);
   const validDate=/^\d{4}-\d{2}-\d{2}$/.test(p.effectiveDate)&&!Number.isNaN(Date.parse(p.effectiveDate))&&new Date(p.effectiveDate).toISOString().slice(0,10)===p.effectiveDate;
   const error=!e?'Employee record is missing.':e.status!=='active'?'Restore the employee before retrying.':!Number.isSafeInteger(p.salary)||p.salary<1?'Proposed salary must be a positive amount in cents.':!validDate?'Effective date is invalid.':!Array.isArray(e.history)?'Employee salary history is invalid.':null;
   p.lastAttemptAt=now;p.attempts=(p.attempts||0)+1;
   if(error){p.status='failed';p.processingError=error;log(s,`Compensation request ${p.id} failed: ${error}`);}
   else{e.salary=p.salary;e.history.push({date:p.effectiveDate,salary:p.salary,reason:p.reason,proposalId:p.id});p.status='applied';p.appliedAt=now;delete p.processingError;log(s,`Applied compensation change for ${e.name}`);}
   changed=true;
  });
  return changed;
 }
 function scenario(s,dept,percent,hires=0,hireSalary=0){const adjustments=s.employees.filter(e=>e.status==='active'&&(!dept||e.departmentId===dept)).map(e=>({employeeId:e.id,currentSalary:e.salary,salary:Math.round(e.salary*(1+percent/100))}));const increase=adjustments.reduce((n,a)=>n+a.salary-a.currentSalary,0)+hires*hireSalary;return {adjustments,increase,current:total(s,dept),projected:total(s,dept)+increase};}
 // Palette order: navigation, accent, symbol, canvas, soft surface, secondary accent.
 const brandThemes={
  paylane:['#111e2c','#087f72','#63d8b0','#eef5f3','#e0f3ea','#5268c2'],
  compora:['#231c3e','#6942b5','#c8afff','#f4f1fa','#ede5fa','#a0477e'],
  wagewell:['#30261c','#966014','#f3c66f','#faf5ec','#f7ead0','#846039'],
  teamworth:['#172b46','#2862ac','#94c5ff','#eff4fa','#e0ecfc','#6655af'],
  paygrove:['#1b3027','#397046','#a6d78b','#f1f6ed','#e4efdb','#8b682d']
 };
 function brandTheme(name){const key=String(name??'').trim().toLowerCase();const colors=brandThemes[key]||brandThemes.paylane;return {key:brandThemes[key]?key:'custom',nav:colors[0],accent:colors[1],symbol:colors[2],bg:colors[3],soft:colors[4],secondary:colors[5]};}
 function applyBrandTheme(name,doc=root.document){
  const theme=brandTheme(name);
  const vars={nav:theme.nav,teal:theme.accent,'brand-symbol':theme.symbol,bg:theme.bg,'brand-soft':theme.soft,'brand-secondary':theme.secondary};
  Object.entries(vars).forEach(([key,value])=>doc.documentElement.style.setProperty('--'+key,value));
  doc.documentElement.dataset.brand=theme.key;
  const meta=doc.querySelector('meta[name="theme-color"]');if(meta)meta.content=theme.nav;
  return theme;
 }
 function brandPaths(name){
  const marks={
   paylane:['M19 47V18H34C41 18 46 22 46 29S41 40 34 40H29','M29 47V28H34'],
   // Paired paths share Paylane's six-unit stroke and rounded construction.
   // Compora: nested, open C lanes express alignment and clarity.
   compora:['M46 20H31C22 20 17 25 17 33S22 47 31 47H46','M42 30H32C29 30 27 31 27 33S29 37 32 37H42'],
   // Wagewell: two rising ribbons form a balanced W.
   wagewell:['M16 19L22 44C23 48 27 48 29 44L34 31','M30 19L36 44C37 48 41 48 43 44L49 19'],
   // Teamworth: a shared canopy and two supporting lanes form a T.
   teamworth:['M17 20H47 M27 30V47','M37 47V30H47'],
   // Paygrove: a P-shaped shoot and a pale inner stem suggest growth.
   paygrove:['M20 47V33C20 24 27 18 37 18H47V24C47 33 41 39 31 39','M30 47V33L38 26']
  };
  return marks[String(name??'').trim().toLowerCase()]||null;
 }
 function brandMark(name){
  const paths=brandPaths(name);
  const theme=brandTheme(name);
  const key=String(name??'').trim().toLowerCase();
  if(key==='paylane')return 'assets/paylane-mark.svg';
  const letters=Array.from(String(name??'').trim().split(/\s+/).map(part=>Array.from(part)[0]||'').slice(0,2).join('').toUpperCase()).slice(0,2).join('')||'W';
  const safe=letters.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
  const symbol=paths?paths.map((path,index)=>`<path d="${path}" stroke="${index===0?theme.symbol:theme.bg}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`).join(''):`<text x="32" y="33" dominant-baseline="middle" text-anchor="middle" fill="${theme.symbol}" font-family="Arial, sans-serif" font-size="${Array.from(letters).length>1?25:34}" font-weight="700">${safe}</text>`;
  return 'data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none"><rect width="64" height="64" rx="18" fill="${theme.nav}"/>${symbol}</svg>`);
 }
 const api={KEY,seed,uid,today,total,log,applyDue,scenario,brandMark,brandPaths,brandTheme,applyBrandTheme};root.Paylane=api;if(typeof module!=='undefined')module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
