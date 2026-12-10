/* Budget Tracker — UI layer. All maths lives in budget.js. */
(function () {
  'use strict';
  const B = window.Budget;
  const KEYS = {
    tx: 'budget-tracker:transactions',
    limits: 'budget-tracker:limits',
    recurring: 'budget-tracker:recurring',
    goals: 'budget-tracker:goals',
  };
  const $ = (id) => document.getElementById(id);
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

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

  // Stored data goes through the same validation as a restored backup.
  const restored = B.readBackup(JSON.stringify({
    app: 'budget-tracker',
    transactions: load(KEYS.tx, []),
    limits: load(KEYS.limits, {}),
    recurring: load(KEYS.recurring, []),
    goals: load(KEYS.goals, []),
  })).state;

  const state = {
    ...restored,
    month: B.todayISO().slice(0, 7),
    editingId: null,
    filters: { query: '', type: 'all', category: 'all' },
  };

  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const button = (text, cls, attrs = {}) => {
    const b = el('button', cls, text);
    b.type = 'button';
    for (const [k, v] of Object.entries(attrs)) b.setAttribute(k, v);
    return b;
  };
  const monthLabel = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const dateLabel = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

  function fillCategories(select, list) {
    select.replaceChildren(...list.map((c) => new Option(c, c)));
  }
  const checkedValue = (name) => document.querySelector(`input[name="${name}"]:checked`).value;
  const setChecked = (name, value) => {
    document.querySelector(`input[name="${name}"][value="${value}"]`).checked = true;
  };

  function persist() {
    save(KEYS.tx, state.transactions);
    save(KEYS.limits, state.limits);
    save(KEYS.recurring, state.recurring);
    save(KEYS.goals, state.goals);
  }

  /** Average monthly saving over the months with data, used to estimate goal dates. */
  function monthlySaving() {
    const months = B.monthsOf(state.transactions).slice(0, 3);
    if (!months.length) return 0;
    const total = months.reduce((sum, m) => sum + B.summarize(B.filterByMonth(state.transactions, m)).balance, 0);
    return total / months.length;
  }

  // ---------- rendering ----------

  function renderMonthFilter() {
    const months = B.monthsOf(state.transactions);
    const current = B.todayISO().slice(0, 7);
    if (!months.includes(current)) months.unshift(current);
    const select = $('monthFilter');
    select.replaceChildren(new Option('All time', 'all'), ...months.map((m) => new Option(monthLabel(m), m)));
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

  function renderAllowance() {
    const a = B.dailyAllowance(state.transactions, state.limits, new Date());
    const node = $('allowance');
    node.classList.toggle('low', !!a && a.perDay <= 0);
    if (!a || state.month !== B.todayISO().slice(0, 7)) {
      node.textContent = '';
      return;
    }
    const source = a.basis === 'budgets' ? 'your budgets' : 'this month’s income';
    node.textContent = a.perDay > 0
      ? `You can spend ${B.formatMoney(a.perDay)} a day for the next ${a.daysLeft} day${a.daysLeft === 1 ? '' : 's'} (based on ${source}).`
      : `Nothing left to spend this month based on ${source}.`;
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

  function renderCompare() {
    const month = state.month === 'all' ? B.todayISO().slice(0, 7) : state.month;
    const c = B.compareMonths(state.transactions, month);
    $('compare-heading').textContent = `${monthLabel(month)} vs ${monthLabel(c.previousMonth)}`;
    const body = $('compareTable').tBodies[0];
    body.replaceChildren(
      ...c.rows.map((r) => {
        const tr = el('tr');
        const change = el('td');
        if (r.change === null) change.textContent = 'new';
        else {
          change.textContent = `${r.change > 0 ? '+' : ''}${r.change}%`;
          change.className = r.change > 0 ? 'up' : r.change < 0 ? 'down' : '';
        }
        tr.append(el('td', '', r.category), el('td', '', B.formatMoney(r.previous)), el('td', '', B.formatMoney(r.current)), change);
        return tr;
      })
    );
    const has = c.rows.length > 0;
    $('compareTable').hidden = !has;
    $('compareEmpty').hidden = has;
    const { current, previous } = c.total;
    $('compareTotal').textContent = has && previous > 0
      ? `Total spending ${current > previous ? 'up' : current < previous ? 'down' : 'unchanged'}: ${B.formatMoney(current)} vs ${B.formatMoney(previous)}.`
      : '';
  }

  function renderRecurring() {
    const due = B.upcomingBills(state.recurring, new Date(), 7);
    $('dueSoon').replaceChildren(
      ...due.map((b) => el('div', 'due-item',
        `${b.desc}: ${B.formatMoney(b.amount)} due ${b.daysLeft === 0 ? 'today' : b.daysLeft === 1 ? 'tomorrow' : `in ${b.daysLeft} days`} (${dateLabel(b.date)})`))
    );
    $('recurringList').replaceChildren(
      ...state.recurring.map((r) => {
        const li = el('li');
        const info = el('div');
        info.append(
          el('div', '', `${r.desc} · ${r.type === 'income' ? '+' : '−'}${B.formatMoney(r.amount)}`),
          el('div', 'meta', `${r.category} · every month on day ${r.day}`)
        );
        li.append(info, button('×', 'delete-btn', { 'data-recurring': r.id, 'aria-label': `Stop recurring ${r.desc}` }));
        return li;
      })
    );
  }

  function renderGoals() {
    const saving = monthlySaving();
    $('goalList').replaceChildren(
      ...state.goals.map((g) => {
        const p = B.goalProgress(g, saving);
        const li = el('li', `goal${p.pct >= 100 ? ' done' : ''}`);
        const head = el('div', 'goal-head');
        head.append(el('strong', '', g.name), el('span', 'meta', `${B.formatMoney(g.saved)} / ${B.formatMoney(g.target)} · ${p.pct}%`));
        const track = el('div', 'bar-track');
        const fill = el('div', 'bar-fill');
        fill.style.width = `${p.pct}%`;
        track.append(fill);
        const eta = p.months === 0 ? 'Goal reached — well done!'
          : p.months === null ? `${B.formatMoney(p.remaining)} to go.`
            : `${B.formatMoney(p.remaining)} to go · about ${p.months} month${p.months === 1 ? '' : 's'} at your current saving rate.`;
        const actions = el('div', 'goal-actions');
        const amount = el('input');
        amount.type = 'number';
        amount.min = '1';
        amount.step = '1';
        amount.placeholder = 'Amount (₹)';
        amount.setAttribute('aria-label', `Amount for ${g.name}`);
        actions.append(
          amount,
          button('Add', '', { 'data-goal': g.id, 'data-sign': '1' }),
          button('Withdraw', 'ghost', { 'data-goal': g.id, 'data-sign': '-1' }),
          button('×', 'delete-btn', { 'data-goal-delete': g.id, 'aria-label': `Delete goal ${g.name}` })
        );
        li.append(head, track, el('small', 'meta', eta), actions);
        return li;
      })
    );
    $('goalEmpty').hidden = state.goals.length > 0;
  }

  function renderQuickPicks() {
    const picks = B.quickPicks(state.transactions, 5);
    $('quickPicks').replaceChildren(
      ...picks.map((p, i) => button(`${p.desc} · ${B.formatMoney(p.amount)}`, 'chip', { 'data-pick': i, title: `Add ${p.desc} again for today` }))
    );
    $('quickPicks').picks = picks;
  }

  function renderCategoryFilter() {
    const select = $('categoryFilter');
    const current = state.filters.category;
    const list = state.filters.type === 'income' ? B.INCOME_CATEGORIES
      : state.filters.type === 'expense' ? B.EXPENSE_CATEGORIES
        : [...B.EXPENSE_CATEGORIES, ...B.INCOME_CATEGORIES];
    select.replaceChildren(new Option('All categories', 'all'), ...list.map((c) => new Option(c, c)));
    select.value = list.includes(current) ? current : 'all';
    state.filters.category = select.value;
  }

  function renderHistory(list) {
    const shown = B.filterTransactions(list, state.filters);
    $('transactionList').replaceChildren(
      ...B.sortByDateDesc(shown).map((t) => {
        const li = el('li', `transaction ${t.type}`);
        const info = el('div', 'tx-info');
        const desc = el('span', 'tx-desc', t.desc);
        if (t.recurringId) desc.append(el('span', 'tag', 'recurring'));
        info.append(desc, el('small', 'tx-meta', `${t.category} · ${new Date(t.date + 'T00:00:00').toLocaleDateString('en-IN')}`));
        const right = el('div', 'tx-right');
        right.append(
          el('span', 'tx-amount', (t.type === 'income' ? '+' : '−') + B.formatMoney(t.amount)),
          button('✎', 'icon-btn', { 'data-edit': t.id, 'aria-label': `Edit ${t.desc}` }),
          button('×', 'delete-btn', { 'data-id': t.id, 'aria-label': `Delete ${t.desc}` })
        );
        li.append(info, right);
        return li;
      })
    );
    const filtered = shown.length !== list.length;
    $('historyEmpty').hidden = shown.length > 0;
    $('historyEmpty').textContent = filtered ? 'No transactions match your search.' : 'No transactions yet. Add your first one above.';
  }

  function render() {
    renderMonthFilter();
    const visible = B.filterByMonth(state.transactions, state.month);
    const summary = B.summarize(visible);
    renderSummary(summary);
    renderAllowance();
    renderSpending(summary);
    renderBudgets();
    renderCompare();
    renderRecurring();
    renderGoals();
    renderQuickPicks();
    renderCategoryFilter();
    renderHistory(visible);
  }

  // ---------- undo toast ----------

  let undoState = null;
  let toastTimer = null;
  function offerUndo(message, previous) {
    undoState = previous;
    $('toastText').textContent = message;
    $('undoBtn').hidden = !previous;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      $('toast').hidden = true;
      undoState = null;
    }, 6000);
  }
  $('undoBtn').addEventListener('click', () => {
    if (!undoState) return;
    Object.assign(state, undoState);
    undoState = null;
    $('toast').hidden = true;
    persist();
    render();
  });
  const snapshot = () => ({
    transactions: state.transactions.slice(),
    recurring: state.recurring.slice(),
    goals: state.goals.slice(),
    limits: { ...state.limits },
  });

  // ---------- add / edit transactions ----------

  function syncCategoryOptions(keep) {
    fillCategories($('category'), checkedValue('type') === 'income' ? B.INCOME_CATEGORIES : B.EXPENSE_CATEGORIES);
    if (keep) $('category').value = keep;
  }

  function stopEditing() {
    state.editingId = null;
    $('submitBtn').textContent = 'Add transaction';
    $('cancelEdit').hidden = true;
    $('add-heading').textContent = 'Add transaction';
    document.querySelector('.form-section').classList.remove('editing');
    $('desc').value = '';
    $('amount').value = '';
    $('date').value = B.todayISO();
    $('formError').textContent = '';
  }

  function startEditing(id) {
    const t = state.transactions.find((x) => x.id === id);
    if (!t) return;
    state.editingId = id;
    setChecked('type', t.type);
    syncCategoryOptions(t.category);
    $('desc').value = t.desc;
    $('amount').value = t.amount;
    $('date').value = t.date;
    $('submitBtn').textContent = 'Save changes';
    $('cancelEdit').hidden = false;
    $('add-heading').textContent = 'Edit transaction';
    const section = document.querySelector('.form-section');
    section.classList.add('editing');
    section.scrollIntoView({ behavior: 'smooth', block: 'center' });
    $('desc').focus({ preventScroll: true });
  }

  document.querySelectorAll('input[name="type"]').forEach((r) => r.addEventListener('change', () => syncCategoryOptions()));
  document.querySelectorAll('input[name="rtype"]').forEach((r) =>
    r.addEventListener('change', () =>
      fillCategories($('rCategory'), checkedValue('rtype') === 'income' ? B.INCOME_CATEGORIES : B.EXPENSE_CATEGORIES)
    )
  );

  $('transactionForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = {
      desc: $('desc').value,
      amount: $('amount').value,
      type: checkedValue('type'),
      category: $('category').value,
      date: $('date').value,
    };
    if (state.editingId) {
      const result = B.updateTransaction(state.transactions, state.editingId, input);
      $('formError').textContent = result.ok ? '' : result.error;
      if (!result.ok) return;
      state.transactions = result.transactions;
      state.month = input.date.slice(0, 7);
      stopEditing();
    } else {
      const result = B.createTransaction(input);
      $('formError').textContent = result.ok ? '' : result.error;
      if (!result.ok) return;
      state.transactions.push(result.tx);
      state.month = result.tx.date.slice(0, 7);
      $('desc').value = '';
      $('amount').value = '';
      $('desc').focus();
    }
    persist();
    render();
  });

  $('cancelEdit').addEventListener('click', stopEditing);

  $('quickPicks').addEventListener('click', (e) => {
    const i = e.target.dataset && e.target.dataset.pick;
    if (i === undefined) return;
    const p = $('quickPicks').picks[Number(i)];
    const result = B.createTransaction({ ...p, date: B.todayISO() });
    if (!result.ok) return;
    state.transactions.push(result.tx);
    state.month = result.tx.date.slice(0, 7);
    persist();
    render();
    offerUndo(`Added ${p.desc} (${B.formatMoney(p.amount)}).`, { ...snapshot(), transactions: state.transactions.filter((t) => t.id !== result.tx.id) });
  });

  $('transactionList').addEventListener('click', (e) => {
    const target = e.target.closest('button');
    if (!target) return;
    if (target.dataset.edit) return startEditing(target.dataset.edit);
    const id = target.dataset.id;
    if (!id) return;
    const removed = state.transactions.find((t) => t.id === id);
    const before = snapshot();
    state.transactions = state.transactions.filter((t) => t.id !== id);
    if (state.editingId === id) stopEditing();
    persist();
    render();
    offerUndo(`Deleted “${removed.desc}”.`, before);
  });

  // ---------- filters ----------

  $('monthFilter').addEventListener('change', (e) => {
    state.month = e.target.value;
    render();
  });
  $('search').addEventListener('input', (e) => {
    state.filters.query = e.target.value;
    renderHistory(B.filterByMonth(state.transactions, state.month));
  });
  $('typeFilter').addEventListener('change', (e) => {
    state.filters.type = e.target.value;
    renderCategoryFilter();
    renderHistory(B.filterByMonth(state.transactions, state.month));
  });
  $('categoryFilter').addEventListener('change', (e) => {
    state.filters.category = e.target.value;
    renderHistory(B.filterByMonth(state.transactions, state.month));
  });

  // ---------- budgets ----------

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

  // ---------- recurring ----------

  function postDue() {
    const { created, rules } = B.postDueRecurring(state.recurring, new Date(), newId);
    state.recurring = rules;
    if (created.length) state.transactions.push(...created);
    return created.length;
  }

  $('recurringForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const result = B.createRecurring({
      desc: $('rDesc').value,
      amount: $('rAmount').value,
      type: checkedValue('rtype'),
      category: $('rCategory').value,
      day: $('rDay').value,
      start: B.todayISO().slice(0, 7),
    }, newId);
    $('recurringError').textContent = result.ok ? '' : result.error;
    if (!result.ok) return;
    state.recurring.push(result.rule);
    const posted = postDue();
    $('rDesc').value = '';
    $('rAmount').value = '';
    $('rDay').value = '';
    persist();
    render();
    if (posted) offerUndo(`${result.rule.desc} added for this month too.`, { ...snapshot(), recurring: state.recurring.filter((r) => r.id !== result.rule.id), transactions: state.transactions.filter((t) => t.recurringId !== result.rule.id) });
  });

  $('recurringList').addEventListener('click', (e) => {
    const id = e.target.dataset && e.target.dataset.recurring;
    if (!id) return;
    const rule = state.recurring.find((r) => r.id === id);
    const before = snapshot();
    state.recurring = state.recurring.filter((r) => r.id !== id);
    persist();
    render();
    offerUndo(`Stopped “${rule.desc}”. Past entries are kept.`, before);
  });

  // ---------- goals ----------

  $('goalForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const result = B.createGoal({ name: $('goalName').value, target: $('goalTarget').value }, newId);
    $('goalError').textContent = result.ok ? '' : result.error;
    if (!result.ok) return;
    state.goals.push(result.goal);
    $('goalName').value = '';
    $('goalTarget').value = '';
    persist();
    render();
  });

  $('goalList').addEventListener('click', (e) => {
    const t = e.target;
    if (t.dataset.goalDelete) {
      const goal = state.goals.find((g) => g.id === t.dataset.goalDelete);
      const before = snapshot();
      state.goals = state.goals.filter((g) => g.id !== goal.id);
      persist();
      render();
      offerUndo(`Deleted goal “${goal.name}”.`, before);
      return;
    }
    if (!t.dataset.goal) return;
    const input = t.parentElement.querySelector('input');
    const amount = Number(input.value);
    if (!Number.isFinite(amount) || amount <= 0) {
      input.focus();
      return;
    }
    state.goals = state.goals.map((g) => (g.id === t.dataset.goal ? B.contribute(g, amount * Number(t.dataset.sign)) : g));
    persist();
    render();
  });

  // ---------- export, backup, restore ----------

  function download(name, text, type) {
    const blob = new Blob([text], { type });
    const a = el('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 0);
  }

  $('exportBtn').addEventListener('click', () => {
    download(`budget-${state.month}.csv`, B.toCSV(B.filterByMonth(state.transactions, state.month)), 'text/csv');
  });

  $('backupBtn').addEventListener('click', () => {
    download(`budget-backup-${B.todayISO()}.json`, B.makeBackup(state), 'application/json');
  });

  $('restoreFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const result = B.readBackup(await file.text());
    if (!result.ok) {
      offerUndo(result.error, null);
      return;
    }
    if (!confirm(`Replace your data with this backup (${result.state.transactions.length} transactions)?`)) return;
    const before = snapshot();
    Object.assign(state, result.state);
    stopEditing();
    persist();
    render();
    offerUndo('Backup restored.', before);
  });

  $('clearBtn').addEventListener('click', () => {
    if (!state.transactions.length) return;
    if (!confirm('Delete every transaction? Recurring rules, budgets and goals are kept.')) return;
    const before = snapshot();
    state.transactions = [];
    stopEditing();
    persist();
    render();
    offerUndo('All transactions deleted.', before);
  });

  // Keyboard: "/" searches history, "n" starts a new entry, Esc cancels editing.
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    if (e.key === 'Escape' && state.editingId) stopEditing();
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === '/') {
      e.preventDefault();
      $('search').focus();
    } else if (e.key === 'n') {
      e.preventDefault();
      $('desc').focus();
    }
  });

  // ---------- init ----------
  syncCategoryOptions();
  fillCategories($('budgetCategory'), B.EXPENSE_CATEGORIES);
  fillCategories($('rCategory'), B.EXPENSE_CATEGORIES);
  $('date').value = B.todayISO();
  if (postDue()) persist();
  render();
})();
