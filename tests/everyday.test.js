const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../js/budget.js');

const ids = () => { let n = 0; return () => `id${++n}`; };
const mk = (id = ids()) => (o) => B.createTransaction({ date: '2026-12-01', ...o }, id).tx;

test('search and filters combine', () => {
  const t = mk();
  const list = [
    t({ desc: 'Coffee', amount: 120, type: 'expense', category: 'Food' }),
    t({ desc: 'Salary', amount: 50000, type: 'income', category: 'Salary' }),
    t({ desc: 'Bus pass', amount: 900, type: 'expense', category: 'Transport' }),
  ];
  assert.deepEqual(B.filterTransactions(list, { query: 'cof' }).map((x) => x.desc), ['Coffee']);
  assert.deepEqual(B.filterTransactions(list, { query: 'transport' }).map((x) => x.desc), ['Bus pass']);
  assert.equal(B.filterTransactions(list, { type: 'expense' }).length, 2);
  assert.equal(B.filterTransactions(list, { type: 'expense', category: 'Food' }).length, 1);
});

test('editing keeps the id and validates', () => {
  const t = mk();
  const list = [t({ desc: 'Coffe', amount: 12, type: 'expense', category: 'Food' })];
  const r = B.updateTransaction(list, 'id1', { desc: 'Coffee', amount: 120, type: 'expense', category: 'Food', date: '2026-12-02' });
  assert.equal(r.ok, true);
  assert.deepEqual([r.transactions[0].id, r.transactions[0].desc, r.transactions[0].amount], ['id1', 'Coffee', 120]);
  assert.equal(B.updateTransaction(list, 'id1', { desc: '', amount: 1, type: 'expense', category: 'Food', date: '2026-12-02' }).ok, false);
  assert.equal(B.updateTransaction(list, 'nope', { desc: 'x', amount: 1, type: 'expense', category: 'Food', date: '2026-12-02' }).ok, false);
});

test('recurring rules post each missed month once, clamping the day', () => {
  const rule = B.createRecurring({ desc: 'Rent', amount: 15000, type: 'expense', category: 'Rent', day: 31, start: '2026-01' }, () => 'r1').rule;
  const id = ids();
  const first = B.postDueRecurring([rule], new Date(2026, 2, 5), id); // 5 March
  assert.deepEqual(first.created.map((t) => t.date), ['2026-01-31', '2026-02-28']);
  assert.equal(first.rules[0].lastPosted, '2026-02');
  const again = B.postDueRecurring(first.rules, new Date(2026, 2, 5), id);
  assert.equal(again.created.length, 0, 'nothing is posted twice');
  const april = B.postDueRecurring(first.rules, new Date(2026, 3, 1), id);
  assert.deepEqual(april.created.map((t) => t.date), ['2026-03-31']);
  assert.equal(B.createRecurring({ desc: 'x', amount: 1, type: 'expense', category: 'Rent', day: 32, start: '2026-01' }, id).ok, false);
});

test('bills due within a week', () => {
  const mkRule = (desc, day, extra = {}) => ({ ...B.createRecurring({ desc, amount: 500, type: 'expense', category: 'Utilities', day, start: '2026-12' }, () => desc).rule, ...extra });
  const rules = [mkRule('Internet', 12), mkRule('Phone', 25), mkRule('Paid', 11, { lastPosted: '2026-12' })];
  const due = B.upcomingBills(rules, new Date(2026, 11, 10), 7);
  assert.deepEqual(due.map((b) => [b.desc, b.daysLeft]), [['Internet', 2]]);
});

test('daily allowance uses budgets first, then income', () => {
  const t = mk();
  const list = [
    t({ desc: 'Pay', amount: 31000, type: 'income', category: 'Salary', date: '2026-12-01' }),
    t({ desc: 'Food', amount: 3000, type: 'expense', category: 'Food', date: '2026-12-05' }),
    t({ desc: 'Rent', amount: 10000, type: 'expense', category: 'Rent', date: '2026-12-02' }),
  ];
  const today = new Date(2026, 11, 22); // 10 days left incl. today
  assert.deepEqual(B.dailyAllowance(list, { Food: 8000 }, today), { left: 5000, daysLeft: 10, perDay: 500, basis: 'budgets' });
  assert.equal(B.dailyAllowance(list, {}, today).perDay, 1800);
  assert.equal(B.dailyAllowance([], {}, today), null);
});

test('month comparison and quick picks', () => {
  const t = mk();
  const list = [
    t({ desc: 'Coffee', amount: 100, type: 'expense', category: 'Food', date: '2026-11-03' }),
    t({ desc: 'coffee', amount: 150, type: 'expense', category: 'Food', date: '2026-12-03' }),
    t({ desc: 'Movie', amount: 400, type: 'expense', category: 'Entertainment', date: '2026-12-04' }),
  ];
  const c = B.compareMonths(list, '2026-12');
  assert.equal(c.previousMonth, '2026-11');
  assert.deepEqual(c.rows.find((r) => r.category === 'Food'), { category: 'Food', current: 150, previous: 100, change: 50 });
  assert.equal(c.rows.find((r) => r.category === 'Entertainment').change, null);
  assert.equal(B.addMonths('2026-01', -1), '2025-12');
  const picks = B.quickPicks(list);
  assert.deepEqual(picks.map((p) => [p.desc, p.amount, p.count]), [['coffee', 150, 2]]);
});

test('savings goals', () => {
  const g = B.createGoal({ name: 'Laptop', target: 60000 }, () => 'g1').goal;
  const saved = B.contribute(B.contribute(g, 20000), -5000);
  assert.equal(saved.saved, 15000);
  assert.deepEqual(B.goalProgress(saved, 10000), { pct: 25, remaining: 45000, months: 5 });
  assert.equal(B.goalProgress(saved, 0).months, null);
  assert.equal(B.contribute(g, -100).saved, 0, 'never below zero');
  assert.equal(B.createGoal({ name: '', target: 5 }, () => 'x').ok, false);
});

test('backup round-trip rejects foreign or broken files', () => {
  const t = mk();
  const state = { transactions: [t({ desc: 'Coffee', amount: 120, type: 'expense', category: 'Food' })], limits: { Food: 3000, Bogus: 5 }, recurring: [], goals: [{ id: 'g', name: 'Trip', target: 100, saved: 10 }] };
  const r = B.readBackup(B.makeBackup(state));
  assert.equal(r.ok, true);
  assert.equal(r.state.transactions.length, 1);
  assert.deepEqual(r.state.limits, { Food: 3000 });
  assert.equal(r.state.goals.length, 1);
  assert.equal(B.readBackup('{"transactions": []}').ok, false);
  assert.equal(B.readBackup('not json').ok, false);
});
