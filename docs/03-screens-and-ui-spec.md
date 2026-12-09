# Screens & UI/UX Specification

This document describes the layout, components, interactive states, modals, and keyboard navigation of every screen observed in the YNAB web application.

---

## 1. Global Application Shell

The application uses a persistent **2-column** or **3-column** desktop layout:

```
+----------------+--------------------------------------------+-----------------------+
|  Left Sidebar  |               Main Content                 |   Right Inspector     |
|  (Collapsible) |  (Plan Grid / Reflect Charts / Register)   |   (Plan view only)    |
+----------------+--------------------------------------------+-----------------------+
```

### 1.1 Left Sidebar
- **Plan Switcher Button** (top): displays active Plan name; clicking opens menu with:
  - `Recent Plans` list
  - `New Plan`
  - `View All Plans`
- **Settings Button** (gear / menu next to Plan Switcher): opens dropdown menu with:
  - Active user email header
  - `Plan Settings`, `Manage Payees`, `Edit Flags`, `Display Options`, `Export Plan`, `Make a Fresh Start`
  - `Hide Amounts` (privacy toggle)
  - `YNAB Together`
  - Account section: `Account Settings`, `Manage Bank Connections`, `Keyboard Shortcuts`, `Log Out`
- **Primary Navigation**:
  - `Plan` (`/budget/:YYYYMM`)
  - `Reflect` (`/reflect/*`)
  - `All Accounts` (`/accounts`)
- **Account Sections** (each collapsible with section balance sum):
  - `STARRED` (only shown if >= 1 account is starred)
  - `CASH` (Checking, Savings, Cash)
  - `CREDIT` (Credit Card, Line of Credit — shown when present)
  - `LOANS` (Mortgages & Loans — shown when present)
  - `TRACKING` (Asset, Liability)
  - `CLOSED` (collapsed by default)
- **Footer Actions**: `Add Account`, `Bank Connections`, `Expand/Collapse Sidebar` (`Shift+.`).
- **Floating Help Button (`?`)** at bottom-right corner.

---

## 2. Plan (Budget) Screen (`/budget/:YYYYMM`)

### 2.1 Top Header Banner
- **Left — Month Selector**:
  - Previous Month button (`<`)
  - Month/Year dropdown button (e.g., `Dec 2026`)
  - Inline Month Note button (`Enter a note...`)
  - Next Month button (`>`)
- **Center — Ready to Assign Card**:
  - Large formatted balance + label (`Ready to Assign`)
  - Info button (`View Ready to Assign Breakdown`) → opens breakdown popover
  - Primary CTA button (`Assign`) → opens popover with tabs `Auto` and `Manually`
- **Right**: `Add Member` (shared plan invite)

### 2.2 Focused Views & Toolbar
- **Row 1 — Focused Views Bar**:
  - Built-in pills: `All`, `Snoozed`, `Underfunded`, `Overfunded`, `Money Available`
  - Custom user-created view pills (supporting emoji icons)
  - `Views Menu` button (`Manage Views`, `New View`)
- **Row 2 — Action Toolbar**:
  - `+ Category Group`
  - `Undo` / `Redo`
  - `Recent Moves` (tooltip: *"Previous 34 days of assigning and moving money"*)
  - Segmented toggle: `Progress Bars On` | `Progress Bars Off`

### 2.3 Budget Table (Main Area)
- **Header Row**:
  - `Collapse all` / `Expand all` toggle
  - `Check all` checkbox
  - Columns: `CATEGORY`, `ASSIGNED`, `ACTIVITY`, `AVAILABLE`
- **Category Group Row**:
  - Collapse chevron, Group checkbox, Group name (click to rename/delete), hover `+` (`Add Category`) button
  - Rolled-up totals for `ASSIGNED`, `ACTIVITY` (clickable if non-zero), `AVAILABLE`
- **Category Row**:
  - Checkbox, Category name (with note tooltip indicator if note exists), optional Progress Bar + status subtitle (`Funded`, `On Track`, `X more needed eventually`, `Spent X of Y`)
  - `ASSIGNED` editable currency button/input (supports `+`, `-`, `*`/`x`, `/` math)
  - `ACTIVITY` button (clickable if non-zero → opens Activity transactions modal)
  - `AVAILABLE` status pill:
    - **Green**: Positive & target met/on track (or no target)
    - **Yellow**: Underfunded target / scheduled outflow needed, OR Credit Card overspending
    - **Red**: Cash overspending (`< 0` due to cash outflows)
    - **Grey**: `0.00` (and no active shortfall)
    - *(When `Differentiate Without Color` is enabled: distinct icons/borders distinguish states without relying solely on hue.)*
- **Bottom Row**: `Hidden Categories` collapsible summary row with totals.

### 2.4 Right Inspector Panel

#### State A: No Category Selected (Month Overview)
1. **Month Summary** (collapsible): `Left Over from Last Month`, `Assigned in [Month]`, `Activity`, `Available`
2. **Cost to Be Me**: `[Month]'s Targets`, `Expected Income` (with `Edit your income` button), and next-month targets projection notice
3. **Auto-Assign** (collapsible): 7 action buttons showing calculated preview amounts (`Underfunded`, `Assigned Last Month`, `Spent Last Month`, `Average Assigned`, `Average Spent`, `Reset Available Amounts`, `Reset Assigned Amounts`)
4. **Assigned in Future Months** (collapsible): total + clickable list of future months with assigned amounts

