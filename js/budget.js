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

  return {
    INCOME_CATEGORIES, EXPENSE_CATEGORIES, formatMoney, todayISO, createTransaction,
    filterByMonth, summarize, budgetStatus, monthsOf, sortByDateDesc, toCSV, sanitizeStored,
  };
});
