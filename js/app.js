/* Budget Tracker — UI layer. All maths lives in budget.js. */
(function () {
  'use strict';
  const B = window.Budget;
  const STORE_TX = 'budget-tracker:transactions';
  const STORE_LIMITS = 'budget-tracker:limits';
  const $ = (id) => document.getElementById(id);

  const load = (key, fallback) => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  };
  const save = (key, value) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage full or blocked: the app keeps working in memory */
    }
  };

  const state = {
    transactions: B.sanitizeStored(load(STORE_TX, [])),
    limits: load(STORE_LIMITS, {}) || {},
    month: B.todayISO().slice(0, 7),
  };

  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  function fillCategories(select, list) {
    select.replaceChildren(...list.map((c) => new Option(c, c)));
  }

  function currentType() {
    return document.querySelector('input[name="type"]:checked').value;
  }

  function renderMonthFilter() {
    const months = B.monthsOf(state.transactions);
    const current = B.todayISO().slice(0, 7);
    if (!months.includes(current)) months.unshift(current);
    const fmt = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
    const select = $('monthFilter');
    select.replaceChildren(new Option('All time', 'all'), ...months.map((m) => new Option(fmt(m), m)));
    select.value = state.month;
  }

  function renderSummary(summary) {
    $('balance').textContent = B.formatMoney(summary.balance);
    $('balance').classList.toggle('negative', summary.balance < 0);
    $('income').textContent = '+' + B.formatMoney(summary.income);
    $('expense').textContent = '−' + B.formatMoney(summary.expense);

    const parts = [];
    if (summary.savingsRate !== null) parts.push(`You saved ${summary.savingsRate}% of your income`);
    if (summary.topCategory) parts.push(`top spending: ${summary.topCategory}`);
    $('insight').textContent = parts.length ? parts.join(' · ') + '.' : '';
  }

  function renderSpending(summary) {
    const max = summary.spending.length ? summary.spending[0].amount : 0;
    $('spendingChart').replaceChildren(
      ...summary.spending.map((s) => {
        const li = el('li');
        li.append(el('span', 'bar-label', s.category), el('span', 'bar-value', B.formatMoney(s.amount)));
        const track = el('div', 'bar-track');
        const fill = el('div', 'bar-fill');
        fill.style.width = `${Math.max(4, (s.amount / max) * 100)}%`;
        track.append(fill);
        li.append(track);
        return li;
      })
    );
    $('spendingEmpty').hidden = summary.spending.length > 0;
  }

  function renderBudgets() {
    // Budgets are monthly, so they always compare against a single month.
    const month = state.month === 'all' ? B.todayISO().slice(0, 7) : state.month;
    const { spending } = B.summarize(B.filterByMonth(state.transactions, month));
    const rows = B.budgetStatus(spending, state.limits);
    $('budgetList').replaceChildren(
      ...rows.map((r) => {
        const li = el('li', `budget ${r.state}`);
        const head = el('div', 'budget-head');
        head.append(
          el('span', 'bar-label', r.category),
          el('span', 'bar-value', `${B.formatMoney(r.spent)} / ${B.formatMoney(r.limit)}`)
        );
        const track = el('div', 'bar-track');
        const fill = el('div', 'bar-fill');
        fill.style.width = `${Math.min(100, r.pct)}%`;
        track.append(fill);
        const note = r.state === 'over'
          ? `Over budget by ${B.formatMoney(-r.remaining)}`
          : `${B.formatMoney(r.remaining)} left (${r.pct}% used)`;
        li.append(head, track, el('small', 'budget-note', note));
        return li;
      })
    );
    $('budgetEmpty').hidden = rows.length > 0;
  }

  function renderHistory(list) {
    $('transactionList').replaceChildren(
      ...B.sortByDateDesc(list).map((t) => {
        const li = el('li', `transaction ${t.type}`);
        const info = el('div', 'tx-info');
        info.append(
          el('span', 'tx-desc', t.desc),
          el('small', 'tx-meta', `${t.category} · ${new Date(t.date + 'T00:00:00').toLocaleDateString('en-IN')}`)
        );
        const right = el('div', 'tx-right');
        right.append(el('span', 'tx-amount', (t.type === 'income' ? '+' : '−') + B.formatMoney(t.amount)));
        const del = el('button', 'delete-btn', '×');
        del.type = 'button';
        del.setAttribute('aria-label', `Delete ${t.desc}`);
        del.dataset.id = t.id;
        right.append(del);
        li.append(info, right);
        return li;
      })
    );
    $('historyEmpty').hidden = list.length > 0;
  }

  function render() {
    renderMonthFilter();
    const visible = B.filterByMonth(state.transactions, state.month);
    const summary = B.summarize(visible);
    renderSummary(summary);
    renderSpending(summary);
    renderBudgets();
    renderHistory(visible);
  }

  function persist() {
    save(STORE_TX, state.transactions);
    save(STORE_LIMITS, state.limits);
  }

  // --- events ---
  document.querySelectorAll('input[name="type"]').forEach((r) =>
    r.addEventListener('change', () =>
      fillCategories($('category'), currentType() === 'income' ? B.INCOME_CATEGORIES : B.EXPENSE_CATEGORIES)
    )
  );

  $('transactionForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const result = B.createTransaction({
      desc: $('desc').value,
      amount: $('amount').value,
      type: currentType(),
      category: $('category').value,
      date: $('date').value,
    });
    $('formError').textContent = result.ok ? '' : result.error;
    if (!result.ok) return;
    state.transactions.push(result.tx);
    state.month = result.tx.date.slice(0, 7);
    persist();
    $('desc').value = '';
    $('amount').value = '';
    $('desc').focus();
    render();
  });

  $('transactionList').addEventListener('click', (e) => {
    const id = e.target.dataset && e.target.dataset.id;
    if (!id) return;
    state.transactions = state.transactions.filter((t) => t.id !== id);
    persist();
    render();
  });

  $('monthFilter').addEventListener('change', (e) => {
    state.month = e.target.value;
    render();
  });

  $('budgetForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const limit = Number($('budgetLimit').value);
    const category = $('budgetCategory').value;
    if (!Number.isFinite(limit) || limit < 0) return;
    if (limit === 0) delete state.limits[category];
    else state.limits[category] = limit;
    $('budgetLimit').value = '';
    persist();
    render();
  });

  $('exportBtn').addEventListener('click', () => {
    const blob = new Blob([B.toCSV(B.filterByMonth(state.transactions, state.month))], { type: 'text/csv' });
    const a = el('a');
    a.href = URL.createObjectURL(blob);
    a.download = `budget-${state.month}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  $('clearBtn').addEventListener('click', () => {
    if (!state.transactions.length) return;
    if (!confirm('Delete every transaction? This cannot be undone.')) return;
    state.transactions = [];
    persist();
    render();
  });

  // --- init ---
  fillCategories($('category'), B.EXPENSE_CATEGORIES);
  fillCategories($('budgetCategory'), B.EXPENSE_CATEGORIES);
  $('date').value = B.todayISO();
  render();
})();