#### State B: Single Category Selected
1. **Category Title**
2. **Available Balance Card**: `Cash Left Over From Last Month`, `Assigned This Month`, `Cash Spending`, `Credit Spending`
3. **Target Card**:
   - View mode: human-readable target summary, due date, circular `%` progress ring, `Total to Assign`, `Assigned So Far`, `To Go`, `Edit Target`, `Snooze target for this month`
   - Edit mode: cadence tabs (`Weekly`, `Monthly`, `Yearly`, `Custom`), amount input, date/day/repeat controls, behavior radio (`Set aside another` / `Refill up to` / `Have a balance of`), `Delete`, `Cancel`, `Save Target`
4. **Auto-Assign** (scoped to this category)
5. **Notes** (multiline textarea, auto-saved)

#### State C: Multiple Categories Selected
- Header showing count (`N Categories Selected`)
- Aggregated `Available`, `Assigned`, `Activity`, `Underfunded` totals
- Scoped `Auto-Assign` buttons applying only to the checked categories

---

## 3. Reflect (Reports) Screen (`/reflect/*`)

Top sub-navigation bar with 5 report tabs:
1. **`Spending Breakdown`** (`/reflect/spending-breakdown`)
   - Controls: `Export`, Date Range picker, `All Categories` filter, `All Accounts` filter
   - Toggle: `Categories` | `Groups`
   - Donut chart + right/bottom KPI cards (`Total Spending`, `Average Monthly Spending`, `Average Daily Spending`, `Most Frequent Category`, `Largest Outflow`)
   - Breakdown table (Name, Total Spending, `%` share) + `Positive Inflow Categories` collapsible section
2. **`Spending Trends`** (`/reflect/spending-trends`)
   - Controls: `Export`, Date Range, Categories filter, Accounts filter
   - Monthly column chart + `Average Monthly Spending` & `Total Spending` KPIs
   - Table: `Month`, `Total Spending`, `Compared to Average` (`±amount` & `%`)
3. **`Net Worth`** (`/reflect/net-worth`)
   - Controls: `Share Your Progress`, `Export`, Date Range, Accounts filter
   - Summary KPIs: `Net Worth`, `Assets`, `Debts`, `Change in Net Worth` (`±amount` & `%`)
   - Stacked Assets/Debts bar chart with Net Worth line overlay
   - Table: `Month`, `Net Worth`, `Monthly Change` (`±amount` & `%`)
4. **`Income v Expense`** (`/reflect/income-expense`)
   - Controls: `Export`, Date Range, Categories filter, Accounts filter
   - Spreadsheet-style P&L matrix:
     - `Income` section grouped by Payee (`Total Income`)
     - `Expense` section grouped by collapsible Category Groups & Categories (`Total Expense`)
     - Columns: each month in range + `AVERAGE` + `TOTAL`
     - Bottom `Net Income` row
5. **`Age of Money`** (`/reflect/age-of-money`)
   - Current Age of Money KPI (`N days`)
   - Range buttons: `6 Months`, `1 Year`, `2 Years`
   - Line chart of Age of Money over time + explanatory card

---

## 4. Accounts & Transactions Register (`/accounts` and `/accounts/:id`)

### 4.1 Account Header
- Account Name (or `All Accounts`), Account Type subtitle (e.g., `Cash`, `Credit Card`, `Tracking Account: Asset`), Star toggle, Edit Account icon (pencil)
- Last reconciled timestamp (e.g., `Reconciled 5 days ago`) + `Reconcile` button (`Shift+E`) on single accounts
- Balance equation bar: `Cleared Balance + Uncleared Balance = Working Balance`

### 4.2 Register Toolbar
- `Add Transaction` (`Shift+N`)
- `Link Account` (shown on unlinked single accounts)
- `File Import`
- `Undo` / `Redo`
- `Edit` dropdown (enabled when >= 1 transaction is checked)
- `View` button → View Options popover:
  - Presets: `This Month`, `Last Month`, `Latest 3 Months`, `This Year`, `Last Year`, `All Dates`
  - Custom `From` / `To` Month & Year dropdowns
  - Toggles: `Show Reconciled Transactions`, `Show Running Balance` (single account), `Show Flags`, `Show Images`
- Search box (`⌘⇧F`) with instant filtering

### 4.3 Transaction Table & Inline Editor
- Collapsible **`Scheduled Transactions`** drawer pinned above posted transactions
- Table columns:
  1. Checkbox
  2. Flag icon (6 colors + custom names)
  3. Image attachment icon (optional)
  4. `ACCOUNT` (in All Accounts view)
  5. `DATE` (interactive date picker + 13 `Repeat` frequencies)
  6. `PAYEE` (searchable combobox: Payees + Transfer Payees + create-on-the-fly)
  7. `CATEGORY` (searchable combobox: `Inflow: Ready to Assign`, `Split (Multiple Categories)`, all Category Groups/Categories; shows `Category not needed` on Tracking accounts and on-budget transfers)
  8. `MEMO`
  9. `OUTFLOW` (inline calculator)
  10. `INFLOW` (inline calculator)
  11. `BALANCE` (running balance, optional on single account)
  12. Cleared status toggle (`Uncleared` / `Cleared` green `C` / `Reconciled` lock icon)
