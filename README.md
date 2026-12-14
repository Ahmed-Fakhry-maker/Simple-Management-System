# Paylane

[Open the live app](https://simple-managementsystem.vercel.app/) · [Demo login credentials](DEMO-CREDENTIALS.md)

A redesigned compensation workspace built from the original Simple Management System. HTML, CSS and JavaScript with a Node.js account and workspace API. Use Node.js 22.13+ (Node.js 24 or newer recommended). Local development uses built-in SQLite; production on Vercel uses persistent Neon PostgreSQL.

## Run

```sh
npm install
npm run dev
```

`npm start` also starts the same local server.

Run only one of these commands at a time and open the URL printed in its terminal. Static previews and opening the HTML files directly do not serve the account API. If port 4173 is already in use by Paylane, use the running server at http://127.0.0.1:4173 instead of starting a second copy. If another application needs that port, choose another one in PowerShell:

```powershell
$env:PORT = "4174"
npm start
```

To enable the optional local sample workspace, run

```sh
npm run seed:demo
```

The seed creates a separate SQLite file by appending `.demo.sqlite` to the private database path. It uses only the published accounts in [DEMO-CREDENTIALS.md](DEMO-CREDENTIALS.md) and [demo-credentials.json](demo-credentials.json). It never imports a private workspace or creates logins for private employees. Rerunning it preserves existing accounts and passwords.

Private installations can leave the demo unprovisioned. Set `PAYLANE_DEMO_ENABLED=0` to disable demo sign-ins, sessions, cards and provisioning even if a demo store exists. Sign-in cards appear only for verified sample logins. Each card has email and password copy buttons. Everyone using the demo shares the sample data, so keep personal and company information out of it.

The published addresses are reserved for the sample workspace. Earlier sample accounts in the private database and their old sessions no longer grant access. Existing records remain in place. A private administrator can reassign an employee linked to a retired sample login in **Users & access**.

Open http://127.0.0.1:4173. `index.html` is the main entry. The original Dashboard, Departments, Employees and EmployeeProfile HTML URLs remain available; new employee profiles use stable hash URLs such as `#/profile/emp-1`.

## Included

- Calculated overview, salary cost distribution and budget utilization.
- Searchable employee directory, combined filters, sorting, pagination and filtered CSV export.
- Add/edit employee details, archive/restore records, admin-only employee deletion, and compensation history.
- Editable department budgets and team drill-downs.
- Salary proposals with impact previews, approval/rejection, and effective dates.
- Live salary scenarios with planned hires, saved assumptions and batch proposal submission.
- Employee and department CSV reports; activity history.
- Configurable workspace name with selectable brand suggestions.
- Responsive navigation, accessible dialogs and reduced-motion support.

## How compensation works

Money is stored in integer cents and displayed in USD. Monthly cost includes active employees' base salaries. Annualized cost is monthly cost multiplied by 12; neither includes taxes, benefits or deductions. Salary changes create history records instead of replacing employee details. Only one pending or approved request per employee is allowed. Approved changes become due at midnight in the workspace scheduling timezone (Settings; defaults to UTC for existing and new workspaces). The local server applies due changes on startup and every minute, even with all browsers closed. Vercel uses the private 15-minute schedule described below. API reads and saves also check for due changes. If the server is offline, overdue changes apply when it next starts. Changing the timezone affects all outstanding effective dates.

Scenario adjustments are rounded per employee to the nearest cent. Scenarios never alter salaries directly. Submitting one creates reviewable proposals for changed salaries; planned hires remain estimates. Archived employees are excluded from totals and scenarios. Employees with open compensation requests must complete review/application before they can be archived.

## Accounts and access

On the first visit, create your administrator account. The first account is an **admin**; all later signups are **members**, regardless of any role supplied by the browser. Create the initial administrator before making the server accessible to others.

- **Admins** can view and manage corporate compensation, employees, budgets, scenarios, approvals, reports and workspace settings.
- To permanently delete an employee, select their employee or linked account in **Users & access**, choose **Delete employee**, and confirm. The same action is available on their profile under **People**. This removes their details, salary history and all compensation requests, including scheduled changes. Linked login accounts remain and are unlinked. Deletion cannot be undone; archive the employee instead to retain their history.
- **Members** see their own account and their linked employee details, salary and salary history. Corporate endpoints reject member requests on the server.
- Use **Users & access** in the administrator sidebar to change roles and link each member to an employee record after verifying their identity. Signing up with an employee email does not automatically grant access to that employee's salary. One employee can be linked to only one account.
- Sign out is available for both roles. Passwords must have 12-128 characters and are stored as salted scrypt hashes. Sessions use HttpOnly, SameSite cookies, expire after eight hours, and survive server restarts. Signing out invalidates the session in the database. Only SHA-256 digests of session tokens are stored. Role changes apply to existing sessions on their next API request.

## Database and persistence

The SQL database is `.paylane/paylane.sqlite`. Set `PAYLANE_DB_FILE` to use another path. SQLite tables hold users, employee records, workspace settings and plans, sessions, and sign-in rate limits. Member profile requests select the employee record linked to the authenticated account; caller-supplied employee IDs cannot select a different person's record. SQL parameters are bound rather than interpolated. Employee links are unique foreign keys. Workspace changes use transactions, so failed writes roll back together.

When initializing a private database, the app imports `.paylane/store.json` if it exists, preserving accounts, password hashes, employee links and workspace data. The JSON source remains as a backup. Routine saves reject missing and duplicate employee IDs. Only **Delete employee** removes an individual employee and their compensation requests. In the demo, **Reset demo workspace** restores server-generated sample records and reconnects sample accounts. Private workspaces have no reset action.

The `.paylane/` directory is excluded from Git and inaccessible through the static server. To back up the database, stop the server and copy this directory, including any SQLite WAL files. The requested sample login credentials are published separately in `DEMO-CREDENTIALS.md`; database files, environment secrets and the cloud setup code remain excluded.

Local SQLite runs on persistent disk. Vercel production uses a separate Neon PostgreSQL database. The app has no email verification, password recovery, multi-factor authentication, bank transfers or tax engine. It binds to `127.0.0.1` by default. Vercel provides HTTPS, Secure session cookies and a private administrator setup code. For other internet deployments, configure HTTPS, `COOKIE_SECURE=1` and persistent storage. Workspace saves include a revision number. Stale saves are rejected with HTTP 409 so they cannot undo a scheduled salary update or another administrator's changes. Reload after a conflict; unsaved edits must be re-entered. Database transactions prevent partial writes.

## Vercel production

The production URL is https://simple-managementsystem.vercel.app/. The connected Vercel project is `ahmed-fakhry/simple-management_system`. The API uses `DATABASE_URL` for Neon PostgreSQL. Local and cloud data are separate. The private workspace uses the `public` schema. Running `npm run seed:cloud-demo` with the production environment file provisions the isolated `paylane_demo` schema and its 13 sample logins. If an existing demo account differs, the login changes roll back. Each workspace has its own users, sessions, employee records, settings and scheduled compensation changes.

The first private administrator signs up with the private `setupToken` in `.paylane/cloud-setup.json`. Enter it in **Administrator setup code**. It is stored as the production `PAYLANE_SETUP_TOKEN` secret. Initial administrator creation is serialized in a database transaction, so concurrent signups cannot create multiple initial administrators. Later signups become members. Keep the code private. Git and Vercel exclude `.paylane/` and environment files.

`npm run build` copies only public HTML, browser JavaScript, CSS and brand assets into `public/`. Server source, tests, database files and credentials are not published as static files. `vercel.json` routes `/` to `Dashboard.html`, routes `/api/*` to the cloud API, and declares a private salary-processing function. The function has no public HTTP trigger and validates scheduled events with the official Vercel SDK.

The free Vercel Hobby plan runs this schedule every 15 minutes with up to 15 minutes of jitter. Salary processing can therefore happen up to about 30 minutes after the effective date starts; it does not guarantee exact-midnight processing. Workspace reads and saves also process due changes. Processing uses the workspace timezone and commits salary, status and history together. Concurrent runs cannot apply a change twice. Failed invocations are logged; the next scheduled invocation or workspace read retries processing. See [Vercel schedule limits](https://vercel.com/docs/schedules/limits).

Stage a production update with `npx vercel deploy --prod --skip-domain --scope ahmed-fakhry`, verify its deployment URL, then release that tested build with `npx vercel promote <deployment-url> --scope ahmed-fakhry`. Preview deployments do not receive the production database configuration.

To run cloud integration checks, pull production variables into an ignored file with `npx vercel env pull .env.production.local --environment production --scope ahmed-fakhry --yes`, then run `npm run test:cloud`. The tests create two randomly named schemas, check workspace isolation, permissions, rollback, concurrent saves and scheduled processing, then remove those schemas.

## Checks

```sh
npm test
npm run check
```

## Brand concepts

The Paylane mark is a custom SVG: two parallel lanes form a P, representing a clear path through compensation decisions. Navy (#111E2C), mint (#63D8B0), and pale white (#E8FAF3) match the workspace. The mark appears in the sidebar, mobile header, and browser favicon. Reusable files: `assets/paylane-mark.svg` (symbol) and `assets/paylane-logo.svg` (full wordmark). SVGs scale without losing sharpness.

Paylane is the working name. Alternatives included in Settings: **Compora**, **Wagewell**, **Teamworth**, and **Paygrove**. Domain and trademark availability have not been checked.

## Next production milestone

Add account recovery and email verification, automated backups and a longer-lived audit trail. Country-specific payroll calculations and payments should be scoped separately.

## Automatic salary processing and operations

For local hosting, the Node.js server is the scheduler; keep it running on a host with persistent disk at `PAYLANE_DB_FILE` (default `.paylane/paylane.sqlite`). Browser tabs are not required. Configure the host's process supervisor to start `npm start` on boot and restart it on failure. Vercel production uses the private scheduled function above; a separate machine-level restart policy is not needed there. Avoid sleeping or ephemeral hosts if changes must apply within a minute of midnight.

Approvals shows Scheduled, Applied, or Failed, the most recent processing timestamp in the workspace timezone, and any actionable failure message. Missing or archived employees and invalid salary records fail without changing salary. Correct the employee record, then use Retry as an administrator. Failed requests continue to count as open requests. Applied changes include a timestamp, attempt count, and proposal reference in salary history. Salary, history, status, and activity are committed together. Repeated checks and restarts do not reapply completed requests.

If a database transaction fails, the whole batch rolls back; the server logs the error and retries on the next minute. Check server logs and restore database availability. A database outage cannot persist a failure status until storage is available. Per-request validation failures persist as Failed and require an administrator retry. Back up the database before repairing records. Never delete an applied request to retry it.

To verify a deployment, approve a future-dated request, leave all browsers closed across midnight in the configured timezone, and confirm its Applied timestamp and single history entry afterward. Stop the server across another effective date, restart, and confirm the overdue request applies once. The automated tests use an isolated database and accelerated clock to cover these cases without changing real salaries.
