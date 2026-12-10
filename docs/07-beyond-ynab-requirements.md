# Functional Requirements — Beyond YNAB Features

This specification defines differentiating capabilities that go **beyond YNAB's native feature set** — combining the most requested community features (multi-currency accounts, Toolkit-for-YNAB ergonomics, direct Monobank/webhook sync without paid aggregators) with self-hosted personal finance superpowers while strictly preserving zero-based envelope budgeting integrity.

Requirements continue the numbering from [06-ynab-parity-polish-requirements.md](./06-ynab-parity-polish-requirements.md) (`FR-111`–`FR-128`).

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

## Recommended Adoption Tiers

- **Tier 1 — Maximum Personal Impact (Recommended Next):**
  - `FR-111`–`FR-113` (**Multi-Currency Accounts** — replaces maintaining 4 separate currency budgets)
  - `FR-114`–`FR-115` (**Monobank Direct Sync + Apple Shortcuts / Webhook Ingest**)
  - `FR-116` (**One-Click YNAB Export ZIP Importer**)
  - `FR-117`, `FR-120`, `FR-121` (**Stealing from the Future**, **Cash Flow Forecast**, **`⌘K` Command Palette**)
  - `FR-126` (**Lossless JSON Backup & Restore**)
- **Tier 2 — Power-User Polish:**
  - `FR-118` (**Pacing Indicator**), `FR-119` (**Days of Buffering**), `FR-122` (**Smart Rules Engine**), `FR-123` (**Paycheck Templates**), `FR-124` (**Bills Calendar**), `FR-125` (**Savings Rate & Runway**).
- **Tier 3 — Ecosystem / Collaboration:**
  - `FR-127` (**Shared Plan Activity Feed**), `FR-128` (**Offline PWA Transaction Queue**).
