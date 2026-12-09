# Core User Flows & Edge Cases

This document maps end-to-end user journeys and the exact state transitions expected across the Plan, Accounts, and Reflect modules.

---

## Flow 1: New Plan Onboarding & First Budget
1. User creates a new Plan (sets Name, Currency, Placement, Number Format, Date Format).
2. System creates a starter set of Category Groups & Categories (editable/deletable) and opens the Plan screen for the current month with `Ready to Assign = 0.00`.
3. User clicks `Add Account` → `Add an Unlinked Account` → selects `Checking`, enters nickname and current balance (e.g., `5,000.00`).
4. System creates:
   - The `Checking` account under `CASH`.
   - A cleared `Starting Balance` inflow transaction categorized as `Inflow: Ready to Assign`.
5. `Ready to Assign` increases to `5,000.00`.
6. User assigns money into categories manually or via `Auto-Assign` until `Ready to Assign = 0.00`.

---

## Flow 2: Recording Cash Spending & Covering Overspending
1. Category `Groceries` has `Available = 200.00`.
2. User enters a `250.00` outflow in a `Cash`/`Checking` account categorized to `Groceries`.
3. State updates immediately:
   - Account `Working Balance` decreases by `250.00`.
   - `Groceries` `Activity` becomes `-250.00`, `Available` becomes `-50.00` (**Red pill** — cash overspending).
4. User clicks the red `-50.00` Available pill → `Cover Overspending` popover pre-fills `50.00` and asks which funded category (or `Ready to Assign`) to move money from.
5. User selects `Dining Out` (which has `120.00` Available) and clicks `OK`.
6. System atomically decreases `Dining Out.Assigned` by `50.00`, increases `Groceries.Assigned` by `50.00`, logs the move in `Recent Moves`, and clears the red warning (`Groceries.Available = 0.00`).
7. **Edge Case (Uncovered at Month End):** If user does NOT cover `-50.00` before next month, next month's `Groceries` starts at `0.00` Available and next month's `Ready to Assign` is reduced by `50.00` (`Cash overspending in [Prev Month]`).

---

## Flow 3: Budgeted Credit Card Spending & Card Payment
1. User adds a `Credit Card` account with initial balance `-300.00`.
   - System auto-creates a `Credit Card Payments` group containing a payment category matching the card name.
2. User has `100.00` Available in `Groceries`.
3. User records an `80.00` outflow on the `Credit Card` categorized to `Groceries`.
4. State updates:
   - `Credit Card` balance becomes `-380.00`.
   - `Groceries.Activity` = `-80.00`, `Groceries.Available` = `20.00`.
   - `Credit Card Payment` category `Activity` = `+80.00`, `Available` = `+80.00` (cash reserved to pay the bill).
5. **Paying the Card:** User records an `80.00` outflow from `Checking` with Payee `Transfer : Credit Card` (no category required).
   - System creates paired `+80.00` inflow on `Credit Card`.
   - `Credit Card` balance returns to `-300.00`.
   - `Credit Card Payment` category `Available` drops by `80.00` to `0.00`.
6. **Edge Case (Credit Overspending):** If `Groceries` only had `50.00` Available and user spent `80.00` on the Credit Card:
   - `Groceries.Available` becomes `-30.00` (**Yellow pill**).
   - Only the funded `50.00` moves to `Credit Card Payment.Available`.
   - If uncovered at month end, next month's `Ready to Assign` is **not** reduced; instead, `30.00` remains as uncovered debt on the card that must be assigned directly to the `Credit Card Payment` category later.

---

## Flow 4: Split Transactions & Transfers
1. User clicks `Add Transaction` on `Checking`, enters Outflow `150.00`, selects Category `Split (Multiple Categories)`.
2. Two sub-rows appear; user can add additional sub-rows (`+ Add another split`):
   - Row 1: `Groceries` — `100.00`
   - Row 2: `Household` — `50.00`
3. Live footer displays `Remaining to assign: 0.00`; `Save` is disabled while remaining != `0.00`.
4. **Mixed Split with Transfer:** A split sub-row can also target `Transfer : Savings` (moving `50.00` to Savings while spending `100.00` on Groceries), creating a linked transfer entry in the `Savings` register.

---

## Flow 5: Scheduled / Repeating Transactions
1. User creates a transaction dated on the 1st of next month with Repeat = `Monthly` (e.g., Rent `1,000.00`).
2. Transaction is saved into the collapsible `Scheduled Transactions` section and does **not** affect current Working Balance yet.
3. In the month where the transaction is due, the `Rent` category's `Underfunded` calculation includes the upcoming `1,000.00` outflow.
4. When the due date arrives (or when the user triggers `Enter Now` / `E`):
   - A posted transaction is created in the register with `approved = false` (`Needs Approval`) and `cleared = uncleared`.
   - The scheduled template advances `next_occurrence_date` to the 1st of the following month.

---

## Flow 6: File Import & Duplicate Matching
1. User opens `File Import` on an account register and selects a bank `.ofx`, `.qfx`, `.csv`, or `.qif` file.
2. Parser extracts rows (`date`, `payee`, `memo`, `amount`, optional `fitid`).
3. **Deduplication & Matching Pipeline:**
   - Rows whose `import_id` already exists in the account are skipped automatically.
   - Raw payee strings are transformed through `PayeeRenamingRule`s, and matched Payees apply their `auto_category_id`.
   - Imported rows matching an existing unapproved/uncleared manual transaction with the **exact same amount** within ±10 days are linked (`Matched`) instead of duplicated, preserving the user's manual category & memo while updating cleared status.
4. Imported transactions appear flagged as `Needs Approval` so the user can review and `Approve` (`A`) or `Approve All` (`Shift+L`).

---

## Flow 7: Account Reconciliation
1. User clicks `Reconcile` (`Shift+E`) on an account register.
2. Modal asks: *"Is your current balance `[Cleared Balance]`?"*
3. **Path A (`Yes`):** All currently `Cleared` transactions are locked (`cleared = 'reconciled'`, showing a lock icon), and `last_reconciled_at` is updated to now.
4. **Path B (`No`):** User inputs their bank's actual cleared balance.
   - A reconciliation bar displays the live difference (`Bank Balance - Cleared Balance`).
   - User toggles `C` (Cleared) on matching transactions or adds missing ones until difference = `0.00`, then clicks `Finish Reconciliation`.
   - Alternatively, user clicks `Create Adjustment & Finish`, which inserts a reconciled `Reconciliation Balance Adjustment` transaction categorized to `Inflow: Ready to Assign` (on-budget) or uncategorized (tracking) for the remaining discrepancy.

---

## Flow 8: Make a Fresh Start
1. User clicks `Settings → Make a Fresh Start`.
2. User enters a name for the new Plan and chooses whether to disable bank imports on the archived plan.
3. System duplicates the current plan as an archived snapshot (`[Old Name] Archived YYYY-MM-DD`) retaining all historical transactions and category balances.
4. New active plan starts on today's date with:
   - All Category Groups, Categories, Notes, and Targets preserved (`Assigned = 0.00`).
   - All Accounts preserved (`Starting Balance = 0.00` for unlinked accounts).
   - All Payees, Renaming Rules, Custom Flags, Focused Views, and Scheduled Transactions preserved.
