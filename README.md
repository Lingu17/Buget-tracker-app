<p align="center">
  <img src="docs/assets/readme-hero.svg" alt="Budget Tracker — Log it in a second. Know your balance. Add, total, review, clean." width="1200" />
</p>

<p align="center">
  <strong>A fast, dependency-free budget tracker.</strong><br />
  Log income and expenses, set monthly category budgets and see where your money goes, all saved in your browser.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/HTML5-CSS3-E34F26?style=flat-square" alt="HTML5 and CSS3" />
  <img src="https://img.shields.io/badge/JavaScript-vanilla-F7DF1E?style=flat-square" alt="Vanilla JavaScript" />
  <img src="https://img.shields.io/badge/Dependencies-none-111827?style=flat-square" alt="No dependencies" />
  <img src="https://img.shields.io/badge/Build%20step-none-16a34a?style=flat-square" alt="No build step" />
</p>

<p align="center">
  <a href="#the-product">Product</a> ·
  <a href="#engineering-decisions">Engineering</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#run-locally">Run locally</a> ·
  <a href="#creator">Creator</a>
</p>

---

## About

A personal budget app that runs entirely in your browser. Log income and expenses in seconds, set a monthly limit for each category and see at a glance where your money goes and how much you can still spend today.

It is built for the everyday money routine: rent and subscriptions are posted automatically as recurring bills, bills due in the next seven days are listed, and a daily allowance shows how much is safe to spend for the rest of the month. You can compare this month with last month, save towards goals, reuse frequent entries with one tap, search and filter your history, edit or undo any change, and back everything up to a file.

**Who it's for:** students, families and anyone who wants a simple monthly budget without creating an account.

**Privacy:** there is no server and no sign-up. Data stays in your browser's storage until you export it.

## The product

Most budgeting apps ask for an account and a setup wizard before you can log a single expense, so people stop using them.

**Budget Tracker opens instantly, needs no account and still answers the real question: where is my money going?** Log a transaction in a few seconds, set a monthly limit for the categories you care about, and get warned before you overspend. Everything is saved in your browser.

| Capability | What you can do |
| :--- | :--- |
| **Fast entry** | Pick income or expense, type a description and amount, choose a category and date. |
| **Live totals** | Balance, income and expenses (formatted in ₹ with Indian digit grouping) update after every change. |
| **Monthly view** | Switch between months or *All time*; totals, charts and history follow the selected period. |
| **Spending by category** | A bar chart ranks where the money went, with your savings rate and top category as a one-line insight. |
| **Category budgets** | Set a monthly limit per expense category; bars turn amber at 80 % and red when you go over, with the amount left or over. |
| **Saved automatically** | Transactions and budgets persist in `localStorage`, so a reload keeps your data. |
| **Export** | Download the selected period as a CSV file for a spreadsheet. |
| **Safe input** | Empty descriptions, zero or negative amounts, wrong categories and invalid dates are rejected with a clear message. |
| **Accessible, responsive UI** | A clean light design with labelled controls, keyboard focus styles and a layout that works on phones. |

### Everyday money tools

Ten tools for the things people actually do with a budget every week:

