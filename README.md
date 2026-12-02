# Paylane

A redesigned compensation workspace built from the original Simple Management System. Static HTML, CSS and JavaScript; no install or build step required. Node.js 18+ is sufficient for the development server and tests.

## Run

```sh
npm start
```

Open http://127.0.0.1:4173. `index.html` is the main entry. The original Dashboard, Departments, Employees and EmployeeProfile HTML URLs remain available; new employee profiles use stable hash URLs such as `#/profile/emp-1`.

## Included

- Calculated overview, salary cost distribution and budget utilization.
- Searchable employee directory, combined filters, sorting, pagination and filtered CSV export.
- Add/edit employee details, archive/restore records, and compensation history.
- Editable department budgets and team drill-downs.
- Salary proposals with impact previews, approval/rejection, and effective dates.
- Live salary scenarios with planned hires, saved assumptions and batch proposal submission.
- Employee and department CSV reports; activity history.
- Configurable workspace name with selectable brand suggestions.
- Responsive navigation, accessible dialogs and reduced-motion support.

## How compensation works

Money is stored in integer cents and displayed in USD. Monthly cost includes active employees' base salaries. Annualized cost is monthly cost multiplied by 12; neither includes taxes, benefits or deductions. Salary changes create history records instead of replacing employee details. Only one pending or approved request per employee is allowed. Approved changes apply once their effective date is reached, when the app loads, becomes visible, or during its once-per-minute check while open. They do not run while the app is closed.

Scenario adjustments are rounded per employee to the nearest cent. Scenarios never alter salaries directly. Submitting one creates reviewable proposals for changed salaries; planned hires remain estimates. Archived employees are excluded from totals and scenarios. Employees with open compensation requests must complete review/application before they can be archived.

## Persistence and scope

This is a single-user interactive prototype, not a production payroll system. One local user can simulate requester and reviewer. There is no authentication, server database, bank transfer, tax engine, or enforced role separation. Do not enter real confidential employee data into the demo.

State is persisted under `paylane.workspace.v1` in localStorage for the current browser origin. Use the local server consistently to share state between the legacy entry pages. Legacy `Employees`, `editedEmployees`, and `currentUserId` keys are preserved but are not imported. Demo employee salaries are based on the original sample; departments and roles have been reorganized for the new experience. Resetting in Settings restores the new sample workspace. External Google Fonts are optional; system fonts work offline.

## Checks

```sh
npm test
npm run check
```

## Brand concepts

The Paylane mark is a custom SVG: two parallel lanes form a P, representing a clear path through compensation decisions. Navy (#111E2C), mint (#63D8B0), and pale white (#E8FAF3) match the workspace. The mark appears in the sidebar, mobile header, and browser favicon. Reusable files: `assets/paylane-mark.svg` (symbol) and `assets/paylane-logo.svg` (full wordmark). SVGs scale without losing sharpness.

Paylane is the working name. Alternatives included in Settings: **Compora**, **Wagewell**, **Teamworth**, and **Paygrove**. Domain and trademark availability have not been checked.

## Next production milestone

Introduce an API and relational database, authentication and server-enforced permissions, durable scheduled processing, concurrency controls, backups and an audit trail. Country-specific payroll calculations and payments should be scoped separately.