- Inline form footer buttons: `Cancel`, `Save`, `Save and add another`

---

## 5. Key Modals & Dialogs

| Modal | Trigger | Key Fields & Actions |
| --- | --- | --- |
| **Plan Settings** | Settings → Plan Settings | Plan Name, Currency (ISO 4217), Currency Placement (3), Number Format (8), Date Format (7), `Cancel`, `Apply Settings` |
| **Manage Payees** | Settings → Manage Payees | Search Payees, `Payees` & `Transfer Payees` lists, Rename, Combine, Delete, Auto-Categorize toggle/picker, Include in Payee List toggle, Renaming Rules builder, `Undo`, `Redo`, `Done` |
| **Edit Flags** | Settings → Edit Flags | Custom text labels for `Red`, `Orange`, `Yellow`, `Green`, `Blue`, `Purple`, `Cancel`, `Done` |
| **Display Options** | Settings → Display Options | Theme (`Default`, `Dark`, `Match System`), Progress Bars (`On`, `Off`), Balance Style (`Default`, `Differentiate Without Color`), `Cancel`, `Apply` |
| **Make a Fresh Start** | Settings → Make a Fresh Start | Explanation of retained vs archived items, New Plan Name input, `Stop importing transactions in my archived plan` checkbox, `Cancel`, `Continue` |
| **Add Account** | Sidebar → Add Account | Step 1: Search institution / Popular Options OR `Add an Unlinked Account`. Step 2: Nickname, Account Type picker (4 groups / 13 types), Current Balance (and Loan terms if Loan) |
| **Edit Account** | Account Header → Edit | Account Nickname, Account Notes, Working Balance (auto-adjustment notice), `Close Account`, `Cancel`, `Save` |
| **Reconcile** | Account Header → Reconcile | Step 1: `Is your current balance [X]?` (`No` / `Yes`). Step 2 (if `No`): Actual balance input, discrepancy banner, Finish / Create Adjustment |
| **File Import** | Register Toolbar → File Import | Supported formats (`OFX`, `QFX`, `CSV`, `QIF`), duplicate matching info, `Choose File`, import preview & confirmation |
| **Recent Moves** | Plan Toolbar → Recent Moves | Tabs (`All`, `Moved`, `Assigned`), reverse-chronological date groups of 34-day move history with expandable Auto-Assign details |
| **Activity Modal** | Plan Table → Activity cell | Read-only transaction table (`ACCOUNT`, `DATE`, `PAYEE`, `MEMO`, `AMOUNT`) for that category/group & month |

---

## 6. Complete Keyboard Shortcuts Reference

### Universal
| Action | Shortcut (macOS / Windows-Linux) |
| --- | --- |
| Open Keyboard Shortcuts Help | `?` |
| Expand/Collapse Sidebar | `Shift + .` |
| Select All | `⌘A` / `Ctrl+A` |
| Deselect All / Close Modal | `Escape` |
| Inline Math Operations | `+`, `-`, `x` (or `*`), `/` |
| Undo | `⌘Z` / `Ctrl+Z` |
| Redo | `⌘⇧Z` / `Ctrl+Shift+Z` |

### Plan Actions
| Action | Shortcut |
| --- | --- |
| Snooze Target | `Shift + Z` |
| Collapse / Expand Groups | `⌘↑` / `⌘↓` |
| Move Between Plan Rows | `↑` / `↓` |
| Select Multiple Categories | `Shift + ↑` / `↓` |

### Account Register Actions
| Action | Shortcut |
| --- | --- |
| Add New Transaction | `Shift + N` |
| Approve / Approve All / Reject | `A` / `Shift + L` / `Shift + R` |
| Categorize / Split | `K` / `S` |
| Enter Scheduled Now | `E` |
| Match / Unmatch | `M` / `Shift + U` |
| Toggle Cleared State | `C` |
| Duplicate | `Shift + D` |
| Set Flag | `Shift + F` then `0`–`6` |
| Make Repeating | `Shift + T` |
| Delete | `Delete` / `Backspace` |
| Reconcile | `Shift + E` |
| Focus Search Bar | `⌘⇧F` / `Ctrl+Shift+F` |
| Select Range / Multiple | `Shift + Click` / `Shift + ↑/↓` |
| Navigate Rows / Fields | `↑`/`↓`, `Tab` / `Shift + Tab` |

### Date Picker
| Action | Shortcut |
| --- | --- |
| Navigate Calendar | `↑` `↓` `←` `→` |
| +1 Day / -1 Day | `+` / `-` |
| Today | `T` |
| First / Last Day of Month | `M` / `Shift + M` |
| First / Last Day of Year | `Y` / `Shift + Y` |
