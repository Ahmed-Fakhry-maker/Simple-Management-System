const { logins } = require('./demo-credentials.json');
const demoEmails = logins.map(login => login.email);
const isDemoEmail = email => demoEmails.includes(email.toLowerCase());

// Check the current roster inside the same transaction as the write.
function checkRoster(currentIds, employees, deleteId) {
 const ids = new Set();
 for (const employee of employees) {
  const id = employee?.id;
  if (typeof id !== 'string' || !id.trim() || ids.has(id)) {
   throw Object.assign(Error('Employee IDs must be present and unique.'), { status: 400 });
  }
  ids.add(id);
 }
 if (currentIds.some(id => !ids.has(id) && id !== deleteId)) {
  throw Object.assign(Error('An employee is missing. Reload the workspace or use Delete employee.'), { status: 409 });
 }
}

module.exports = { checkRoster, demoEmails, isDemoEmail };
