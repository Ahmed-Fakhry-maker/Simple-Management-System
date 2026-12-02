const { test } = require('node:test');
const assert = require('node:assert/strict');
const D = require('../data.js');

test('totals derive from active employee salaries and exclude archived employees', () => {
  const s = D.seed();
  assert.equal(D.total(s), 6337500);
  const e = s.employees[0], previous = D.total(s, e.departmentId);
  e.status = 'archived';
  assert.equal(D.total(s), 6337500 - e.salary);
  assert.equal(D.total(s, e.departmentId), previous - e.salary);
});
test('approved future changes apply once, on their effective date, preserving profile fields', () => {
  const s = D.seed(), e = s.employees[0], original = structuredClone(e);
  s.proposals.push({ id: 'p1', employeeId: e.id, salary: 550000, effectiveDate: '2027-01-01', createdAt: '2026-12-01', reason: 'Promotion', status: 'approved' });
  assert.equal(D.applyDue(s, '2026-12-31'), false);
  assert.equal(e.salary, original.salary);
  assert.equal(D.applyDue(s, '2027-01-01'), true);
  assert.equal(e.salary, 550000);
  assert.equal(e.departmentId, original.departmentId);
  assert.equal(e.startDate, original.startDate);
  assert.equal(e.history.length, 2);
  assert.equal(s.proposals[0].status, 'applied');
  assert.equal(D.applyDue(s, '2027-01-02'), false);
  assert.equal(e.history.length, 2);
});
test('pending and rejected proposals never change active compensation', () => {
  const s = D.seed(), original = D.total(s);
  for (const status of ['pending', 'rejected']) s.proposals.push({ employeeId: s.employees[0].id, salary: 1, effectiveDate: '2020-01-01', status });
  assert.equal(D.applyDue(s), false);
  assert.equal(D.total(s), original);
});
test('scenario projections round each employee to cents and leave live records untouched', () => {
  const s = D.seed(), before = JSON.stringify(s);
  const r = D.scenario(s, 'engineering', 3.3, 2, 400000);
  const expected = s.employees.filter(e => e.departmentId === 'engineering').reduce((n, e) => n + Math.round(e.salary * 1.033), 0) + 800000;
  assert.equal(r.projected, expected);
  assert.equal(r.projected - r.current, r.increase);
  assert.equal(JSON.stringify(s), before);
  assert.ok(r.adjustments.every(a => Number.isInteger(a.salary)));
});
test('scoped scenarios exclude archived employees and unrelated departments', () => {
  const s = D.seed(); s.employees[0].status = 'archived';
  const r = D.scenario(s, 'design', 10);
  assert.equal(r.adjustments.length, 1);
  assert.equal(r.projected, 550000);
});
