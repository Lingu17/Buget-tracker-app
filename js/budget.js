/*
 * Budget Tracker — pure logic (no DOM).
 * Works as a browser global (window.Budget) and as a CommonJS module for tests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Budget = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const INCOME_CATEGORIES = ['Salary', 'Freelance', 'Investments', 'Gifts', 'Other income'];
  const EXPENSE_CATEGORIES = [
    'Food', 'Rent', 'Transport', 'Utilities', 'Shopping',
    'Health', 'Entertainment', 'Education', 'Other',
  ];

  const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
  const formatMoney = (n) => inr.format(n);

  /** Round to paise to avoid floating-point drift (0.1 + 0.2). */
  const toPaise = (n) => Math.round(Number(n) * 100);
  const fromPaise = (p) => p / 100;

  function todayISO(date = new Date()) {
    const tz = date.getTimezoneOffset() * 60000;
    return new Date(date.getTime() - tz).toISOString().slice(0, 10);
  }

  /**
   * Validate raw form input. Returns { ok: true, tx } or { ok: false, error }.
   * Amounts are entered as positive numbers; `type` decides the sign.
   */
  function createTransaction(input, idFn = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7)) {
    const desc = String(input.desc ?? '').trim();
    const type = input.type === 'income' ? 'income' : input.type === 'expense' ? 'expense' : null;
    const amount = Number(input.amount);
    const date = String(input.date || '');
    const categories = type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
    const category = categories.includes(input.category) ? input.category : null;

    if (!desc) return { ok: false, error: 'Please enter a description.' };
    if (desc.length > 80) return { ok: false, error: 'Description must be 80 characters or fewer.' };
    if (!type) return { ok: false, error: 'Choose income or expense.' };
    if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: 'Enter an amount greater than zero.' };
    if (amount > 1e9) return { ok: false, error: 'That amount is too large.' };
    if (!category) return { ok: false, error: 'Choose a category.' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
      return { ok: false, error: 'Choose a valid date.' };
    }

    return {
      ok: true,
      tx: { id: idFn(), desc, type, category, date, amount: fromPaise(toPaise(amount)) },
    };
  }

  /** Transactions in a month ("YYYY-MM"); "all" returns every transaction. */
  function filterByMonth(transactions, month) {
    if (!month || month === 'all') return transactions.slice();
    return transactions.filter((t) => t.date.startsWith(month));
  }

  function summarize(transactions) {
    let income = 0;
    let expense = 0;
    const byCategory = {};
    for (const t of transactions) {
      const p = toPaise(t.amount);
      if (t.type === 'income') income += p;
      else {
        expense += p;
        byCategory[t.category] = (byCategory[t.category] || 0) + p;
      }
    }
    const spending = Object.entries(byCategory)
      .map(([category, p]) => ({ category, amount: fromPaise(p) }))
      .sort((a, b) => b.amount - a.amount);
    return {
      income: fromPaise(income),
      expense: fromPaise(expense),
      balance: fromPaise(income - expense),
      savingsRate: income > 0 ? Math.round(((income - expense) / income) * 100) : null,
      spending,
      topCategory: spending.length ? spending[0].category : null,
    };
  }

  /** Compare spending with per-category monthly limits. */
  function budgetStatus(spending, limits) {
    return Object.entries(limits || {})
      .filter(([, limit]) => Number(limit) > 0)
      .map(([category, limit]) => {
        const spent = (spending.find((s) => s.category === category) || { amount: 0 }).amount;
        const pct = Math.round((spent / limit) * 100);
        return {
          category,
          limit: Number(limit),
          spent,
          remaining: fromPaise(toPaise(limit) - toPaise(spent)),
          pct,
          state: pct >= 100 ? 'over' : pct >= 80 ? 'warn' : 'ok',
        };
      })
      .sort((a, b) => b.pct - a.pct);
  }

  /** Distinct months present in the data, newest first. */
  function monthsOf(transactions) {
    return [...new Set(transactions.map((t) => t.date.slice(0, 7)))].sort().reverse();
  }

  function sortByDateDesc(transactions) {
    return transactions.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }

  function toCSV(transactions) {
    const esc = (v) => {
      const s = String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = [['Date', 'Description', 'Category', 'Type', 'Amount']];
    for (const t of sortByDateDesc(transactions)) {
      rows.push([t.date, t.desc, t.category, t.type, (t.type === 'expense' ? -t.amount : t.amount).toFixed(2)]);
    }
    return rows.map((r) => r.map(esc).join(',')).join('\n');
  }

  /** Keep only well-formed records when loading saved data. */
  function sanitizeStored(list) {
    if (!Array.isArray(list)) return [];
    return list.filter(
      (t) => t && typeof t.id === 'string' && typeof t.desc === 'string' &&
        (t.type === 'income' || t.type === 'expense') && Number.isFinite(t.amount) && t.amount > 0 &&
        typeof t.category === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.date)
    );
  }


  // ---------- Everyday tools ----------

  /** Search history by text (description or category) and narrow by type and category. */
  function filterTransactions(transactions, { query = '', type = 'all', category = 'all' } = {}) {
    const q = query.trim().toLowerCase();
    return transactions.filter(
      (t) => (type === 'all' || t.type === type) &&
        (category === 'all' || t.category === category) &&
        (!q || t.desc.toLowerCase().includes(q) || t.category.toLowerCase().includes(q))
    );
  }

  /** Replace a transaction after validating the edited values; the id is kept. */
  function updateTransaction(transactions, id, input) {
    const result = createTransaction(input, () => id);
    if (!result.ok) return result;
    if (!transactions.some((t) => t.id === id)) return { ok: false, error: 'That transaction no longer exists.' };
    return { ok: true, transactions: transactions.map((t) => (t.id === id ? result.tx : t)) };
  }

  const daysIn = (year, month1) => new Date(year, month1, 0).getDate();
  const monthKey = (y, m1) => `${y}-${String(m1).padStart(2, '0')}`;
  const addMonths = (ym, n) => {
    const [y, m] = ym.split('-').map(Number);
    const d = new Date(y, m - 1 + n, 1);
    return monthKey(d.getFullYear(), d.getMonth() + 1);
  };
  /** The rule's date in a month, clamped (a rule on the 31st runs on 28/29 Feb). */
  const ruleDate = (rule, ym) => {
    const [y, m] = ym.split('-').map(Number);
    return `${ym}-${String(Math.min(rule.day, daysIn(y, m))).padStart(2, '0')}`;
  };

  /** A monthly repeating income or expense (rent, salary, subscriptions). */
  function createRecurring(input, idFn) {
    const day = Number(input.day);
    const base = createTransaction({ ...input, date: '2000-01-01' }, idFn);
    if (!base.ok) return base;
    if (!Number.isInteger(day) || day < 1 || day > 31) return { ok: false, error: 'Day of month must be 1–31.' };
    const { desc, type, category, amount, id } = base.tx;
    const start = String(input.start || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(start)) return { ok: false, error: 'Choose a start month.' };
    return { ok: true, rule: { id, desc, type, category, amount, day, start, lastPosted: null } };
  }

  /** Post every occurrence that is due up to `today` and not posted yet. Returns new transactions and updated rules. */
  function postDueRecurring(rules, today, idFn) {
    const now = todayISO(today);
    const created = [];
    const updated = rules.map((rule) => {
      let ym = rule.lastPosted ? addMonths(rule.lastPosted, 1) : rule.start;
      let last = rule.lastPosted;
      for (let guard = 0; guard < 120 && ruleDate(rule, ym) <= now; guard++) {
        created.push({ id: idFn(), desc: rule.desc, type: rule.type, category: rule.category, amount: rule.amount, date: ruleDate(rule, ym), recurringId: rule.id });
        last = ym;
        ym = addMonths(ym, 1);
      }
      return last === rule.lastPosted ? rule : { ...rule, lastPosted: last };
    });
    return { created, rules: updated };
  }

  /** Recurring expenses whose next date falls within `days` days. */
  function upcomingBills(rules, today, days = 7) {
    const now = todayISO(today);
    const end = todayISO(new Date(new Date(now + 'T00:00:00').getTime() + days * 86400000));
    return rules
      .filter((r) => r.type === 'expense')
      .map((r) => {
        const ym = r.lastPosted ? addMonths(r.lastPosted, 1) : r.start;
        const date = ruleDate(r, ym < now.slice(0, 7) ? now.slice(0, 7) : ym);
        const daysLeft = Math.round((Date.parse(date) - Date.parse(now)) / 86400000);
        return { ...r, date, daysLeft };
      })
      .filter((r) => r.date >= now && r.date <= end)
      .sort((a, b) => (a.date < b.date ? -1 : 1));
  }

  /** How much can be spent per day for the rest of the month (budgets if set, otherwise this month's income). */
  function dailyAllowance(transactions, limits, today) {
    const now = todayISO(today);
    const [y, m, d] = now.split('-').map(Number);
    const daysLeft = daysIn(y, m) - d + 1;
    const { income, expense, spending } = summarize(filterByMonth(transactions, now.slice(0, 7)));
    const budgeted = Object.values(limits || {}).reduce((s, v) => s + (Number(v) > 0 ? Number(v) : 0), 0);
    let left;
    let basis;
    if (budgeted > 0) {
      const spentInBudgets = spending.filter((s) => Number(limits[s.category]) > 0).reduce((s, x) => s + x.amount, 0);
      left = budgeted - spentInBudgets;
      basis = 'budgets';
    } else if (income > 0) {
      left = income - expense;
      basis = 'income';
    } else return null;
    return { left: fromPaise(toPaise(left)), daysLeft, perDay: left > 0 ? fromPaise(Math.floor(toPaise(left) / daysLeft)) : 0, basis };
  }

  /** Spending per category this month versus the previous month. */
  function compareMonths(transactions, month) {
    const prev = addMonths(month, -1);
    const cur = summarize(filterByMonth(transactions, month));
    const old = summarize(filterByMonth(transactions, prev));
    const cats = new Set([...cur.spending, ...old.spending].map((s) => s.category));
    const amt = (sum, c) => (sum.spending.find((s) => s.category === c) || { amount: 0 }).amount;
    const rows = [...cats].map((category) => {
      const current = amt(cur, category);
      const previous = amt(old, category);
      return { category, current, previous, change: previous ? Math.round(((current - previous) / previous) * 100) : null };
    }).sort((a, b) => b.current - a.current);
    return { previousMonth: prev, total: { current: cur.expense, previous: old.expense }, rows };
  }

  /** Most frequent recent entries (description + category + type) for one-tap re-entry. */
  function quickPicks(transactions, n = 5) {
    const counts = new Map();
    for (const t of sortByDateDesc(transactions).slice(0, 200)) {
      const key = `${t.type}|${t.category}|${t.desc.toLowerCase()}`;
      const entry = counts.get(key);
      if (entry) entry.count += 1;
      else counts.set(key, { desc: t.desc, type: t.type, category: t.category, amount: t.amount, count: 1 });
    }
    return [...counts.values()].filter((p) => p.count > 1).sort((a, b) => b.count - a.count).slice(0, n);
  }

  function createGoal(input, idFn) {
    const name = String(input.name || '').trim();
    const target = Number(input.target);
    if (!name || name.length > 40) return { ok: false, error: 'Give the goal a name (up to 40 characters).' };
    if (!Number.isFinite(target) || target <= 0 || target > 1e9) return { ok: false, error: 'Enter a target amount greater than zero.' };
    return { ok: true, goal: { id: idFn(), name, target: fromPaise(toPaise(target)), saved: 0 } };
  }

  function contribute(goal, amount) {
    const a = Number(amount);
    if (!Number.isFinite(a) || a === 0) return goal;
    return { ...goal, saved: Math.max(0, fromPaise(toPaise(goal.saved) + toPaise(a))) };
  }

  /** Progress and, from the monthly saving rate, roughly how many months are left. */
  function goalProgress(goal, monthlySaving) {
    const pct = Math.min(100, Math.round((goal.saved / goal.target) * 100));
    const remaining = Math.max(0, fromPaise(toPaise(goal.target) - toPaise(goal.saved)));
    const months = remaining === 0 ? 0 : monthlySaving > 0 ? Math.ceil(remaining / monthlySaving) : null;
    return { pct, remaining, months };
  }

  const BACKUP_VERSION = 1;
  function makeBackup(state, now = new Date()) {
    return JSON.stringify({ app: 'budget-tracker', version: BACKUP_VERSION, exportedAt: now.toISOString(),
      transactions: state.transactions, limits: state.limits, recurring: state.recurring, goals: state.goals }, null, 2);
  }

  /** Validate a backup file before it replaces anything. */
  function readBackup(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return { ok: false, error: 'This file is not valid JSON.' };
    }
    if (!data || data.app !== 'budget-tracker' || !Array.isArray(data.transactions)) {
      return { ok: false, error: 'This is not a Budget Tracker backup.' };
    }
    const limits = {};
    for (const [k, v] of Object.entries(data.limits || {})) if (EXPENSE_CATEGORIES.includes(k) && Number(v) > 0) limits[k] = Number(v);
    const recurring = (Array.isArray(data.recurring) ? data.recurring : []).filter(
      (r) => r && typeof r.id === 'string' && typeof r.desc === 'string' && Number.isFinite(r.amount) && r.amount > 0 &&
        Number.isInteger(r.day) && /^\d{4}-\d{2}$/.test(r.start) && (r.type === 'income' || r.type === 'expense')
    );
    const goals = (Array.isArray(data.goals) ? data.goals : []).filter(
      (g) => g && typeof g.id === 'string' && typeof g.name === 'string' && Number.isFinite(g.target) && g.target > 0 && Number.isFinite(g.saved)
    );
    return { ok: true, state: { transactions: sanitizeStored(data.transactions), limits, recurring, goals } };
  }

  return {
    INCOME_CATEGORIES, EXPENSE_CATEGORIES, formatMoney, todayISO, createTransaction,
    filterByMonth, summarize, budgetStatus, monthsOf, sortByDateDesc, toCSV, sanitizeStored,
    filterTransactions, updateTransaction, createRecurring, postDueRecurring, upcomingBills, dailyAllowance,
    compareMonths, quickPicks, createGoal, contribute, goalProgress, makeBackup, readBackup, addMonths,
  };
});
