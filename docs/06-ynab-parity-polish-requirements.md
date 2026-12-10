# Functional Requirements — Full YNAB Parity Pass

This specification captures every remaining functional, UX, and polish gap identified by auditing live **YNAB** (`app.ynab.com`) side-by-side against **Envelo** (`envelo.stackburrow.com`) and the current codebase.

Requirements continue the numbering from [01-functional-requirements.md](./01-functional-requirements.md) (`FR-001`–`FR-084`) and cross-reference existing FRs where an earlier requirement was only partially implemented.

## Priority Legend

- **P0** — High-impact parity gap blocking core YNAB daily workflows or accessibility.
- **P1** — Expected YNAB desktop/mobile ergonomic parity that completes v1 polish.
- **P2** — Secondary parity details and visual refinements.

---

## 1. Responsive Layout, Modals & Global Ergonomics

| ID | Requirement | Priority | Related FR | Acceptance Criteria |
| --- | --- | --- | --- | --- |
| FR-085 | **Responsive Budget Inspector (All Viewports)** | P0 | FR-035, FR-038 | Remove the `hidden xl:block` dead-end on `<1280px` screens. On viewports `1024px–1279px` display a collapsible right Inspector panel; on `<1024px` (tablet/mobile) render a slide-over drawer or bottom sheet opened when tapping any category row or an `Inspector` toggle button in the Plan header, exposing Month Summary, Cost to Be Me, Targets, Auto-Assign, and Category Notes across every viewport. |
| FR-086 | **Register Undo / Redo Stack Integration** | P0 | FR-015 | Wire all Register mutations into `PlanProvider`'s global Undo/Redo stack (`⌘Z` / `⌘⇧Z`), including: transaction create, edit, delete, cleared toggle, approval/rejection, flag change, split edits, and bulk actions (categorize, move account, clear, flag, delete). Toolbar `Undo` and `Redo` buttons reflect live stack state and cleanly reverse/reapply server state. |
| FR-087 | **In-App Confirmation, Prompt & Toast System** | P1 | FR-023, FR-024, FR-066 | Replace all browser-native `window.confirm`, `window.prompt`, and `window.alert` calls across Budget, Register, Account Settings, and Plans Directory with accessible styled in-app modals and non-blocking toast notifications (with optional inline `Undo` action on destructive toasts). |
| FR-088 | **Complete Keyboard Shortcut Parity** | P1 | FR-017, FR-067 | Implement all missing shortcuts documented in YNAB and `KeyboardShortcutsModal.tsx`: `S` (toggle Split mode while adding/editing or on selected tx), `E` (Enter Now on selected scheduled tx), `Shift+L` (Approve All unapproved transactions in current register), `Shift+Click` range-selection in Register, and `↑` / `↓` + `Shift+↑` / `Shift+↓` row focus & multi-select navigation in Register. |

**Primary Touchpoints:** `src/components/budget/BudgetInspector.tsx`, `src/components/budget/BudgetScreen.tsx`, `src/components/register/RegisterScreen.tsx`, `src/components/shell/PlanProvider.tsx`, `src/components/shell/PlansDirectoryClient.tsx`, `src/components/ui/` (new `ConfirmDialog` & `ToastProvider`).

---

## 2. Plan (Budget) Screen & Auto-Assign Parity

