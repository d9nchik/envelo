# Domain Model & Accounting Rules

Zero-based envelope budgeting relies on strict, deterministic accounting invariants. Even small floating-point errors or incorrect rollover rules break user trust. This document specifies the core entities, relationships, and exact mathematical rules.

---

## 1. Monetary Representation

All monetary amounts **MUST** be stored and calculated as **signed 64-bit integers in milliunits** (`1000 milliunits = 1.00` major currency unit, e.g., `$12.34 = 12340`, `-$50.00 = -50000`).

- Eliminates IEEE-754 floating-point drift.
- Supports 0-decimal (JPY, KRW), 2-decimal (USD, EUR, UAH), and 3-decimal (KWD, BHD, JOD) ISO 4217 currencies uniformly.
- Formatting (currency symbol placement, thousand/decimal separators) is strictly a presentation-layer concern governed by `Plan.currency_format`.

---

## 2. Entity-Relationship Model

```mermaid
erDiagram
    User ||--o{ PlanMember : "belongs to"
    Plan ||--o{ PlanMember : "has"
    Plan ||--o{ Account : "contains"
    Plan ||--o{ CategoryGroup : "contains"
    Plan ||--o{ Payee : "contains"
    Plan ||--o{ BudgetMonth : "tracks"
    Plan ||--o{ FocusedView : "defines"
    Plan ||--o{ FlagLabel : "customizes"
    Plan ||--o{ MoneyMoveLog : "audits"

    CategoryGroup ||--o{ Category : "groups"
    Category ||--o| Target : "has optional"
    Category ||--o{ CategoryMonthBudget : "assigned per month"
    BudgetMonth ||--o{ CategoryMonthBudget : "has"

    Account ||--o{ Transaction : "holds"
    Account ||--o{ ScheduledTransaction : "schedules"
    Account ||--o| Category : "credit card payment category"

    Payee ||--o{ PayeeRenamingRule : "normalized by"
    Payee }o--o| Category : "auto-categorizes"

    Transaction ||--o{ SubTransaction : "splits into"
    Transaction }o--o| Payee : "paid to/from"
    Transaction }o--o| Category : "categorized as"
    Transaction ||--o| Transaction : "transfer pair"
    Transaction ||--o{ TransactionAttachment : "has images"
```

---

## 3. Core Entities

### 3.1 `Plan`
- `id`, `name`, `owner_id`, `is_archived`, `archived_at`
- `currency_code` (ISO 4217, e.g., `USD`, `EUR`, `UAH`)
- `currency_placement` (`before` | `after` | `hidden`)
- `number_format` (decimal separator, group separator, grouping pattern)
- `date_format` (`YYYY/MM/DD`, `YYYY-MM-DD`, `DD-MM-YYYY`, `DD/MM/YYYY`, `DD.MM.YYYY`, `MM/DD/YYYY`, `YYYY.MM.DD`)
- `expected_monthly_income_milliunits` (used by *Cost to Be Me*)

### 3.2 `Account`
- `id`, `plan_id`, `name`, `note`, `starred` (boolean), `closed` (boolean), `sort_order`
- `account_group`: `cash` | `credit` | `loan` | `tracking`
- `account_type`:
  - `cash`: `checking`, `savings`, `cash`
  - `credit`: `credit_card`, `line_of_credit`
  - `loan`: `mortgage`, `auto_loan`, `student_loan`, `personal_loan`, `medical_debt`, `other_debt`
  - `tracking`: `asset`, `liability`
- `on_budget` (derived: `true` for `cash` and `credit`, `false` for `loan` and `tracking`)
- `payment_category_id` (nullable FK to `Category`; auto-created for `credit` accounts and optionally paired for `loan` accounts)
- `interest_rate_bps` / `minimum_payment_milliunits` (for `loan` accounts)
- `last_reconciled_at` (timestamp)

### 3.3 `CategoryGroup` & `Category`
- `CategoryGroup`: `id`, `plan_id`, `name`, `is_system` (for `Internal Master Category` / `Credit Card Payments` / `Hidden Categories`), `sort_order`, `collapsed`
- `Category`: `id`, `group_id`, `name`, `note`, `hidden`, `sort_order`, `is_credit_card_payment`, `linked_account_id`
- System pseudo-category: **`Inflow: Ready to Assign`** (special category ID used for income inflows into on-budget accounts).

### 3.4 `BudgetMonth` & `CategoryMonthBudget`
- `BudgetMonth`: `(plan_id, month_key "YYYY-MM")`, `note`
- `CategoryMonthBudget`: `(category_id, month_key)`, `assigned_milliunits` (can be positive, zero, or negative), `target_snoozed` (boolean)

### 3.5 `Target`
- `id`, `category_id`
- `cadence`: `weekly` | `monthly` | `yearly` | `custom`
- `behavior`:
  - `set_aside` ("Set aside another X")
  - `refill` ("Refill up to X")
  - `balance` ("Have a balance of X" — Custom only)
