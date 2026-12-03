const fs = require('node:fs');
const path = require('node:path');
const output = path.join(__dirname, 'public');
fs.mkdirSync(path.join(output, 'assets'), { recursive: true });
for (const file of ['index.html','Dashboard.html','Departments.html','Employees.html','EmployeeProfile.html','style.css','data.js','auth.js','script.js','assets/paylane-mark.svg','assets/paylane-logo.svg']) {
 fs.copyFileSync(path.join(__dirname,file),path.join(output,file));
}
console.log('Built public HTML, scripts, styles, and brand assets.');
