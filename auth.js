/* Account entry point. Confidential workspace data is fetched only for admins. */
(async () => {
 'use strict';
 const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const apiUnavailable = () => Object.assign(Error('Paylane’s API is unavailable at this address.'), { apiUnavailable: true });
 let workspaceKind;
 async function request(url, method = 'GET', data) {
  let res;
  const headers = data ? {'Content-Type':'application/json'} : {};
  if (workspaceKind) headers['X-Paylane-Workspace'] = workspaceKind;
  try { res = await fetch(url, { method, signal: AbortSignal.timeout(15000), headers, body: data ? JSON.stringify(data) : undefined }); }
  catch { throw apiUnavailable(); }
  if (!/^application\/json\b/i.test(res.headers.get('Content-Type') || '')) throw apiUnavailable();
  let value;
  try { value = await res.json(); }
  catch { throw apiUnavailable(); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw apiUnavailable();
  if (!res.ok) { if (res.status === 401 && window.PaylaneAuth) location.reload(); throw Error(value.error || 'Request failed'); }
  return value;
 }
 let setupTokenRequired = false;
 const logo = '<img src="assets/paylane-logo.svg" width="160" alt="Paylane">';
 async function signout() { await request('/api/signout', 'POST'); location.replace(location.pathname); }
 async function member() {
  const { user, employee: e, brand, currency } = await request('/api/me');
  const money = n => new Intl.NumberFormat('en-US', {style:'currency', currency}).format(n / 100);
  window.Paylane.applyBrandTheme(brand);
  const memberLogo = `<a class="brand" href="#"><img src="${window.Paylane.brandMark(brand)}" width="42" height="42" alt=""><span>${esc(brand)}</span></a>`;
  document.querySelector('link[rel="icon"]').href = window.Paylane.brandMark(brand);
  document.title = `My workspace · ${brand}`;
  document.body.innerHTML = `<main class="member-workspace"><header class="member-header">${memberLogo}<button class="btn" id="signout">Sign out</button></header><div class="page-heading"><div><span class="badge active">Member</span><h1>Welcome, ${esc(user.name)}</h1><p>Your personal space at ${esc(brand)}.</p></div></div><section class="panel panel-pad"><h2>My account</h2><dl class="account-details"><dt>Name</dt><dd>${esc(user.name)}</dd><dt>Email</dt><dd>${esc(user.email)}</dd><dt>Access level</dt><dd>Member · Personal information only</dd></dl></section>${e ? `<section class="panel panel-pad"><h2>My employee details</h2><dl class="account-details"><dt>Job title</dt><dd>${esc(e.role)}</dd><dt>Department</dt><dd>${esc(e.department)}</dd><dt>Status</dt><dd>${esc(e.status)}</dd><dt>Start date</dt><dd>${esc(e.startDate)}</dd><dt>Monthly base salary</dt><dd>${money(e.salary)}</dd></dl><h3>My compensation history</h3><div class="table-wrap"><table><thead><tr><th>Effective date</th><th>Monthly salary</th><th>Reason</th></tr></thead><tbody>${e.history.map(h => `<tr><td>${esc(h.date)}</td><td>${money(h.salary)}</td><td>${esc(h.reason)}</td></tr>`).join('')}</tbody></table></div></section>` : '<section class="panel panel-pad"><h2>Your employee profile is awaiting connection</h2><p class="muted">An administrator can link your account to your employee record. Your details will appear here once connected.</p></section>'}</main>`;
  document.querySelector('#signout').onclick = () => signout().catch(error => alert(error.message));
 }
 async function manage() {
  const { users } = await request('/api/users'), workspace = await request('/api/workspace');
  const dialog = document.createElement('dialog'); dialog.className = 'modal'; dialog.setAttribute('aria-label', 'Manage user access');
  dialog.classList.add('access-modal');
  dialog.innerHTML = `<div class="modal-header"><h2>Users & access</h2><button class="btn" id="accounts-close">Close</button></div><div class="modal-body"><p class="small muted">Choose an employee or account to review their access. Keep the current level or select a new one. Members see only their linked employee record; admins can access all corporate compensation data.</p><div class="access-picker"><div class="field"><label for="access-person">Employee / account</label><select id="access-person"><option value="">Choose an employee or account</option>${users.map(u => `<option value="user:${esc(u.id)}">${esc(u.name)} · ${esc(u.email)}</option>`).join('')}${workspace.employees.filter(e => !users.some(u => u.employeeId === e.id)).map(e => `<option value="employee:${esc(e.id)}">${esc(e.name)} · ${esc(e.email)} · No linked account</option>`).join('')}</select></div><button class="btn" id="access-add-employee" data-action="add-employee" type="button">Add employee</button></div><p role="status" id="account-status"></p><div id="access-editor"></div></div>`;
  document.body.append(dialog); dialog.showModal();
  dialog.querySelector('#accounts-close').onclick = () => dialog.close(); dialog.onclose = () => dialog.remove();
  dialog.querySelector('#access-add-employee').onclick = () => dialog.close();
  const picker = dialog.querySelector('#access-person'), editor = dialog.querySelector('#access-editor'), status = dialog.querySelector('#account-status');
  const deletionAction = employee => employee && window.PaylaneAuth?.user.role === 'admin' ? `<div class="saved-scenario access-deletion"><div><p class="small">Employee record: <strong>${esc(employee.name)}</strong></p><p class="small muted">Permanently remove this employee and their compensation records. Any linked login account will remain.</p></div><button type="button" class="btn danger" data-action="delete-employee" data-id="${esc(employee.id)}" data-return-to="access">Delete employee</button></div>` : '';
  dialog.addEventListener('click', event => { if (event.target.closest('[data-action="delete-employee"]')) dialog.close(); });
  picker.onchange = () => {
   status.textContent = '';
   const u = users.find(u => `user:${u.id}` === picker.value);
   if (!u) {
    editor.innerHTML = picker.value ? '<p class="small muted">This employee has no linked account. They can sign up, then you can select their account here and link their employee record to set their access level.</p>' + deletionAction(workspace.employees.find(e => `employee:${e.id}` === picker.value)) : '';
    return;
   }
   editor.innerHTML = `<form class="account-access" data-user="${esc(u.id)}"><h3>${esc(u.name)}</h3><p class="small muted">${esc(u.email)}</p><div class="form-grid"><div class="field"><label for="access-role">Access level</label><select id="access-role" name="role"><option value="member" ${u.role === 'member' ? 'selected' : ''}>Member</option><option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin</option></select><small>Leave this unchanged to keep the current level.</small></div><div class="field"><label for="access-employee">Employee record</label><select id="access-employee" name="employeeId"><option value="">Not linked</option>${workspace.employees.filter(e => !users.some(other => other.id !== u.id && other.employeeId === e.id)).map(e => `<option value="${esc(e.id)}" ${e.id === u.employeeId ? 'selected' : ''}>${esc(e.name)} · ${esc(e.email)}</option>`).join('')}</select></div></div><button class="btn primary" type="submit">Save access</button></form>${deletionAction(workspace.employees.find(e => e.id === u.employeeId))}`;
  };
  dialog.addEventListener('submit', async event => {
   event.preventDefault(); const form = event.target, button = form.querySelector('button'), values = Object.fromEntries(new FormData(form));
   button.disabled = true; picker.disabled = true;
   editor.querySelectorAll('button').forEach(button => button.disabled = true);
   status.textContent = '';
   try {
    const { user } = await request('/api/users', 'PUT', { id: form.dataset.user, ...values });
    Object.assign(users.find(u => u.id === user.id), user);
    picker.onchange();
    status.textContent = 'Account access saved.';
   }
   catch (error) { status.textContent = error.message; }
   finally { button.disabled = false; picker.disabled = false; editor.querySelectorAll('button').forEach(button => button.disabled = false); }
  });
 }
 let demoAccounts = [];
 function demoCredential(account, field, label) {
  return `<div class="demo-credential">
   <span role="status">${label}</span>
   <span class="demo-credential-value">${esc(account[field])}</span>
   <button type="button" class="demo-copy" title="Copy ${field}" aria-label="Copy ${field} for ${account.role} demo">
    <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
     <path d="M15 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h1 M11 9h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z"/>
     <path class="demo-check" d="m5 12 4 4L19 6"/>
    </svg>
   </button>
  </div>`;
 }
 function demoCards() {
  if (!demoAccounts.length) return '';
  return `<div class="demo-access"><h2>Take a look around</h2><p>Flip a card to copy a login. This shared demo is for sample data only.</p>
   <div class="demo-cards">${demoAccounts.map(account => `
    <div class="demo-flip-card">
     <button type="button" class="demo-card-toggle" aria-expanded="false" aria-controls="demo-${account.role.toLowerCase()}" aria-label="${account.role} demo credentials"></button>
     <div class="demo-card-inner">
      <div class="demo-card-face demo-card-front" aria-hidden="true">
       <span class="demo-card-top"><span class="demo-card-avatar">${account.initial}</span><span class="demo-card-tag">Demo account</span></span>
       <strong class="demo-card-title">${account.role}</strong>
       <span class="demo-card-description">${account.description}</span>
       <span class="demo-card-hint">Reveal credentials <span>↗</span></span>
      </div>
      <div class="demo-card-face demo-card-back" id="demo-${account.role.toLowerCase()}" inert>
       <span class="demo-card-tag">${account.role} demo login</span>
       ${demoCredential(account, 'email', 'Email')}
       ${demoCredential(account, 'password', 'Password')}
       <span class="demo-card-hint">Click to flip back <span aria-hidden="true">↶</span></span>
      </div>
     </div>
    </div>`).join('')}</div></div>`;
 }
 function bindDemoCard(card) {
  const toggle = card.querySelector('.demo-card-toggle'), back = card.querySelector('.demo-card-back');
  toggle.onclick = () => {
   back.inert = !back.inert;
   toggle.setAttribute('aria-expanded', String(!back.inert));
  };
  back.querySelectorAll('.demo-credential').forEach(row => {
   const button = row.querySelector('.demo-copy'), value = row.querySelector('.demo-credential-value');
   const status = row.querySelector('[role="status"]'), label = status.textContent;
   let timer;
   button.onclick = async () => {
    try {
     await navigator.clipboard.writeText(value.textContent);
     button.classList.add('copied');
     status.textContent = `${label} copied`;
    } catch {
     button.classList.remove('copied');
     window.getSelection()?.selectAllChildren(value);
     status.textContent = `Copy ${label.toLowerCase()} manually`;
    }
    clearTimeout(timer);
    timer = setTimeout(() => {
     button.classList.remove('copied');
     status.textContent = label;
    }, 2500);
   };
  });
 }
 function authScreen(setup, signup = setup && !demoAccounts.length) {
  document.title = `${signup ? 'Sign up' : 'Sign in'} · Paylane`;
  document.body.innerHTML = `<main class="auth-layout"><section class="auth-story">${logo}<div><span class="eyebrow">YOUR PEOPLE. YOUR WORKSPACE.</span><h1>A clearer view.<br>A space for everyone.</h1><p>Corporate insights for administrators. A personal workspace for every member.</p></div>${signup ? '' : demoCards()}<small>Paylane · People & compensation</small></section><section class="auth-side"><div class="auth-card"><span class="badge active">${setup && signup ? 'Set up your workspace' : 'Welcome to Paylane'}</span><h1>${setup && signup ? 'Create your admin account' : signup ? 'Create an account' : 'Welcome back'}</h1><p class="muted">${setup && signup ? 'The first account manages your workspace. Future signups join as members.' : signup ? 'Join as a member. Your administrator will connect your employee profile.' : 'Sign in to access your workspace.'}</p><form id="auth-form">${signup ? '<div class="field"><label for="auth-name">Full name</label><input id="auth-name" name="name" autocomplete="name" maxlength="80" required></div>' : ''}<div class="field"><label for="auth-email">Email address</label><input id="auth-email" name="email" type="email" autocomplete="username" maxlength="150" required></div><div class="field"><label for="auth-password">Password</label><input id="auth-password" name="password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" ${signup ? 'minlength="12"' : ''} maxlength="128" required>${signup ? '<small>Use at least 12 characters.</small>' : ''}</div>${signup ? '<div class="field"><label for="auth-confirm">Confirm password</label><input id="auth-confirm" name="confirm" type="password" autocomplete="new-password" minlength="12" maxlength="128" required></div>' : ''}${setup && signup && setupTokenRequired ? '<div class="field"><label for="auth-setup">Administrator setup code</label><input id="auth-setup" name="setupToken" type="password" autocomplete="off" required><small>Use the private setup code supplied by your workspace owner.</small></div>' : ''}<p class="form-error" id="auth-error" role="alert"></p><button class="btn primary auth-submit" type="submit">${signup ? 'Create account' : 'Sign in'}</button></form><p class="auth-switch">${signup ? 'Already have an account?' : 'New to Paylane?'} <button class="text-link" id="auth-switch">${signup ? 'Sign in' : 'Sign up'}</button></p></div></section></main>`;
  if (!signup && demoAccounts.length) document.querySelectorAll('.demo-flip-card').forEach(bindDemoCard);
  document.querySelector('#auth-switch').onclick = () => authScreen(setup, !signup);
  document.querySelector('#auth-form').onsubmit = async event => {
   event.preventDefault(); const form = event.target, values = Object.fromEntries(new FormData(form)), button = form.querySelector('button[type=submit]');
   if (signup && values.password !== values.confirm) { document.querySelector('#auth-error').textContent = 'Passwords do not match.'; return; }
   button.disabled = true;
   try { await request(signup ? '/api/signup' : '/api/signin', 'POST', values); location.replace(location.pathname); }
   catch (error) { document.querySelector('#auth-error').textContent = error.message; button.disabled = false; }
  };
 }
 try {
  if (location.protocol === 'file:') throw apiUnavailable();
  const session = await request('/api/session');
  if (typeof session.setup !== 'boolean' || (session.user !== null && typeof session.user !== 'object')) throw apiUnavailable();
  setupTokenRequired = !!session.setupTokenRequired;
  if (!session.user) {
   demoAccounts = (session.demoLogins || []).map(({role, email, password}) => ({
    email, password, ...(role === 'admin'
     ? {role: 'Admin', description: 'Explore people & compensation', initial: 'A'}
     : {role: 'Member', description: 'Discover your personal workspace', initial: 'M'})
   }));
   return authScreen(session.setup);
  }
  workspaceKind = session.demo ? 'demo' : 'private';
  if (session.user.role !== 'admin') {
   await member();
   let refreshing=false;
   const refresh=async()=>{if(document.hidden||refreshing)return;refreshing=true;try{await member();}catch(error){console.error('Member refresh failed:',error.message);}finally{refreshing=false;}};
   setInterval(refresh,60000);
   document.addEventListener('visibilitychange',refresh);
   return;
  }
  window.PaylaneAuth = { user: session.user, demo: session.demo, workspace: await request('/api/workspace'), request, signout, manage };
  document.addEventListener('click', event => {
   if (event.target.closest('[data-account-action="signout"]')) signout().catch(error => alert(error.message));
   if (event.target.closest('[data-account-action="manage"]')) manage().catch(error => alert(error.message));
  });
  await new Promise((resolve, reject) => {
   const script = document.createElement('script'); script.src = 'script.js';
   const timer = setTimeout(() => { script.remove(); reject(Error('The workspace script took too long to load. Please try again.')); }, 15000);
   script.onload = () => { clearTimeout(timer); resolve(); };
   script.onerror = () => { clearTimeout(timer); reject(Error('The workspace script could not be loaded. Please try again.')); };
   document.body.append(script);
  });
 } catch (error) {
  const local = location.protocol === 'file:' || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const recovery = error.apiUnavailable && local
   ? '<p>Keep one Paylane server running with <code>npm start</code> and open the URL printed in its terminal. For the default port:</p><a class="btn primary" href="http://127.0.0.1:4173/">Open local workspace</a>'
   : '<p>Please try again in a moment. Contact your workspace administrator if the problem continues.</p>';
  document.body.innerHTML = `<main class="auth-card"><h1>Unable to open your workspace</h1><p>${esc(error.message)}</p>${recovery}<button class="btn" onclick="location.reload()">Try again</button></main>`;
 }
})();