- `target_amount_milliunits`
- `day_of_week` (`0..6`, for `weekly`)
- `day_of_month` (`1..31` or `last`, for `monthly`)
- `due_date` (nullable date, for `yearly` / `custom`)
- `repeat_every_n` (integer, nullable) + `repeat_unit` (`month` | `year`, nullable)

### 3.6 `Transaction` & `SubTransaction`
- `Transaction`:
  - `id`, `account_id`, `date` (`YYYY-MM-DD`), `payee_id`, `category_id` (null for split parent, on-budget transfers, or tracking accounts)
  - `memo`, `amount_milliunits` (negative = outflow, positive = inflow)
  - `cleared`: `uncleared` | `cleared` | `reconciled`
  - `approved`: boolean
  - `flag_color`: `null` | `red` | `orange` | `yellow` | `green` | `blue` | `purple`
  - `is_split`: boolean
  - `transfer_transaction_id` (nullable FK to paired opposing transaction)
  - `import_id` (nullable string for duplicate prevention)
  - `matched_transaction_id` (nullable, if matched to an imported transaction)
- `SubTransaction`: `id`, `transaction_id`, `category_id`, `payee_id` (for transfer splits), `memo`, `amount_milliunits`, `transfer_transaction_id`
- `ScheduledTransaction`: same core fields + `frequency` (13 values) + `next_occurrence_date`

### 3.7 `Payee` & `PayeeRenamingRule`
- `Payee`: `id`, `plan_id`, `name`, `is_transfer_payee`, `transfer_account_id`, `auto_category_id`, `include_in_list`
- `PayeeRenamingRule`: `id`, `payee_id`, `match_type` (`equals` | `contains` | `starts_with` | `ends_with`), `match_value`

### 3.8 `MoneyMoveLog` (Recent Moves)
- `id`, `plan_id`, `timestamp`, `month_key`, `move_type` (`assigned` | `removed` | `moved` | `auto_assigned`), `method` (e.g., `underfunded`), `source_category_id` (nullable = Ready to Assign), `target_category_id` (nullable = Ready to Assign), `amount_milliunits`, `batch_id`

---

## 4. Exact Accounting Formulas

All budget calculations operate **chronologically month-by-month** starting from the earliest transaction or assignment month up to the viewed month `M`.

### 4.1 Account Balances

For any account `A`:
- `Cleared Balance(A)` = $\sum \text{tx.amount}$ where `tx.cleared IN ('cleared', 'reconciled')` and `tx.date <= today` (excluding scheduled).
- `Uncleared Balance(A)` = $\sum \text{tx.amount}$ where `tx.cleared = 'uncleared'` and `tx.date <= today`.
- `Working Balance(A)` = `Cleared Balance(A) + Uncleared Balance(A)`.

### 4.2 Category Activity in Month `M`

For a regular (non-credit-card-payment) category `C` in month `M`:
- `CashActivity(C, M)` = sum of `amount` of all non-scheduled on-budget **Cash** account transactions (or subtransactions) with `category = C` in month `M`.
- `CreditActivity(C, M)` = sum of `amount` of all non-scheduled on-budget **Credit** account transactions (or subtransactions) with `category = C` in month `M`.
- `Activity(C, M)` = `CashActivity(C, M) + CreditActivity(C, M)`.

### 4.3 Category Available & Month Rollover

