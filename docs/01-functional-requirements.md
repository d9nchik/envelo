# Functional Requirements Specification (FRS)

This document defines all functional requirements for **Envelo**, a zero-based budgeting web application modeled on a live audit of the YNAB web platform.

## Priority Legend

- **MVP** — Essential for a usable zero-based budgeting application.
- **P1** — High-value YNAB workflows expected in a complete v1 release.
- **P2** — Advanced collaboration, bank sync, and polish features.

---

## 1. Authentication, Workspace & Plan Management

| ID | Requirement | Priority | Acceptance Criteria |
| --- | --- | --- | --- |
| FR-001 | **User Registration & Authentication** | MVP | Users can sign up, log in, log out, reset passwords, and manage sessions securely. |
| FR-002 | **Multi-Plan Support** | MVP | A single user can create, own, and switch between multiple independent Plans (e.g., separate currencies or household/business budgets). |
| FR-003 | **Plan Switcher Menu** | MVP | Clicking the active plan name in the sidebar opens a switcher showing Recent Plans, `New Plan`, and `View All Plans`. |
| FR-004 | **Plan Settings — Localization & Formatting** | MVP | Each Plan stores its own: Plan Name, Currency (full ISO 4217 list), Currency Placement (`Before amount`, `After amount`, `Don't show`), Number Format (`123,456.78`, `123.456,78`, `123 456.78`, `123'456.78`, `123 456-78`, `123 456,78`, `123,456/78`, `1,23,456.78`), and Date Format (`YYYY/MM/DD`, `YYYY-MM-DD`, `DD-MM-YYYY`, `DD/MM/YYYY`, `DD.MM.YYYY`, `MM/DD/YYYY`, `YYYY.MM.DD`). Changes re-format all displayed values immediately. |
| FR-005 | **Make a Fresh Start** | P1 | Archives a read-only/recoverable copy of the current plan (retaining transaction history and category balances) and creates a new plan pre-populated with all accounts (reset to `0.00` for unlinked accounts or today's balance for linked accounts), scheduled transactions, category groups, categories, and targets. Includes option to stop importing transactions into the archived plan. |
| FR-006 | **Export Plan Data** | P1 | Exports the current Plan's budget assignments and account transaction register as downloadable CSV files (bundled in a ZIP archive). |
| FR-007 | **Delete / Archive Plan** | MVP | Users can delete plans from `View All Plans` with explicit confirmation. |
| FR-008 | **Shared Plans (Household / Together Mode)** | P2 | Plan owners can invite members (`Add Member`) to collaborate on shared plans with role-based access control. |

---

## 2. Global Navigation, Display & Ergonomics

| ID | Requirement | Priority | Acceptance Criteria |
| --- | --- | --- | --- |
| FR-009 | **Collapsible Left Navigation Sidebar** | MVP | Displays Plan Switcher, Settings menu, Primary views (`Plan`, `Reflect`, `All Accounts`), collapsible account sections (`STARRED`, `CASH`, `CREDIT`, `LOANS`, `TRACKING`, `CLOSED`) with section balance totals, `Add Account`, and `Bank Connections`. Collapsible via button or `Shift+.`. |
| FR-010 | **Starred / Pinned Accounts** | P1 | Users can star/unstar accounts so frequently used accounts appear in a collapsible `STARRED` section at the top of the sidebar with a combined subtotal. |
| FR-011 | **Display Options — Theme** | P1 | Supports `Default` (Light), `Dark`, and `Match System` themes, persisted per user/device. |
| FR-012 | **Display Options — Progress Bars** | MVP | Toggleable globally via Display Options and inline on the Plan toolbar (`Progress Bars On` / `Progress Bars Off`). |
| FR-013 | **Display Options — Accessible Balance Style** | P1 | Supports `Default` (color-coded pills) and `Differentiate Without Color` (adds icons/shapes/patterns to positive, warning, and negative pills for colorblind accessibility). |
| FR-014 | **Hide Amounts (Privacy Mode)** | P1 | Toggle in Settings (`Hide Amounts`) masks/blurs all monetary figures across the entire UI for screen-sharing or public use. |
| FR-015 | **Global Undo / Redo** | P1 | Supports multi-step Undo (`⌘Z` / `Ctrl+Z`) and Redo (`⌘⇧Z` / `Ctrl+Shift+Z`) for budget assignments, category moves, and transaction edits, with toolbar buttons reflecting enabled/disabled state. |
| FR-016 | **Inline Math Calculator in Numeric Fields** | MVP | All monetary inputs (Assigned, Outflow, Inflow, Target Amount, Move Money) evaluate basic arithmetic expressions (`+`, `-`, `*` or `x`, `/`) on blur or `Enter` (e.g., `120+45.50` -> `165.50`). |
| FR-017 | **Keyboard Shortcuts & Help Modal** | P1 | Pressing `?` or selecting `Keyboard Shortcuts` from Settings displays a categorized modal of all Universal, Plan, Account, and Date Picker shortcuts; all listed shortcuts work reliably. |

---

## 3. Plan (Zero-Based Budget) Screen

### 3.1 Month Navigation & Ready to Assign

| ID | Requirement | Priority | Acceptance Criteria |
| --- | --- | --- | --- |
| FR-018 | **Month Navigation & Month Picker** | MVP | Users can switch to Previous Month, Next Month, or jump to any month/year via a month-picker popover. Future months are accessible up to at least 1 month beyond the latest assigned/scheduled month. |
| FR-019 | **Monthly Budget Note** | P1 | Each budget month supports an optional free-text note (`Enter a note...`) displayed in the header and persisted per month. |
| FR-020 | **Ready to Assign Banner** | MVP | Prominently displays the unallocated budget pool (`Ready to Assign`) with visual states: green/positive (money needs a job), neutral/zero (`All Money Assigned`), and red/negative (`You assigned more than you have`). |
| FR-021 | **Ready to Assign Breakdown Popover** | MVP | Clicking the info/breakdown icon displays the exact calculation: `Left Over from Previous Month` + `Inflows in Current Month` − `Cash Overspending in Previous Month` − `Assigned in Current Month` − `Assigned in Future` = `Total Ready to Assign`. |
| FR-022 | **Quick Assign Popover** | P1 | Clicking `Assign` in the header opens a popover with two modes: `Auto` (Auto-Assign strategies) and `Manually` (move Ready to Assign directly to a chosen category). |

### 3.2 Category Groups & Categories

| ID | Requirement | Priority | Acceptance Criteria |
| --- | --- | --- | --- |
| FR-023 | **Category Group CRUD** | MVP | Users can create (`+ Category Group`), rename, reorder (drag-and-drop), collapse/expand individually or globally (`Collapse all` / `Expand all`, `⌘↑/↓`), and delete category groups. |
| FR-024 | **Category CRUD** | MVP | Users can add categories inside any group (`Add Category`), rename (with emoji support), reorder within or across groups via drag-and-drop, add notes, hide, and delete categories (prompting to reassign existing transactions if non-empty). |
| FR-025 | **Hidden Categories Drawer** | P1 | Users can hide unused categories without losing historical reporting data. Hidden categories appear in a collapsible `Hidden Categories` row at the bottom of the budget table and can be unhidden at any time. |
| FR-026 | **Budget Table Columns & Rollups** | MVP | Displays `CATEGORY`, `ASSIGNED`, `ACTIVITY`, `AVAILABLE`. Category Group header rows display real-time rolled-up sums of their child categories' Assigned, Activity, and Available values. |
| FR-027 | **Direct Assignment Editing** | MVP | Clicking any category's `ASSIGNED` cell allows direct entry (including negative values to unassign money back to Ready to Assign) and inline math expressions. |
| FR-028 | **Category Activity Drill-Down** | MVP | Clicking any non-zero `ACTIVITY` amount (category or group) opens a modal listing all transactions contributing to that month's activity (`ACCOUNT`, `DATE`, `PAYEE`, `MEMO`, `AMOUNT`). |
| FR-029 | **Move Money Popover** | MVP | Clicking a category's positive `AVAILABLE` pill opens a `Move Money` popover (`Move [amount]` `To [Category / Ready to Assign]`) that adjusts both categories' Assigned amounts atomically and logs a move entry. |
| FR-030 | **Cover Overspending Flow** | MVP | Clicking a negative (red cash or yellow credit) `AVAILABLE` pill prompts the user to cover the overspending by choosing a funded category or `Ready to Assign` to transfer the exact deficit from. |
| FR-031 | **Multi-Category Selection** | P1 | Users can select individual categories, whole groups, all categories (`Check all` / `⌘A`), or ranges (`Shift+↑/↓`) to view aggregated totals and execute bulk Auto-Assign actions in the Inspector. |

### 3.3 Focused Views & Audit History

| ID | Requirement | Priority | Acceptance Criteria |
| --- | --- | --- | --- |
| FR-032 | **Built-in Focused Views** | P1 | One-click filter pills above the budget table: `All`, `Snoozed`, `Underfunded`, `Overfunded`, `Money Available`. Only matching categories (and their parent groups) remain visible. |
| FR-033 | **Custom Focused Views** | P1 | Via `Views Menu` (`New View`, `Manage Views`), users can create named custom views (with emoji support) containing any chosen subset of categories/groups, reorder views, edit, or delete them. |
| FR-034 | **Recent Moves History** | P1 | Toolbar button (`Recent Moves`) opens a rolling 34-day audit log of all budget assignments, removals, category-to-category moves, and Auto-Assign batches (with expandable `Details`), filterable by `All`, `Moved`, and `Assigned`. |

### 3.4 Inspector Panel, Cost to Be Me & Auto-Assign

| ID | Requirement | Priority | Acceptance Criteria |
| --- | --- | --- | --- |
| FR-035 | **Month Summary Inspector** | MVP | When no category is selected, the right Inspector shows: `Left Over from Last Month`, `Assigned in [Month]`, `Activity`, and `Available`. |
| FR-036 | **Cost to Be Me Widget** | P1 | Displays total `[Month]'s Targets` compared against user-editable `Expected Income`, highlighting whether planned targets fit within expected monthly income, plus a next-month target projection warning if upcoming targets change total requirements. |
| FR-037 | **Assigned in Future Months Widget** | P1 | Lists total money assigned to future months and breaks it down month-by-month (e.g., `January`, `February`, `March`); clicking a future month navigates directly to it. |
| FR-038 | **Single Category Inspector** | MVP | When one category is selected, displays: `Available Balance` breakdown (`Cash Left Over From Last Month`, `Assigned This Month`, `Cash Spending`, `Credit Spending`), `Target` card & progress ring, `Snooze target for this month`, per-category `Auto-Assign`, and `Notes`. |
| FR-039 | **Auto-Assign Engine** | P1 | Available globally (for all visible/filtered categories) or scoped to selected category(ies). Supports 7 actions with live preview amounts: `Underfunded`, `Assigned Last Month`, `Spent Last Month`, `Average Assigned`, `Average Spent`, `Reset Available Amounts` (to `0.00`), and `Reset Assigned Amounts` (to `0.00`). |
| FR-040 | **Category Notes & Hover Tooltips** | MVP | Each category supports a persistent multi-line note in the Inspector; categories with notes show a subtle indicator and expose the note on hover/accessibility description. |

---

## 4. Targets (Goal Tracking) System

| ID | Requirement | Priority | Acceptance Criteria |
| --- | --- | --- | --- |
| FR-041 | **Weekly Targets** | P1 | Configure `I need [amount]`, `Every [Sunday..Saturday]`, and rollover behavior (`Set aside another X/week` vs `Refill up to X/week`). Automatically computes monthly needed amount based on how many occurrences of that weekday fall in the given month (4 vs 5). |
| FR-042 | **Monthly Targets** | MVP | Configure `I need [amount]`, `By [1st..31st or Last Day of Month]`, and next-month behavior (`Set aside another X` vs `Refill up to X`). |
| FR-043 | **Yearly Targets** | P1 | Configure `I need [amount]`, `By [date]`, and next-year behavior (`Set aside another X` vs `Refill up to X`). Smoothly divides remaining amount across remaining months until the due date. |
| FR-044 | **Custom Targets** | P1 | Configure `Amount [X]`, behavior (`Set aside X`, `Refill up to X`, or `Have a balance of X`), `Due on [date]` or no due date (`eventually`), and optional repeat interval (`Every [N] Month(s)/Year(s)`). |
| FR-045 | **Target Progress Visualization** | MVP | Displays progress bar inside the category row (when enabled), status text (`Funded`, `On Track`, `X more needed`, `Spent X of Y`), and circular percentage ring in the Inspector (`Total to Assign`, `Assigned So Far`, `To Go`). |
| FR-046 | **Snooze Target for Current Month** | P1 | Allows snoozing a category's target for the active month (`Shift+Z` or Inspector toggle) so it no longer counts as Underfunded this month without deleting or modifying the target for future months. |
| FR-047 | **Scheduled Transaction Underfunded Awareness** | P1 | Even without an explicit Target (or when scheduled outflows exceed the target), upcoming scheduled transactions in the current month are factored into a category's Underfunded calculation. |

---

## 5. Accounts & Transactions Register

### 5.1 Account Types & Lifecycle

| ID | Requirement | Priority | Acceptance Criteria |
| --- | --- | --- | --- |
| FR-048 | **Account Type Taxonomy** | MVP | Supports 4 account groups and 13 specific account types: **Cash** (`Checking`, `Savings`, `Cash`), **Credit** (`Credit Card`, `Line of Credit`), **Mortgages & Loans** (`Mortgage`, `Auto Loan`, `Student Loan`, `Personal Loan`, `Medical Debt`, `Other Debt`), and **Tracking** (`Asset`, `Liability`). |
| FR-049 | **Add Unlinked Account Wizard** | MVP | Collects Account Nickname, Account Type, and Current Account Balance (plus Interest Rate & Minimum Payment for Loan accounts). Creates an initial `Starting Balance` transaction automatically. |
| FR-050 | **Edit Account Settings** | MVP | Allows editing Account Nickname, Account Notes, and Working Balance (automatically generating a `Manual Balance Adjustment` transaction if changed), plus Starring/Unstarring. |
| FR-051 | **Close & Reopen Account** | P1 | Users can close an account (moving it to the `CLOSED` sidebar group; prompts to create a zeroing adjustment if balance != 0) and reopen closed accounts later. |
| FR-052 | **Account Balances Header** | MVP | Displays `Cleared Balance + Uncleared Balance = Working Balance` along with account type badge and relative last-reconciled date (e.g., `Reconciled 5 days ago`). |

### 5.2 Credit Card & Loan Mechanics

| ID | Requirement | Priority | Acceptance Criteria |
| --- | --- | --- | --- |
| FR-053 | **Automatic Credit Card Payment Categories** | MVP | Creating a Credit Card or Line of Credit account automatically creates a linked payment category under the `Credit Card Payments` group. |
| FR-054 | **Budgeted Credit Spending Flow** | MVP | Spending in a funded category on a Credit Card automatically decreases the spending category's `Available` and increases the Credit Card Payment category's `Available` by the same amount. |
| FR-055 | **Credit Card Payment Transfers** | MVP | Recording a transfer from a Cash account to a Credit Card reduces the Credit Card Payment category's `Available` and reduces the card's debt balance without requiring a spending category. |
| FR-056 | **Credit vs Cash Overspending Distinction** | MVP | Cash overspending shows a red Available pill and is deducted from next month's `Ready to Assign` if uncovered. Credit overspending shows a yellow Available pill and rolls over as unfunded credit card debt (not deducted from Ready to Assign). |
| FR-057 | **Loan Account Interest & Payoff View** | P2 | Loan accounts store principal balance, APR interest rate, and minimum monthly payment, pair with a budget payment category, and provide a payoff timeline / extra-payment simulator. |

### 5.3 Transactions CRUD, Splits, Transfers & Scheduled

| ID | Requirement | Priority | Acceptance Criteria |
| --- | --- | --- | --- |
| FR-058 | **All Accounts Unified Register** | MVP | Displays transactions across all open accounts in a single sortable table with an `ACCOUNT` column, aggregate Cleared/Uncleared/Working balances, search, and filters. |
| FR-059 | **Single Account Register** | MVP | Displays transactions for one account with optional `BALANCE` (Running Balance) column and account-specific Reconcile / Edit controls. |
| FR-060 | **Inline Add & Edit Transaction** | MVP | Inline row editor supporting: Flag, Image Attachment, Account (in All Accounts), Date (with calendar & shortcuts), Payee, Category, Memo, Outflow, Inflow, and Cleared toggle, with `Cancel`, `Save`, and `Save and add another` actions. |
| FR-061 | **Split Transactions** | MVP | Selecting `Split (Multiple Categories)` expands child sub-rows where users assign different categories/memos/amounts; validates that sub-row sum equals the parent transaction total and shows remaining unassigned amount live. |
| FR-062 | **Account Transfers** | MVP | Selecting a `Transfer : [Account Name]` payee automatically creates and keeps synchronized a paired opposing transaction in the destination account. Transfers between two on-budget accounts require no category; transfers between an on-budget and a tracking account require a category on the budget side. |
| FR-063 | **Scheduled & Repeating Transactions** | P1 | Any transaction dated in the future or configured with a Repeat schedule (`Never`, `Daily`, `Weekly`, `Every other week`, `Twice a month`, `Every 4 weeks`, `Monthly`, `Every other month`, `Every 3 months`, `Every 4 months`, `Twice a year`, `Yearly`, `Every other year`) appears in a collapsible `Scheduled Transactions` section. Automatically posts on due date (or manually via `Enter Now` / `E`), and spawns the next occurrence. |
| FR-064 | **Transaction Flags & Custom Flag Names** | P1 | Supports 6 color flags (`Red`, `Orange`, `Yellow`, `Green`, `Blue`, `Purple`) plus `None`. Users can assign custom labels to each flag color via `Edit Flags` and set flags via keyboard (`Shift+F` then `0-6`). |
| FR-065 | **Transaction Image Attachments** | P2 | Users can attach receipt/document images to transactions (`Add Image`) and toggle thumbnail/icon visibility via `Show Images` in View Options. |
| FR-066 | **Transaction Clearing & Approval States** | MVP | Tracks cleared state (`Uncleared`, `Cleared`, `Reconciled` locked) and approval state (`Needs Approval` for auto-entered/imported transactions vs `Approved`). Editing a reconciled transaction triggers an explicit confirmation warning. |
| FR-067 | **Bulk Transaction Actions** | P1 | Selecting one or more transactions enables bulk operations: `Approve` (`A`), `Approve All` (`Shift+L`), `Reject` (`Shift+R`), `Categorize` (`K`), `Move to Account`, `Toggle Cleared` (`C`), `Flag`, `Duplicate` (`Shift+D`), `Match` (`M`), `Unmatch` (`Shift+U`), `Enter Now` (`E`), `Make Repeating` (`Shift+T`), and `Delete`. |

### 5.4 Search, Filtering, Import & Reconciliation

| ID | Requirement | Priority | Acceptance Criteria |
| --- | --- | --- | --- |
| FR-068 | **Register View Options** | MVP | Filter popover with date range presets (`This Month`, `Last Month`, `Latest 3 Months`, `This Year`, `Last Year`, `All Dates`), custom `From`/`To` Month-Year selectors, and display toggles (`Show Reconciled Transactions`, `Show Running Balance`, `Show Flags`, `Show Images`). |
| FR-069 | **Register Search & Field Filters** | MVP | Real-time search bar (`⌘⇧F`) supporting full-text search across Payee, Category, Memo, Account, and structured filters (e.g., by Flag, Outflow/Inflow amount, Uncleared/Unapproved status, Date). |
| FR-070 | **Column Sorting** | MVP | Clicking table headers (`ACCOUNT`, `DATE`, `PAYEE`, `CATEGORY`, `MEMO`, `OUTFLOW`, `INFLOW`, `CLEARED`) toggles ascending/descending sort. |
| FR-071 | **File Import (OFX, QFX, CSV, QIF)** | P1 | Users can upload bank statement files (`OFX`, `QFX`, `CSV`, `QIF`) via `File Import`. Includes preview, CSV column mapping if needed, automatic duplicate skipping (for previously imported fitids), and automatic matching to manually entered transactions of matching amount within a date window. |
| FR-072 | **Account Reconciliation Workflow** | MVP | Clicking `Reconcile` (`Shift+E`) asks `Is your current balance [Cleared Balance]?`: choosing `Yes` locks all cleared transactions as `Reconciled` and updates the last-reconciled timestamp; choosing `No` prompts for actual bank balance, displays live discrepancy while user clears/edits rows, and optionally creates a `Reconciliation Balance Adjustment` transaction to resolve any remaining difference. |
| FR-073 | **Bank Connections (Direct Import)** | P2 | Pluggable bank-aggregator interface (`Bank Connections` / `Link Account`) for importing cleared/pending transactions automatically, supporting `Match` / `Unmatch` and `Approve` / `Reject` workflows. |

---

## 6. Payee Management

| ID | Requirement | Priority | Acceptance Criteria |
| --- | --- | --- | --- |
| FR-074 | **Manage Payees Modal** | P1 | Displays a searchable list split into `Payees` and `Transfer Payees`, with dedicated `Undo`/`Redo` controls. |
| FR-075 | **Payee Rename, Merge & Delete** | P1 | Users can rename any payee (updating all linked transactions), combine/merge multiple payees into one, or delete unused payees. |
| FR-076 | **Auto-Categorize by Payee** | P1 | Each payee can be configured to automatically fill a default Category (or remember last-used category) when selected in new or imported transactions. |
| FR-077 | **Payee Visibility Toggle** | P1 | Users can toggle `Include in Payee List` per payee to keep one-off payees out of transaction autocomplete dropdowns. |
| FR-078 | **Payee Renaming Rules** | P1 | Users can define rules (`Equals`, `Contains`, `Starts With`, `Ends With`) that normalize raw imported bank descriptions into clean Payee names during File Import or Direct Import. |

---

## 7. Reflect (Reports & Financial Analytics)

| ID | Requirement | Priority | Acceptance Criteria |
| --- | --- | --- | --- |
| FR-079 | **Shared Report Filters & Export** | MVP | Reports support Date Range presets (`This Month`, `Last 3 Months`, `Last 6 Months`, `Last 12 Months`, `Year To Date`, `Last Year`, `All Dates`, `Custom`), Category multi-select filter, Account multi-select filter, and CSV `Export`. |
| FR-080 | **Spending Breakdown Report** | MVP | Interactive donut chart + summary table toggled by `Categories` or `Groups`, displaying KPIs (`Total Spending`, `Average Monthly Spending`, `Average Daily Spending`, `Most Frequent Category`, `Largest Outflow`), percentage share per row, drill-down into transactions, and a separate `Positive Inflow Categories` section for net-positive refund/reimbursement categories. |
| FR-081 | **Spending Trends Report** | P1 | Monthly column/trend chart showing spending over the selected timeframe, `Average Monthly Spending`, `Total Spending`, and a monthly table comparing each month to the average (absolute delta and percentage). |
| FR-082 | **Net Worth Report** | MVP | Combined Assets (bars), Debts (bars), and Net Worth (line) chart across months, showing current `Net Worth`, `Assets`, `Debts`, `Change in Net Worth` (amount & %), a monthly breakdown table with `Monthly Change`, and `Share Your Progress` / `Export`. |
| FR-083 | **Income v Expense Report** | MVP | Monthly profit-and-loss matrix showing `Income` broken down by Payee (with `Total Income`), `Expense` broken down by collapsible Category Groups and Categories (with group subtotals and `Total Expense`), `Net Income` bottom row, plus `AVERAGE` and `TOTAL` columns. |
| FR-084 | **Age of Money Report** | P1 | Displays current **Age of Money** in days (FIFO calculation of time between earning and spending cash in budget accounts) alongside a historical trend chart with `6 Months`, `1 Year`, and `2 Years` range toggles. |
