(function(root){
 'use strict';
 const KEY='paylane.workspace.v1';
 const names=['Leanne Graham','Ervin Howell','Clementine Bauch','Patricia Lebsack','Chelsey Dietrich','Glenna Reichert','Kurtis Weissnat','Nicholas Runolfsdottir','Clementina DuBuque','Dennis Schulist','Michael Scott','Richard Watterson'];
 const roles=['Product Designer','Software Engineer','QA Engineer','People Partner','HR Specialist','Operations Lead','Talent Partner','Marketing Lead','IT Specialist','Finance Analyst','Design Lead','Research Lead'];
 const deptIds=['design','engineering','engineering','people','people','operations','people','marketing','engineering','operations','design','engineering'];
 const salaries=[5000,3750,3750,5000,5000,4000,5000,10000,1875,4000,5000,11000];
 const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
 function uid(){return root.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`;}
 function seed(){return {version:1,brand:'Paylane',currency:'USD',departments:[{id:'design',name:'Design',color:'#7964d8',budget:1800000},{id:'engineering',name:'Engineering',color:'#258aab',budget:2500000},{id:'people',name:'People & Culture',color:'#d08a35',budget:1900000},{id:'marketing',name:'Marketing',color:'#d16683',budget:1600000},{id:'operations',name:'Operations',color:'#398b72',budget:1900000}],employees:names.map((name,i)=>({id:`emp-${i+1}`,name,email:name.toLowerCase().split(' ')[0]+'@example.com',role:roles[i],departmentId:deptIds[i],salary:salaries[i]*100,status:'active',startDate:`${2017+i%7}-${String(i%12+1).padStart(2,'0')}-15`,history:[{date:`${2017+i%7}-${String(i%12+1).padStart(2,'0')}-15`,salary:salaries[i]*100,reason:'Opening compensation record'}]})),proposals:[],scenarios:[],activity:[]};}
 function total(s,dept){return s.employees.filter(e=>e.status==='active'&&(!dept||e.departmentId===dept)).reduce((n,e)=>n+e.salary,0);}
 function log(s,message){s.activity.unshift({id:uid(),message,at:new Date().toISOString()});s.activity=s.activity.slice(0,100);}
 function applyDue(s,date=today()){let changed=false;s.proposals.filter(p=>p.status==='approved'&&p.effectiveDate<=date).sort((a,b)=>a.effectiveDate.localeCompare(b.effectiveDate)||a.createdAt.localeCompare(b.createdAt)).forEach(p=>{const e=s.employees.find(e=>e.id===p.employeeId);if(!e)return;e.salary=p.salary;e.history.push({date:p.effectiveDate,salary:p.salary,reason:p.reason});p.status='applied';log(s,`Applied compensation change for ${e.name}`);changed=true;});return changed;}
 function scenario(s,dept,percent,hires=0,hireSalary=0){const adjustments=s.employees.filter(e=>e.status==='active'&&(!dept||e.departmentId===dept)).map(e=>({employeeId:e.id,currentSalary:e.salary,salary:Math.round(e.salary*(1+percent/100))}));const increase=adjustments.reduce((n,a)=>n+a.salary-a.currentSalary,0)+hires*hireSalary;return {adjustments,increase,current:total(s,dept),projected:total(s,dept)+increase};}
 const api={KEY,seed,uid,today,total,log,applyDue,scenario};root.Paylane=api;if(typeof module!=='undefined')module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