| # | Tool | What it does |
| :--- | :--- | :--- |
| 1 | **Search & filter** | Find any entry by text, and narrow the history to income or expenses and one category. Press `/` to jump to search. |
| 2 | **Edit entries** | Fix a typo, amount or date with the ✎ button; the edit is validated like a new entry. `Esc` cancels. |
| 3 | **Undo** | Deleting an entry, a goal, a recurring bill or the whole history shows an *Undo* toast for six seconds. |
| 4 | **Recurring bills & income** | Rent, salary or subscriptions are added automatically on their day each month, including months you missed; a 31st falls back to the month's last day. |
| 5 | **Bills due this week** | Recurring expenses due in the next seven days are listed so nothing is a surprise. |
| 6 | **Daily spending allowance** | "You can spend ₹X a day for the next N days", from what is left of your budgets (or this month's income). |
| 7 | **Month vs last month** | Spending per category against the previous month with the percentage change. |
| 8 | **Quick add** | Entries you repeat (coffee, groceries, metro card) become one-tap chips that add them for today. |
| 9 | **Savings goals** | Set a target, add or withdraw savings, and see an estimate of the months left at your current saving rate. |
| 10 | **Backup & restore** | Download everything (transactions, budgets, recurring bills, goals) as JSON and restore it on another device; files are validated first. |

### A workflow you can follow

**Add "Salary ₹50,000" → add "Rent ₹15,000" → set Rent budget ₹12,000 → Rent turns red: "Over budget by ₹3,000" → export the month as CSV**

**Add rent as a recurring bill on the 5th → it is logged every month by itself → see "Internet due in 2 days" → check today's spending allowance → move savings into a "Laptop" goal → back up to JSON**

## Engineering decisions

| Engineering problem | Implementation | Inspect the code |
| :--- | :--- | :--- |
| Money maths in floating point drifts (`0.1 + 0.2`) | Totals are summed in integer paise and converted back once. | [`js/budget.js`](js/budget.js) |
| Totals must never disagree with the list | One `render()` pass derives summary, chart, budgets and history from the same filtered array. | [`js/app.js`](js/app.js) |
| Logic should be testable without a browser | All calculations live in a DOM-free module that works as a browser global and a CommonJS module, covered by `node --test`. | [`js/budget.js`](js/budget.js), [`tests/`](tests/) |
| User text is rendered back to the page | The DOM is built with `textContent`, never `innerHTML`, so descriptions cannot inject HTML. | [`js/app.js`](js/app.js) |
| Saved data can be corrupted or storage blocked | Stored records are validated on load; storage errors are caught and the app keeps working in memory. | [`js/app.js`](js/app.js) |
| Recurring entries must never post twice | Each rule remembers the last month it posted; on load every missed month up to today is posted once, with the day clamped to the month's length. | [`js/budget.js`](js/budget.js) |
| A bad backup must not wipe good data | Restores go through the same validation as stored data and ask for confirmation; the previous state can be undone. | [`js/budget.js`](js/budget.js), [`js/app.js`](js/app.js) |
| Small projects don't need a framework | Plain DOM APIs, one stylesheet and no build step keep the app instant to load and easy to read. | [`index.html`](index.html), [`style.css`](style.css) |

## Architecture

```mermaid
flowchart LR
    F[Transaction form] -->|createTransaction| S[(state + localStorage)]
    BF[Budget form] -->|limits| S
    S --> R[render]
    M[Month filter] --> R
    R --> T[Balance, income, expense, insight]
    R --> C[Spending chart]
    R --> BL[Budget progress]
    R --> H[History list]
    H -->|delete| S
    H -->|Export CSV| X[budget-YYYY-MM.csv]
```

<details>
<summary><strong>Scope and known limitations</strong></summary>

- Data is stored in the current browser only; clearing site data or switching devices starts fresh (export to CSV to keep a copy).
- Amounts are in Indian rupees; there is no multi-currency support.
- Budgets are monthly limits per expense category; there are no recurring transactions yet.

</details>

## Run locally

```bash
git clone https://github.com/Lingu17/Buget-tracker-app.git
cd Buget-tracker-app
```

Open `index.html` in any modern browser. No server or installation is needed.

To serve it locally instead:

```bash
python -m http.server 8000
```

Then open [http://localhost:8000](http://localhost:8000).

**Run the tests** (Node.js 18 or newer, no install needed):

```bash
npm test
```

## Project map

```text
Buget-tracker-app/
├── index.html          Layout: balance, form, chart, budgets, comparison, bills, goals, history
├── style.css           Light theme and responsive layout
├── js/budget.js        Pure logic: validation, totals, budgets, recurring, goals, backup, CSV
├── js/app.js           UI: rendering, events, localStorage
├── tests/              node:test suite for js/budget.js
└── package.json        npm test script
```

## Creator

**Lingraj Malipatil** · [GitHub @Lingu17](https://github.com/Lingu17) · [LinkedIn](https://www.linkedin.com/in/lingraj-malipatil-a2735a241/)

---

<p align="center"><strong>Budget Tracker</strong><br />Log it in a second. Know your balance.</p>
