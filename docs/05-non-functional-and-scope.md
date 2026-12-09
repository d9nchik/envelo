# Non-Functional Requirements & Implementation Roadmap

---

## 1. Non-Functional Requirements (NFRs)

### 1.1 Accounting Precision & Integrity
- **NFR-001 (Exact Arithmetic):** Zero floating-point math for money; all calculations use integer milliunits (`BigInt` / `INT64`).
- **NFR-002 (Atomic Mutations):** Multi-entity operations (Move Money, Transfer creation/deletion, Split save, Reconciliation, Fresh Start) **MUST** execute inside ACID database transactions so balances and Ready to Assign never enter an inconsistent state.
- **NFR-003 (Deterministic Recalculation):** Budget month calculations (`Available`, `Ready to Assign`, `Credit Card Payment Available`, `Underfunded`) must be 100% reproducible from the underlying ledger of transactions and monthly assignments.

### 1.2 Performance & Responsiveness
- **NFR-004 (Instant Budget Interaction):** Updating an `Assigned` cell, toggling a Focused View, or moving money should update the UI optimistically in `< 50 ms` and persist in `< 200 ms`.
- **NFR-005 (Large Registers):** Account registers must smoothly handle 50,000+ historical transactions via virtualized scrolling and indexed server/client search.
- **NFR-006 (Fast Reports):** Reflect reports (Spending Breakdown, Net Worth, Income v Expense) across multi-year datasets should render in `< 500 ms`.

### 1.3 Undo/Redo & Auditability
- **NFR-007 (Command History):** Support in-session multi-step Undo/Redo stacks for budget assignments, moves, and register edits.
- **NFR-008 (Recent Moves Log):** Retain at least 34 days of assignment/move audit entries per Plan.

### 1.4 Security & Privacy
- **NFR-009 (Tenant Isolation):** Strict row-level authorization ensuring users can only access Plans they own or are explicitly invited to.
- **NFR-010 (Data Privacy):** `Hide Amounts` mode masks all monetary figures in the DOM without mutating data; sensitive financial data is never logged to client analytics or server debug logs.
- **NFR-011 (Auth & Transport):** TLS everywhere, hashed passwords (Argon2/bcrypt), CSRF protection, and optional 2FA/TOTP.

### 1.5 Accessibility & Internationalization
- **NFR-012 (WCAG 2.1 AA & Colorblind Support):** Full keyboard operability (`Tab`, arrow navigation, shortcut map), ARIA labels/descriptions on budget rows and pills, and a `Differentiate Without Color` Balance Style mode.
- **NFR-013 (Global Currency & Locale Formatting):** Full ISO 4217 currency catalog, configurable symbol placement, 8 number formats, and 7 date formats per Plan.

---

## 2. Phased Implementation Roadmap

### Phase 1 — Core Zero-Based Budgeting MVP
*Goal: Fully functional manual budgeting replacement for daily personal use.*
- Auth + Multi-Plan + Plan Settings (currency/number/date formatting)
- Collapsible Sidebar + Unlinked Accounts (`Cash`, `Credit Card`, `Tracking`)
- Plan Screen: Month switcher, Ready to Assign (+ breakdown), Category Groups & Categories CRUD, Direct Assigned editing with inline math, Move Money, Cover Overspending, Activity drill-down
- Full Zero-Based Engine: Month rollover, Cash vs Credit overspending, Credit Card Payment category automation
- Account Registers (`All Accounts` + per-account): Inline Add/Edit Transaction, Split Transactions, Transfers, Cleared/Uncleared/Reconciled states, Reconcile workflow, Search, Sorting, View Options
- Core Reflect Reports: `Spending Breakdown`, `Net Worth`, `Income v Expense`

### Phase 2 — Targets, Automation & Power-User Workflows (v1.0)
*Goal: Feature parity with day-to-day YNAB power-user workflows.*
- Unified Targets Engine (`Weekly`, `Monthly`, `Yearly`, `Custom` — `Set Aside`, `Refill Up To`, `Have a Balance Of`) + Progress Bars + Target Snoozing
- Right Inspector enhancements: `Cost to Be Me`, `Auto-Assign` (all 7 strategies), `Assigned in Future Months`, Multi-select bulk inspector
- `Focused Views` (built-in + custom views) & `Recent Moves` (34-day audit log)
- `Scheduled & Repeating Transactions` (all 13 frequencies + `Enter Now` + Underfunded integration)
- `Manage Payees` (Rename, Merge, Auto-Categorize, Renaming Rules)
- `File Import` (`OFX`, `QFX`, `CSV`, `QIF`) with duplicate skipping & manual transaction matching
- `Edit Flags` (6 custom-named flags), `Hidden Categories`, `Make a Fresh Start`, `Export Plan`
- Remaining Reflect Reports: `Spending Trends`, `Age of Money` (FIFO)
- `Display Options` (Dark/System Theme, Differentiate Without Color), `Hide Amounts`, Global Undo/Redo, Full Keyboard Shortcuts

### Phase 3 — Collaboration, Loans & Bank Sync (v2.0)
*Goal: Extended ecosystem & integrations.*
- `Mortgages & Loans` accounts with interest/payoff simulator
- `Transaction Image Attachments` (receipt uploads + `Show Images`)
- `Shared Plans` (multi-user household access / `Add Member`)
- Pluggable `Bank Connections` (Direct Import via Open Banking / GoCardless / Plaid adapters)
- Public REST API & Personal Access Tokens (for external scripts/integrations)
- Mobile-responsive PWA / offline sync support