For a regular category `C` in month `M`:
- `Carryover(C, M)` = $\max(0,\ \text{Available}(C, M-1))$
  *(Negative Available never carries over into a category's starting balance next month; it resets to `0`.)*
- `Available(C, M)` = `Carryover(C, M) + Assigned(C, M) + Activity(C, M)`

#### Overspending Classification (when `Available(C, M) < 0`)
- Let `BudgetedPlusCash = Carryover(C, M) + Assigned(C, M) + CashActivity(C, M)`.
- **Cash Overspending (`CashOverspent(C, M)`)**:
  $$\text{CashOverspent}(C, M) = \min(0,\ \text{BudgetedPlusCash})$$
  - Shown with a **Red** pill.
  - Deducted from `Ready to Assign` in month `M + 1`.
- **Credit Overspending (`CreditOverspent(C, M)`)**:
  $$\text{CreditOverspent}(C, M) = \text{Available}(C, M) - \text{CashOverspent}(C, M)$$
  - When `CashOverspent == 0` and `CreditOverspent < 0`, shown with a **Yellow** pill.
  - Does **not** deduct from `Ready to Assign` next month; instead, it stays as unfunded debt on the credit card.

### 4.4 Credit Card Payment Category Mechanics

For a credit card account `CC` with payment category `P(CC)` in month `M`:
- **Funded Credit Spending Moved to Payment Category:**
  For every regular category `C` that had net credit card outflows on `CC`, the portion of `CreditActivity(C, M)` covered by `Carryover(C, M) + Assigned(C, M) + CashActivity(C, M)` is automatically added to `Activity(P(CC), M)` as a **positive** amount (funded credit spending).
- **Credit Card Payments (Transfers from Cash → CC):**
  Any transfer from an on-budget Cash account to `CC` reduces `Activity(P(CC), M)` by the payment amount.
- **Direct Assignments to `P(CC)`:**
  Users can assign money directly to `P(CC)` to pay down existing pre-YNAB or uncovered debt.
- `Available(P(CC), M)` = `Carryover(P(CC), M) + Assigned(P(CC), M) + FundedCreditSpending(CC, M) - CardPayments(CC, M)`.
  - Ideal state ("Paid-in-Full" card): `Available(P(CC), M) == -WorkingBalance(CC)`.

### 4.5 Ready to Assign (RTA) Formula

Let:
- `InflowsRTA(M)` = sum of on-budget **Cash** account transactions categorized as `Inflow: Ready to Assign` in month `M` (plus any positive credit card inflows that bring a credit card balance above `0.00`).
- `TotalAssigned(M)` = $\sum_{C} \text{Assigned}(C, M)$.
- `PrevCashOverspending(M)` = $\sum_{C} \text{CashOverspent}(C, M-1)$ (a negative number or `0`).

Cumulative pool through month `M`:
$$\text{PoolBeforeFuture}(M) = \text{PoolBeforeFuture}(M-1) + \text{InflowsRTA}(M) + \text{PrevCashOverspending}(M) - \text{TotalAssigned}(M)$$

Because assigning money in future months (`M+1, M+2, ...`) reduces what is available to assign today (preventing "stealing from the future"):
$$\text{AssignedInFuture}(M) = \sum_{k > M} \max(0,\ \text{TotalAssigned}(k))$$
$$\text{ReadyToAssign}(M) = \text{PoolBeforeFuture}(M) - \text{AssignedInFuture}(M)$$
*(Displayed in the Ready to Assign Breakdown popover as: Left Over from Prev Month + Inflows − Cash Overspending in Prev Month − Assigned in Current Month − Assigned in Future = Total Ready to Assign.)*

---

## 5. Target Underfunded Formulas

For a category `C` in month `M` (if `target_snoozed == false`):

1. **Monthly — Set Aside Another `T`:**
   - Needed this month = `T`.
   - `Underfunded = max(0, T - Assigned(C, M))`.
2. **Monthly — Refill Up To `T`:**
   - Needed this month = `max(0, T - Carryover(C, M))`.
   - `Underfunded = max(0, (T - Carryover(C, M)) - Assigned(C, M))`.
3. **Weekly — Every `[Weekday]` (`k` occurrences in month `M`, typically 4 or 5):**
   - `MonthlyNeed = k * T`.
   - Follows `Set aside` (`max(0, MonthlyNeed - Assigned)`) or `Refill` (`max(0, MonthlyNeed - Carryover - Assigned)`).
4. **Yearly / Custom with Due Date (`n` months remaining inclusive of `M`):**
   - **Set Aside:** `RemainingToAssign = max(0, T - AssignedInCyclePriorToM)`.
     `MonthlyPace = ceil_milliunit(RemainingToAssign / n)`.
     `Underfunded = max(0, MonthlyPace - Assigned(C, M))`.
   - **Refill Up To:** includes carryover at start of cycle in `FundedPriorToM`; divides remaining by `n`.
   - **Have a Balance of `T` by Date:** `Remaining = max(0, T - (Carryover(C, M) + Activity(C, M)))`; divides by `n`.
5. **Custom — Have a Balance of `T` (No Due Date / Eventually):**
   - `Underfunded = max(0, T - Available(C, M))` (shown as *"X more needed eventually"* without yellow urgency unless desired).
6. **Scheduled Transactions Interaction:**
   - Let `ScheduledOutflows(C, M)` = sum of upcoming unentered scheduled outflows in category `C` within month `M`.
   - `ScheduledNeed = max(0, ScheduledOutflows(C, M) - Available(C, M))`.
   - Effective `Underfunded(C, M) = max(TargetUnderfunded, ScheduledNeed)` (plus any Cash Overspending deficit).

---

## 6. Age of Money (FIFO Algorithm)

Age of Money measures how many days, on average, cash sat in on-budget accounts before being spent:

1. Maintain a FIFO queue of positive cash inflows into on-budget Cash accounts (`(date, remaining_amount)`).
2. For each cash outflow from on-budget Cash accounts (excluding transfers between Cash accounts; credit card payments count as cash outflows when paid), consume amounts from the front of the FIFO queue.
3. For each consumed slice, record `age_days = (outflow.date - inflow.date)` (clamped to `>= 0`).
4. Compute the average `age_days` over the last **10 cash spending transactions** (or weighted average across consumed slices of the last 10 outflows), rounded to whole days.
5. Historical chart computes this metric at the end of each month for `6 Months`, `1 Year`, or `2 Years`.
