# Functional Requirements — Beyond YNAB Features

This specification defines differentiating capabilities that go **beyond YNAB's native feature set** — combining the most requested community features (multi-currency accounts, Toolkit-for-YNAB ergonomics, Actual Budget power workflows, and direct Monobank/open-banking/webhook sync without paid aggregators) with self-hosted personal finance superpowers while strictly preserving zero-based envelope budgeting integrity.

Requirements continue the numbering from [06-ynab-parity-polish-requirements.md](./06-ynab-parity-polish-requirements.md) (`FR-111`–`FR-128`) and [08-ynab-final-polish-discrepancies.md](./08-ynab-final-polish-discrepancies.md) (`FR-144`–`FR-152`).

## Priority Legend

- **P1** — High-leverage differentiator solving major pain points YNAB does not address.
- **P2** — Power-user productivity, automation, and planning enhancements.
- **P3** — Advanced self-hosted ecosystem and collaboration capabilities.

---

## 1. Multi-Currency Accounts in a Single Plan

| ID | Requirement | Priority | Area | Acceptance Criteria |
| --- | --- | --- | --- | --- |
| FR-111 | **Per-Account Native Currency & Base-Currency Plan Engine** | P1 | Domain / Accounts / Budget | Each Account can optionally specify its own ISO 4217 currency (defaulting to the Plan's base currency, e.g., Plan in `UAH` with accounts in `UAH`, `USD`, `EUR`). Transactions store `amountMilliunits` in the account's native currency alongside `baseAmountMilliunits` and `exchangeRateMicros` (snapshot rate on the transaction date) in the Plan's base currency. Sidebar shows each account's native balance with a subtle base-currency equivalent tooltip; Budget (`Ready to Assign`, `Activity`, `Available`) and Reflect (`Net Worth`, `Spending`) roll up seamlessly in the Plan's base currency. |
| FR-112 | **Automatic FX Rates & Manual Rate Overrides** | P1 | Domain / Services | Sync daily exchange rates automatically from a free public provider (e.g., NBU / ECB / Frankfurter API) with local DB caching (`fx_rates` table keyed by `date`, `fromCurrency`, `toCurrency`). Users can override the exchange rate on any individual transaction or set custom manual FX rates when offline or using card-conversion rates. |
| FR-113 | **True Cross-Currency Transfers & FX Revaluation** | P1 | Register / Budget | Creating a Transfer between two accounts with different currencies (e.g., `Monobank UAH` → `Monobank USD`) lets the user enter both the exact outgoing amount (`41,500.00 ₴`) and exact incoming amount (`$1,000.00`), storing the exact effective conversion rate with zero phantom rounding errors. Provide an optional **"Revalue Foreign Cash Balances"** tool in Reflect / Accounts that computes unrealized FX gain/loss on foreign accounts and posts a clean FX Revaluation adjustment to `Ready to Assign` (for budget accounts) or `Net Worth` (for tracking accounts). |

**Schema & Architecture Notes:** Add `currencyCode` (nullable, inherits plan currency) to `accounts`; add `baseAmountMilliunits` and `fxRateMicros` to `transactions`; add `fx_rates` table + background/on-demand FX fetcher service.

---

## 2. Direct Sync Without Paid Aggregators & Migration

| ID | Requirement | Priority | Area | Acceptance Criteria |
| --- | --- | --- | --- | --- |
| FR-114 | **Monobank Personal API Direct Sync** | P1 | Integrations | Allow users to connect a Monobank Personal API token (`api.monobank.ua`, encrypted at rest using AES-256-GCM) per user/plan, map Monobank cards & jars to Envelo accounts (respecting native UAH/USD/EUR currency), register a Monobank webhook for real-time push notifications, and run manual/scheduled statement backfill. Deduplicate strictly by Monobank transaction `id`, auto-match manual entries within ±10 days, and support optional **MCC code → Envelo Category** default mapping rules. |
| FR-115 | **Generic Transaction Ingest Webhook (Apple Shortcuts / n8n / Telegram)** | P1 | API / Integrations | Provide a dedicated authenticated ingest endpoint (`POST /api/v1/plans/[planId]/ingest`) accepting minimal payloads (`accountId` or account alias, `amount`, `payee`, `memo`, `date`, `externalId`, optional `mcc` / `currency`), automatically running Payee Renaming Rules, Smart Rules, auto-categorization, duplicate suppression, and creating an unapproved transaction in real time. Include a copyable **Apple Pay / iOS Shortcut setup guide** in `/settings` under API Tokens. |
| FR-116 | **One-Click YNAB Export ZIP Importer** | P1 | Import / Migration | Allow users to upload a standard YNAB `Export Plan` ZIP archive (containing `*-Plan.csv` and `*-Register.csv`) from `/plans` or Plan Settings to create a brand-new Envelo Plan populated with all Accounts, Category Groups, Categories, historical monthly Assignments, Transfers, Splits, Flags, Cleared/Reconciled states, and Payees — displaying a dry-run preview summary before committing. |

**Schema & Architecture Notes:** Add `bank_connections` and `bank_account_links` tables (provider-agnostic interface supporting `monobank` first, pluggable for GoCardless/Nordigen/SimpleFIN later); add `mcc_category_rules` table.

---

## 3. Built-In "Toolkit for YNAB" Power-User Ergonomics

| ID | Requirement | Priority | Area | Acceptance Criteria |
| --- | --- | --- | --- | --- |
| FR-117 | **Stealing from the Future Alert Banner** | P1 | Budget Engine / Plan UI | Detect whenever cash overspending or over-assigning in the currently viewed month causes `Ready to Assign` in any *future* month to drop below `0` (while current month RTA appears `0.00`). Surface an unmistakable red warning banner in the Plan header (`"You're stealing $X from [Future Month]"` with a one-click jump to that month or `Fix` popover). |
| FR-118 | **Monthly Spending Pacing Indicator** | P2 | Budget UI | Optional Display Option (`Show Pacing Indicators`) that renders a subtle vertical "today" marker tick on monthly category progress bars plus a compact pace delta tooltip/pill (e.g., `+$42 ahead of pace` / `-$30 behind pace` based on `dayOfMonth / daysInMonth` vs `% of budgeted funds spent`), helping users spot fast-burning envelopes like Groceries or Dining Out mid-month. |
| FR-119 | **Days of Buffering Metric** | P2 | Reflect | Add **Days of Buffering** alongside Age of Money in Reflect (and optionally as a toggleable KPI chip in the Plan header): calculates `Total Budget Cash Balance ÷ Historical Average Daily Outflow` over a configurable lookback window (`3M`, `6M`, `12M`, `All`), immune to Age of Money's lump-sum paycheck distortion. |
| FR-120 | **Cash Flow Forecast (30 / 60 / 90 Days)** | P1 | Register / Reflect | Add a **Cash Flow Forecast** view (accessible from Checking/Cash accounts or Reflect) that projects daily running balances for 30, 60, or 90 days into the future using current working balances + all Scheduled Transactions (recurring income & bills). Visually flags any projected date where an account balance dips below `0` (or a user-defined minimum buffer threshold) with a line chart and chronological upcoming ledger. |
| FR-121 | **Global Command Palette (`⌘K` / `Ctrl+K`)** | P1 | Global Shell | Pressing `⌘K` / `Ctrl+K` from any screen opens a fast fuzzy-search Command Palette allowing users to: jump to any Account, Category, Budget Month, or Reflect Report; switch Plans; or trigger actions (`Add Transaction`, `Move Money`, `Reconcile Account`, `Create Target`, `Toggle Privacy Mode`, `Toggle Dark Mode`, `Export Plan`). |

---

## 4. Smarter Automation & Budgeting Templates

| ID | Requirement | Priority | Area | Acceptance Criteria |
| --- | --- | --- | --- | --- |
| FR-122 | **Smart Transaction Rules Engine** | P2 | Automation / Register | Extend Payee Renaming Rules into a prioritized, ordered **Rules Engine** (`When [ALL/ANY] conditions match`: Account, Payee contains/regex, Memo contains, Amount `>` / `<` / `=`, MCC code, Inflow/Outflow → `Then perform actions`: Rename Payee, Set Category, Set Flag, Append/Set Memo, Mark Cleared, or **Auto-Split by Percentage/Fixed Amounts**, e.g., 50%/50% household split). Runs automatically on File Import, Webhook/Monobank ingest, and can be executed retroactively on existing uncategorized/selected transactions with a preview. |
| FR-123 | **Paycheck Allocation Templates** | P2 | Budget / Auto-Assign | Let users save named allocation templates (e.g., `"1st of Month Paycheck"`, `"15th Paycheck"`, `"Lean Month"`) specifying fixed amounts or `%` of `Ready to Assign` across chosen categories. Templates appear inside the Plan header `Assign` popover and Inspector with live preview amounts and 1-click atomic application (fully Undoable). |
| FR-124 | **Bills & Subscriptions Calendar View** | P2 | Planning / Reflect | Add a monthly Calendar view (tab under Reflect or All Accounts) plotting all Scheduled Transactions (bills, subscriptions, income) and Category Target due dates on calendar days, displaying daily/weekly obligation totals and total remaining bills due before the next scheduled paycheck. |

---

## 5. Deeper Analytics, Backups & Household Collaboration

| ID | Requirement | Priority | Area | Acceptance Criteria |
| --- | --- | --- | --- | --- |
| FR-125 | **Savings Rate, Emergency Runway & Spending Anomalies** | P2 | Reflect | Add a **Financial Health** KPI strip / tab in Reflect showing: (1) monthly & trailing-12-month **Savings Rate %** (`(Income − Spending) / Income`), (2) **Essential Runway** (months of essential spending covered by liquid cash + designated emergency categories), and (3) **Month-over-Month Category Anomalies** (highlighting categories spending `>25%` above their 6-month average). |
| FR-126 | **Lossless Full Plan JSON Backup & Restore** | P1 | Data Portability | Complement CSV Export with a one-click **Export Full Backup (JSON / `.envelo.json.gz`)** and **Restore from Backup** workflow that preserves 100% of plan state (accounts, loan terms, categories, targets, snoozes, notes, transactions, splits, scheduled items, payees, rules, flags, focused views, and assignment history) with schema version validation and dry-run restore into a new Plan. |
| FR-127 | **Shared Plan Activity Feed (Household Audit Log)** | P3 | Collaboration | For shared plans (`plan_members > 1`), expose a chronological **Activity Feed** showing who created/edited transactions, reconciled accounts, or moved budget money, with member filter and timestamps. |
| FR-128 | **Offline-First Mobile Transaction Queue (PWA)** | P3 | Mobile / PWA | Enhance `public/sw.js` with IndexedDB-backed offline caching of plan categories/accounts/payees and an **offline transaction outbox** so users can log expenses on mobile without signal and automatically sync with conflict handling once reconnected. |

---

## 6. Actual Budget–Inspired Power Features

| ID | Requirement | Priority | Area | Acceptance Criteria |
| --- | --- | --- | --- | --- |
| FR-144 | **Multi-Month Side-by-Side Budget View** | P1 | Plan UI | Allow desktop users to display **1, 2, or 3+ consecutive budget months side-by-side** in the Plan grid (e.g., `Oct · Nov · Dec`, responsive to viewport width with a compact header switcher). Keep category rows vertically aligned and sticky on the left while allowing inline `Assigned` editing, Activity inspection, and Available comparison across all visible months simultaneously. |
| FR-145 | **Native "Hold for Next Month" Income Buffer** | P1 | Budget Engine / Plan UI | Add a first-class **"Hold for Next Month"** action directly in the `Ready to Assign` header popover so users living a month ahead can lock all or a custom portion of current-month `Ready to Assign` into next month's `Ready to Assign` without creating a workaround holding category or accidentally triggering future-month math drift. Display a subtle `"Held for [Next Month]: $X"` pill with 1-click edit or release, plus an optional preference to hold new inflows automatically. |
| FR-146 | **Per-Category Negative Balance Rollover (Reimbursement Carryover)** | P2 | Budget Engine / Plan UI | Provide an explicit, opt-in **"Rollover overspending"** toggle on any overspent category for a given month (commonly used for work expenses or split-with-friends reimbursements awaiting payout). When enabled, that category's negative `Available` balance carries forward into the same category next month instead of resetting to `$0.00` and deducting from next month's `Ready to Assign`. Render a distinct rollover arrow badge on affected pills and surface rolled-over negative amounts clearly in the Inspector so envelope discipline remains transparent. |
| FR-147 | **Priority-Tiered Auto-Assign & End-of-Month Category Cleanup Sweeps** | P2 | Budget / Auto-Assign | Extend Targets and Paycheck Templates (`FR-123`) with two Actual Budget–style automation controls: (1) **Funding Priority Tiers** (`P1`–`P3`, e.g., Essentials → True Expenses → Wants) so partial-RTA auto-assign funds higher-priority categories first; and (2) opt-in **End-of-Month Cleanup** rules marking categories as **Sweep Sources** (optionally keeping a configured reserve cap) and a **Sweep Sink** (e.g., Emergency Fund, Vacation, or `Ready to Assign`) to sweep leftover balances at month close with a dry-run preview and full Undo support. |
| FR-148 | **Transaction `#tags` & Tag Manager** | P1 | Register / Reflect | Support lightweight `#hashtag` parsing inside transaction Memos/Notes (e.g., `#vacation-italy`, `#tax-deductible`, `#reimbursable`; double-hash `##` escapes literal `#`) with inline `#` autocomplete while typing, clickable colored tag pills in the register, and a dedicated **Tag Manager** (rename, recolor, add description, merge, or delete tags across all transactions). Enable filtering by one or more tags in Register Search and across Reflect reports for cross-category tracking without creating throwaway categories. |
| FR-149 | **Custom Reports Dashboard, Report Builder, Sankey & Crossover Point** | P1 | Reflect | Upgrade Reflect with customizable multi-widget **Dashboards** (resizable/draggable grid, multiple saved dashboard tabs) and a **Custom Report Builder** supporting Bar, Line, Area, Donut, Data Table, Summary KPI, and **Formula Cards** (e.g., `BALANCE_OF(...) / AVG_SPENT(...)`) with saved account/category/payee/tag filters and live vs static date ranges. Include two flagship visualizations inspired by Actual Budget: a **Sankey Cash Flow Diagram** (Income → Category Groups → Categories / Savings / Debt in *Spent* and *Budgeted* modes) and a **Crossover Point (FIRE)** report projecting when passive investment returns cross trailing monthly expenses. |
| FR-150 | **Smart Schedules: Approximate Amounts, Business-Day Rules & Transaction Linking** | P2 | Register / Scheduled | Enhance Scheduled Transactions with: (1) **Approximate / Range Amounts** (`~$120` or `$90–$150` for variable utilities/bills) so imported or manual transactions within tolerance auto-match; (2) **Advanced Recurrence & Weekend Rules** (last business day of month, Nth weekday, and `"if date falls on weekend → move before/after to nearest weekday"`); (3) per-schedule **Auto-Post** toggle; and (4) manual or rule-based **Link Existing Transaction to Schedule** to keep schedule status accurate without creating duplicates. |
| FR-151 | **Staged Rules Pipeline (`Pre` / `Default` / `Post`) & Templated Rule Actions** | P2 | Automation / Register | Extend the Smart Transaction Rules Engine (`FR-122`) with three deterministic execution stages — **Pre** (normalize raw bank payee strings & strip noise), **Default** (categorize & auto-split), and **Post** (append `#tags`, link matching schedules, format memos) — plus dynamic **Templated Actions** (e.g., `{{payee}} — {{date}}` or arithmetic adjustments) and a **Test Rule** dry-run preview against existing register transactions before saving. |
| FR-152 | **Open Banking Sync Bridges (GoCardless / SimpleFIN) & Actual Budget Importer** | P2 | Integrations / Migration | Build additional connectors on the provider-agnostic `bank_connections` layer (`FR-114`) for **GoCardless / Nordigen** (EU/UK PSD2 banks) and **SimpleFIN Bridge** (US/CA banks) with an explicit on-demand **"Sync Bank"** trigger per account or plan. Complement the YNAB ZIP Importer (`FR-116`) with a **One-Click Actual Budget Importer** accepting Actual Budget export archives (`.zip` / `db.sqlite`) to migrate accounts, categories, historical monthly budgets, transactions, splits, schedules, payees, and rules with a dry-run preview. |

**Schema & Architecture Notes:** Add `heldForNextMonthMilliunits` to a monthly plan-state table (`budget_months`); add `rolloverNegative` boolean to `category_month_budgets`; add `priorityTier` and cleanup sweep fields (`cleanupMode`, `cleanupTargetCategoryId`, `cleanupKeepMilliunits`) to `categories`; add `tags` metadata table + extracted tag index for fast register/report queries; add `report_dashboards` and `report_widgets` tables for saved custom reports; extend `scheduled_transactions` with `amountToleranceMilliunits`, `weekendAdjustment`, and `autoPost`.

---

## Recommended Adoption Tiers

- **Tier 1 — Maximum Personal Impact (Recommended Next):**
  - `FR-111`–`FR-113` (**Multi-Currency Accounts** — replaces maintaining 4 separate currency budgets)
  - `FR-114`–`FR-115` (**Monobank Direct Sync + Apple Shortcuts / Webhook Ingest**)
  - `FR-116` (**One-Click YNAB Export ZIP Importer**)
  - `FR-117`, `FR-120`, `FR-121` (**Stealing from the Future**, **Cash Flow Forecast**, **`⌘K` Command Palette**)
  - `FR-126` (**Lossless JSON Backup & Restore**)
  - `FR-144`, `FR-145`, `FR-148`, `FR-149` (**Multi-Month Side-by-Side View**, **Hold for Next Month**, **`#tags` & Tag Manager**, **Custom Reports Dashboard / Sankey / Crossover Point**)
- **Tier 2 — Power-User Polish:**
  - `FR-118` (**Pacing Indicator**), `FR-119` (**Days of Buffering**), `FR-122` & `FR-151` (**Smart Staged Rules Engine**), `FR-123` & `FR-147` (**Paycheck Templates, Priority Tiers & End-of-Month Sweeps**), `FR-124` (**Bills Calendar**), `FR-125` (**Savings Rate & Runway**), `FR-146` (**Per-Category Negative Rollover**), `FR-150` (**Smart Schedules**), `FR-152` (**GoCardless/SimpleFIN & Actual Importer**).
- **Tier 3 — Ecosystem / Collaboration:**
  - `FR-127` (**Shared Plan Activity Feed**), `FR-128` (**Offline PWA Transaction Queue**).