| ID | Requirement | Priority | Related FR | Acceptance Criteria |
| --- | --- | --- | --- | --- |
| FR-089 | **Category Group Drag-and-Drop Reordering** | P1 | FR-023 | Wire `@dnd-kit` sortable handles on non-system Category Groups so users can reorder entire groups directly on the Plan screen, persisting via the existing `groupOrder` field in `PATCH /api/plans/[planId]/category-groups`. |
| FR-090 | **Category Deletion Target Picker Modal** | P1 | FR-024 | When deleting a category that has historical transactions, scheduled items, or non-zero balance, display a modal letting the user explicitly choose which destination category (or `Ready to Assign`) receives reassigned transactions and remaining balance, instead of silently reassigning to the first category. |
| FR-091 | **Auto-Assign Previews & RTA Capping** | P1 | FR-039 | Fix `Reset Available Amounts` and `Reset Assigned Amounts` preview pills in `BudgetInspector.tsx` to display the true net delta returned to Ready to Assign (instead of `$0.00`). Add live preview amounts next to every strategy inside the header `Assign → Auto` popover. When `Ready to Assign` is positive but smaller than total `Underfunded`, either cap & prioritize funding (overspent → upcoming scheduled → targets by due date) or warn before pushing RTA negative. |
| FR-092 | **Credit Card Payment Inspector & Debt Paydown Targets** | P0 | FR-038, FR-053 | Upgrade the Budget Inspector when a Credit Card Payment category is selected: display a **Payment Status** card (*Paid in full* vs *Underfunded by $X* with `Record Payment` CTA), a collapsible **Current Balance** breakdown (*Prior Balance*, *Spending & Outflows*, *Interest Charges*, *Payments & Inflows*), collapsible **Available for Payment** breakdown, CC-specific Auto-Assign actions (`Paid Last Month`, `Average Paid`), and **Credit Card Payment Targets** (*Pay Off Balance by Date* and *Pay Specific Amount Monthly*). |
| FR-093 | **Budget Toolbar Search, `Overspent` Pill & Focused Views Reordering** | P1 | FR-032, FR-033 | Add a built-in **`Overspent`** Focused View pill alongside `All`, `Underfunded`, `Overfunded`, `Money Available`, and `Snoozed` (highlighting both cash and credit overspending). Add a quick inline category search/filter box on the Plan screen. Support drag-and-drop reordering of custom Focused Views inside `FocusedViewsModal.tsx` (persisting `sortOrder`). |
| FR-094 | **YNAB-Style Progress Bars & Scheduled Row Badges** | P2 | FR-012, FR-045, FR-047 | Upgrade category progress bars to visually distinguish **funded vs spent** (striped/hatched spent segment + solid remaining segment, matching YNAB's bar grammar). Display a subtle calendar/clock badge with count (e.g., `2 upcoming`) on category rows that have scheduled transactions in the viewed month. |

**Primary Touchpoints:** `src/components/budget/BudgetScreen.tsx`, `src/components/budget/BudgetInspector.tsx`, `src/components/budget/FocusedViewsModal.tsx`, `src/domain/target-engine.ts`, `src/domain/budget-engine.ts`, `src/server/services/budget.service.ts`.

---

## 3. Accounts, Credit Cards & Loans Parity

| ID | Requirement | Priority | Related FR | Acceptance Criteria |
| --- | --- | --- | --- | --- |
| FR-095 | **Credit Card Register `Payment` Pill & `Record Payment` Action** | P0 | FR-053 | On Credit Card and Line of Credit account registers, display the linked CC Payment category's current available balance (`[amount] Payment`) right in the balance header bar (clickable to jump to the Plan category) and add a **`Record Payment`** toolbar button that opens a pre-filled Transfer transaction from a cash account to the credit card for the available payment amount. |
| FR-096 | **Full Loan ↔ Paired Plan Category & Escrow Workflow** | P0 | FR-057 | Extend Loan accounts (`mortgage`, `auto_loan`, `student_loan`, `personal_loan`, `medical_debt`, `other_debt`) with: (1) optional **Escrow / Fees** monthly component in `AddAccountModal` and `EditAccountModal`, (2) **Pair with Plan Category** step (pick existing category or create new), storing `pairedCategoryId` on the account, (3) on the Loan page: `Update Balance` + `Add Activity` (Payment / Interest / Fee) header actions, month-grouped Activity log (`Payments` vs `Other Activity`), `Paired Plan Category` card with live available balance and one-click `Create Debt Payment Target`, and (4) in the Budget Inspector for a paired category: `Paired with [Loan]` link, `Available for Payment`, `Record Payment`, and `Open Payoff Simulator` buttons. |
| FR-097 | **Account Delete, Zero-Balance Close Guard & Sidebar Reordering** | P1 | FR-050, FR-051, FR-009 | Add `DELETE /api/plans/[planId]/accounts/[accountId]` and a `Delete Account` button in `EditAccountModal` (with clear safeguard/confirmation, deleting accounts cleanly or offering Close if user prefers keeping history). When closing an account with non-zero balance, prompt to create a zeroing adjustment transaction automatically. Add drag-and-drop account reordering within sidebar groups (`sortOrder`), a hover `Edit` pencil icon on sidebar account links, and an unapproved/uncategorized count badge next to accounts with items needing attention. |

**Primary Touchpoints:** `src/db/schema/accounts.ts`, `src/app/api/plans/[planId]/accounts/[accountId]/route.ts`, `src/server/services/account.service.ts`, `src/components/shell/AddAccountModal.tsx`, `src/components/shell/EditAccountModal.tsx`, `src/components/shell/AppSidebar.tsx`, `src/components/register/LoanPayoffView.tsx`, `src/components/register/RegisterScreen.tsx`.

---

## 4. Register Search, Triage, Inline Entry & Scheduled Parity

| ID | Requirement | Priority | Related FR | Acceptance Criteria |
| --- | --- | --- | --- | --- |
| FR-098 | **Structured Search Operators & Interactive Filter-Chip Dropdown** | P0 | FR-069 | Upgrade Register search to support full structured query parsing and clickable filter chips combined with `AND` logic: `is:uncleared`, `is:cleared`, `is:reconciled`, `is:unapproved`, `is:uncategorized`, `outflow:=X`, `outflow:>=X`, `outflow:<=X`, `inflow:=X`, `inflow:>=X`, `inflow:<=X`, `payee:`, `category:`, `memo:`, `account:`, `flag:<color\|customName>`, `income:<Month YYYY>`, `on:<date>`, `before:<date>`, `after:<date>`. Typing any value shows an interactive dropdown of suggested filter chips (e.g., typing `100` offers Outflow/Inflow equals/`>=`/`<=` `100.00` plus Payee/Category/Memo matches). Make amounts searchable in plain text queries too. |
| FR-099 | **Register Triage Banner, Selected Total & Floating Bulk Action Bar** | P0 | FR-066, FR-067 | Display a dismissible top banner whenever unapproved or uncategorized transactions exist in the active register: `"N new transactions to approve or categorize."` with a **`View`** button that filters directly to those rows. When `>=1` transactions are checked, show **`Selected Total (N)`** (`[sum]`) in the account balance header and render a sticky floating bottom action bar (`Close`, `Approve (A)`, `Reject (Shift+R)`, `Categorize (K)`, `More`). |
| FR-100 | **Bulk `Memo...` & `Export Selected Transactions`** | P1 | FR-067 | Add two missing actions to the Register bulk `More` menu: (1) **`Memo...`** modal allowing bulk Replace, Append, or Prepend memo text across all selected transactions, and (2) **`Export N Transactions`** generating an immediate CSV download of only the selected rows. |
| FR-101 | **Searchable Category & Payee Comboboxes with Live Balances** | P0 | FR-060, FR-061 | Replace the plain `<select>` category input and `<datalist>` payee input in `TransactionFormRow.tsx` (and bulk Categorize menu) with keyboard-navigable searchable comboboxes. The Category combobox must display each category's **live current-month Available Balance** (color-coded), group headers, inline **`+ New Category`** creation, and quick **`Payment/Transfer`** & **`Split`** options. |
| FR-102 | **Integrated Calendar + Repeat Date Picker** | P1 | FR-060, FR-063 | Replace the native `<input type="date">` in `TransactionFormRow.tsx` with a custom keyboard-accessible calendar popover supporting arrow-key navigation (`↑↓←→`), existing quick-date keys (`+`, `-`, `T`, `M`, `Shift+M`, `Y`, `Shift+Y`), formatted display matching Plan Date Format, and an integrated **`Repeat:`** frequency dropdown inside the same popover. |
| FR-103 | **Scheduled Transactions: `Skip`, Split Support & Flexible `Make Repeating`** | P1 | FR-063, FR-067 | Add a **`Skip`** action on scheduled transactions that advances `nextDate` to the following occurrence without creating a register transaction. Support **Split subtransactions** on scheduled transactions (persisting splits in DB and cloning them when posted). Upgrade bulk `Make Repeating` (`Shift+T`) to open a frequency picker popover and apply to all selected transactions instead of hardcoding `Monthly` on the first row. |
| FR-104 | **File Import CSV Outflow/Inflow Remapping** | P2 | FR-071 | Enhance `FileImportModal.tsx`'s column mapping UI to support switching between single `Amount` column mode and dual `Outflow` / `Inflow` column mode (plus optional `Category` and `Cleared` mapping) when auto-detection does not match a bank's CSV format. |

**Primary Touchpoints:** `src/components/register/RegisterScreen.tsx`, `src/components/register/TransactionFormRow.tsx`, `src/components/register/FileImportModal.tsx`, `src/server/services/transaction.service.ts`, `src/server/services/scheduled.service.ts`, `src/db/schema/transactions.ts`.

---

## 5. Payee Management Parity

| ID | Requirement | Priority | Related FR | Acceptance Criteria |
| --- | --- | --- | --- | --- |
| FR-105 | **3-Mode Payee Auto-Categorization (History / Fixed / Off)** | P1 | FR-076 | Extend payees with `autoCategorizeMode: 'history' \| 'fixed' \| 'disabled'` (default `'history'`). In `'history'` mode, automatically suggest the category used on the payee's most recent transactions (last 3 transactions consensus / latest fallback) and display `"Current default category: [Name]"` in `ManagePayeesModal.tsx`. |
| FR-106 | **Manage Payees: `Show N Transactions`, Modal Undo/Redo & Used-Payee Delete** | P1 | FR-074, FR-075 | Add a **`Show N Transactions`** button per selected payee that opens/navigates to a filtered view of all transactions for that payee. Add modal-scoped `Undo` / `Redo` controls inside `ManagePayeesModal.tsx`. Allow deleting payees that have existing transactions (setting `payeeId = null` on those transactions after confirmation). |

**Primary Touchpoints:** `src/db/schema/transactions.ts`, `src/server/services/payee.service.ts`, `src/components/shell/ManagePayeesModal.tsx`.

---

## 6. Reflect (Reports & Analytics) Parity

| ID | Requirement | Priority | Related FR | Acceptance Criteria |
| --- | --- | --- | --- | --- |
| FR-107 | **Report Transaction Drill-Down Modals** | P0 | FR-080, FR-081, FR-083 | Make data elements interactive across Reflect: clicking any Category/Group row or donut slice in **Spending Breakdown**, any monthly bar/row in **Spending Trends**, or any non-zero amount cell in **Income v Expense** opens a drill-down modal listing the exact contributing transactions (`ACCOUNT`, `DATE`, `PAYEE`, `CATEGORY`, `MEMO`, `AMOUNT`) with total and a link to open/filter them in All Accounts. |
| FR-108 | **Reflect `All Dates` Preset & Prev/Next Date Range Steppers** | P0 | FR-079 | Add the missing **`All Dates`** preset to `ReflectScreen.tsx`'s timeframe picker. Add **`<` (Previous date range)** and **`>` (Next date range)** stepper buttons flanking the date picker so users can slide windows (e.g., month-by-month, 3-month, or yearly windows) in one click. Group categories under their parent Category Groups inside the Reflect Category multi-select filter popover. |
| FR-109 | **Reflect `Share Your Progress` Card & Interactive Chart Polish** | P2 | FR-082, FR-081 | Add **`Share Your Progress`** modal on **Net Worth** (and **Loan Overview**) rendering a clean, privacy-toggleable (option to hide exact currency figures and show `%` growth only) shareable PNG progress card. Add clickable legend toggling on Net Worth (`Assets` / `Debts` / `Net Worth`) and an optional stacked-by-group view toggle on Spending Trends. |
| FR-110 | **Remove No-Op Placeholders & Minor Spec Cleanups** | P2 | FR-005, FR-073 | Clean up `FreshStartModal.tsx` so the `"Stop importing transactions in my archived plan"` checkbox is only rendered when a plan actually has linked bank connections (not as a no-op checkbox). Ensure `IncomeVsExpenseView.tsx` includes `Expand All` / `Collapse All` controls for expense groups. |

**Primary Touchpoints:** `src/components/reflect/ReflectScreen.tsx`, `src/components/reflect/SpendingBreakdownView.tsx`, `src/components/reflect/SpendingTrendsView.tsx`, `src/components/reflect/NetWorthView.tsx`, `src/components/reflect/IncomeVsExpenseView.tsx`, `src/app/api/plans/[planId]/reports/route.ts`, `src/components/shell/FreshStartModal.tsx`.

---

## Suggested Implementation Order

1. **Batch 1 — Core Daily Friction (P0):** `FR-085` (Responsive Inspector), `FR-086` (Register Undo/Redo), `FR-101` (Searchable Category/Payee Comboboxes with live balances), `FR-098` (Structured Search + filter chips), `FR-099` (Triage Banner + Selected Total + Floating Bulk Bar).
2. **Batch 2 — Credit Cards, Loans & Reflect Drill-Down (P0):** `FR-095` & `FR-092` (CC Payment header/button/inspector/targets), `FR-096` (Loan pairing + escrow + activity), `FR-107` & `FR-108` (Reflect drill-down + `All Dates` + date steppers).
3. **Batch 3 — Workflow & Polish Completeness (P1/P2):** `FR-087` (In-app modals & toasts), `FR-088` (Remaining shortcuts), `FR-089`–`FR-091` (Group DnD, category delete picker, Auto-Assign fixes), `FR-093`–`FR-094` (Overspent view, plan search, striped progress bars), `FR-097` (Account delete/close guard/sidebar DnD), `FR-100`, `FR-102`–`FR-106`, `FR-109`–`FR-110`.
