const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../js/budget.js');

const id = (() => { let n = 0; return () => String(++n); })();
const tx = (o) => {
  const r = B.createTransaction({ date: '2026-12-01', ...o }, id);
  assert.ok(r.ok, r.error);
  return r.tx;
};

test('createTransaction validates input', () => {
  const base = { desc: 'Rent', amount: '1200', type: 'expense', category: 'Rent', date: '2026-12-01' };
  assert.equal(B.createTransaction(base).ok, true);
  assert.equal(B.createTransaction({ ...base, desc: '  ' }).ok, false);
  assert.equal(B.createTransaction({ ...base, amount: '0' }).ok, false);
  assert.equal(B.createTransaction({ ...base, amount: '-5' }).ok, false);
  assert.equal(B.createTransaction({ ...base, amount: 'abc' }).ok, false);
  assert.equal(B.createTransaction({ ...base, category: 'Salary' }).ok, false, 'income category on an expense');
  assert.equal(B.createTransaction({ ...base, date: '01/12/2026' }).ok, false);
  assert.equal(B.createTransaction({ ...base, type: 'gift' }).ok, false);
});

test('summarize totals without floating-point drift', () => {
  const list = [
    tx({ desc: 'Salary', amount: 5000, type: 'income', category: 'Salary' }),
    tx({ desc: 'Rent', amount: 1200, type: 'expense', category: 'Rent' }),
    tx({ desc: 'Snack', amount: 0.1, type: 'expense', category: 'Food' }),
    tx({ desc: 'Snack', amount: 0.2, type: 'expense', category: 'Food' }),
  ];
  const s = B.summarize(list);
  assert.equal(s.income, 5000);
  assert.equal(s.expense, 1200.3);
  assert.equal(s.balance, 3799.7);
  assert.equal(s.topCategory, 'Rent');
  assert.equal(s.savingsRate, 76);
  assert.deepEqual(s.spending.map((x) => x.category), ['Rent', 'Food']);
});

test('summarize handles no income', () => {
  assert.equal(B.summarize([]).savingsRate, null);
  assert.equal(B.summarize([]).balance, 0);
});

test('filterByMonth and monthsOf', () => {
  const list = [
    tx({ desc: 'a', amount: 1, type: 'expense', category: 'Food', date: '2026-11-03' }),
    tx({ desc: 'b', amount: 1, type: 'expense', category: 'Food', date: '2026-12-09' }),
  ];
  assert.equal(B.filterByMonth(list, '2026-12').length, 1);
  assert.equal(B.filterByMonth(list, 'all').length, 2);
  assert.deepEqual(B.monthsOf(list), ['2026-12', '2026-11']);
});

test('budgetStatus flags warnings and overspending', () => {
  const spending = [{ category: 'Food', amount: 900 }, { category: 'Transport', amount: 1200 }];
  const rows = B.budgetStatus(spending, { Food: 1000, Transport: 1000, Health: 500, Rent: 0 });
  const by = Object.fromEntries(rows.map((r) => [r.category, r]));
  assert.equal(by.Transport.state, 'over');
  assert.equal(by.Transport.remaining, -200);
  assert.equal(by.Food.state, 'warn');
  assert.equal(by.Health.state, 'ok');
  assert.equal(by.Rent, undefined, 'zero limit is ignored');
  assert.equal(rows[0].category, 'Transport');
});

test('toCSV escapes values and signs expenses', () => {
  const csv = B.toCSV([tx({ desc: 'Dinner, "fancy"', amount: 50, type: 'expense', category: 'Food' })]);
  assert.equal(csv.split('\n')[1], '2026-12-01,"Dinner, ""fancy""",Food,expense,-50.00');
});

test('sanitizeStored drops malformed records', () => {
  const good = tx({ desc: 'ok', amount: 1, type: 'income', category: 'Gifts' });
  assert.deepEqual(B.sanitizeStored([good, { id: 1 }, null, { ...good, amount: -1 }]), [good]);
  assert.deepEqual(B.sanitizeStored('nope'), []);
});
