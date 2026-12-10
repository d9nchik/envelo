import { describe, expect, it } from "vitest";
import {
  computeAccountBalances,
  computeBudgetState,
  type EngineAccount,
  type EngineCategory,
  type EngineMonthAssignment,
  type EngineTransaction,
} from "../budget-engine";

const M = (dollars: number) => BigInt(Math.round(dollars * 1000));

const baseAccounts: EngineAccount[] = [
  { id: "checking", name: "Checking", accountGroup: "cash", closed: false, paymentCategoryId: null },
  { id: "savings", name: "Savings", accountGroup: "cash", closed: false, paymentCategoryId: null },
  { id: "visa", name: "Visa", accountGroup: "credit", closed: false, paymentCategoryId: "cat_cc_visa" },
  { id: "invest", name: "Brokerage", accountGroup: "tracking", closed: false, paymentCategoryId: null },
];

const baseCategories: EngineCategory[] = [
  { id: "cat_rta", groupId: "grp_sys", name: "Inflow: Ready to Assign", hidden: false, isCreditCardPayment: false, linkedAccountId: null, systemType: "rta_inflow" },
  { id: "cat_cc_visa", groupId: "grp_cc", name: "Visa", hidden: false, isCreditCardPayment: true, linkedAccountId: "visa", systemType: null },
  { id: "cat_groceries", groupId: "grp_needs", name: "Groceries", hidden: false, isCreditCardPayment: false, linkedAccountId: null, systemType: null },
  { id: "cat_dining", groupId: "grp_wants", name: "Dining Out", hidden: false, isCreditCardPayment: false, linkedAccountId: null, systemType: null },
];

describe("zero-based budget engine (docs/02 & docs/04)", () => {
  it("Flow 1: Starting balance enters RTA and assigning brings RTA to 0", () => {
    const transactions: EngineTransaction[] = [
      {
        id: "tx1",
        accountId: "checking",
        date: "2026-10-01",
        categoryId: "cat_rta",
        amountMilliunits: M(5000),
        cleared: "cleared",
        isSplit: false,
        transferTransactionId: null,
      },
    ];
    const assignments: EngineMonthAssignment[] = [
      { categoryId: "cat_groceries", monthKey: "2026-10", assignedMilliunits: M(3000), targetSnoozed: false },
      { categoryId: "cat_dining", monthKey: "2026-10", assignedMilliunits: M(2000), targetSnoozed: false },
    ];

    const res = computeBudgetState({
      accounts: baseAccounts,
      categories: baseCategories,
      transactions,
      assignments,
      viewedMonth: "2026-10",
    });

    expect(res.readyToAssign).toBe(0n);
    expect(res.rtaBreakdown.inflowsInCurrentMonth).toBe(M(5000));
    expect(res.rtaBreakdown.assignedInCurrentMonth).toBe(M(5000));
    expect(res.categoriesById["cat_groceries"]?.available).toBe(M(3000));
    expect(res.categoriesById["cat_dining"]?.available).toBe(M(2000));
  });

  it("Flow 2: Uncovered cash overspending resets category to 0 next month and deducts from next month RTA", () => {
    const transactions: EngineTransaction[] = [
      {
        id: "tx_in",
        accountId: "checking",
        date: "2026-10-01",
        categoryId: "cat_rta",
        amountMilliunits: M(1000),
        cleared: "cleared",
        isSplit: false,
        transferTransactionId: null,
      },
      {
        id: "tx_spend",
        accountId: "checking",
        date: "2026-10-10",
        categoryId: "cat_groceries",
        amountMilliunits: M(-250),
        cleared: "cleared",
        isSplit: false,
        transferTransactionId: null,
      },
    ];
    const assignments: EngineMonthAssignment[] = [
      { categoryId: "cat_groceries", monthKey: "2026-10", assignedMilliunits: M(200), targetSnoozed: false },
    ];

    const oct = computeBudgetState({
      accounts: baseAccounts,
      categories: baseCategories,
      transactions,
      assignments,
      viewedMonth: "2026-10",
    });

    expect(oct.readyToAssign).toBe(M(800));
    expect(oct.categoriesById["cat_groceries"]?.available).toBe(M(-50));
    expect(oct.categoriesById["cat_groceries"]?.cashOverspent).toBe(M(-50));
    expect(oct.categoriesById["cat_groceries"]?.creditOverspent).toBe(0n);

    // Next month: Groceries carryover resets to 0; RTA reduced by 50 (from 800 -> 750)
    const nov = computeBudgetState({
      accounts: baseAccounts,
      categories: baseCategories,
      transactions,
      assignments,
      viewedMonth: "2026-11",
    });

    expect(nov.categoriesById["cat_groceries"]?.carryover).toBe(0n);
    expect(nov.categoriesById["cat_groceries"]?.available).toBe(0n);
    expect(nov.rtaBreakdown.cashOverspendingInPreviousMonth).toBe(M(-50));
    expect(nov.readyToAssign).toBe(M(750));
  });

  it("Flow 3: Budgeted credit card spending moves money to CC Payment category & payment reduces it", () => {
    const transactions: EngineTransaction[] = [
      {
        id: "tx_chk_start",
        accountId: "checking",
        date: "2026-10-01",
        categoryId: "cat_rta",
        amountMilliunits: M(1000),
        cleared: "cleared",
        isSplit: false,
        transferTransactionId: null,
      },
      {
        id: "tx_visa_start",
        accountId: "visa",
        date: "2026-10-01",
        categoryId: null,
        amountMilliunits: M(-300),
        cleared: "cleared",
        isSplit: false,
        transferTransactionId: null,
      },
      {
        id: "tx_cc_groceries",
        accountId: "visa",
        date: "2026-10-05",
        categoryId: "cat_groceries",
        amountMilliunits: M(-80),
        cleared: "cleared",
        isSplit: false,
        transferTransactionId: null,
      },
    ];
    const assignments: EngineMonthAssignment[] = [
      { categoryId: "cat_groceries", monthKey: "2026-10", assignedMilliunits: M(100), targetSnoozed: false },
    ];

    const beforePay = computeBudgetState({
      accounts: baseAccounts,
      categories: baseCategories,
      transactions,
      assignments,
      viewedMonth: "2026-10",
    });

    expect(beforePay.categoriesById["cat_groceries"]?.available).toBe(M(20));
    expect(beforePay.categoriesById["cat_cc_visa"]?.activity).toBe(M(80));
    expect(beforePay.categoriesById["cat_cc_visa"]?.available).toBe(M(80));

    // Now pay $80 from Checking -> Visa
    const withPayment: EngineTransaction[] = [
      ...transactions,
      {
        id: "tx_pay_out",
        accountId: "checking",
        date: "2026-10-20",
        categoryId: null,
        amountMilliunits: M(-80),
        cleared: "cleared",
        isSplit: false,
        transferTransactionId: "tx_pay_in",
      },
      {
        id: "tx_pay_in",
        accountId: "visa",
        date: "2026-10-20",
        categoryId: null,
        amountMilliunits: M(80),
        cleared: "cleared",
        isSplit: false,
        transferTransactionId: "tx_pay_out",
      },
    ];

    const afterPay = computeBudgetState({
      accounts: baseAccounts,
      categories: baseCategories,
      transactions: withPayment,
      assignments,
      viewedMonth: "2026-10",
    });

    expect(afterPay.categoriesById["cat_cc_visa"]?.available).toBe(0n);
    const balances = computeAccountBalances(baseAccounts, withPayment);
    expect(balances["visa"]?.workingBalance).toBe(M(-300));
  });

  it("Flow 3 Edge Case: Partial credit overspending moves only funded portion and does not reduce next month RTA", () => {
    const transactions: EngineTransaction[] = [
      {
        id: "tx_in",
        accountId: "checking",
        date: "2026-10-01",
        categoryId: "cat_rta",
        amountMilliunits: M(500),
        cleared: "cleared",
        isSplit: false,
        transferTransactionId: null,
      },
      {
        id: "tx_cc_over",
        accountId: "visa",
        date: "2026-10-08",
        categoryId: "cat_groceries",
        amountMilliunits: M(-80),
        cleared: "cleared",
        isSplit: false,
        transferTransactionId: null,
      },
    ];
    const assignments: EngineMonthAssignment[] = [
      { categoryId: "cat_groceries", monthKey: "2026-10", assignedMilliunits: M(50), targetSnoozed: false },
    ];

    const oct = computeBudgetState({
      accounts: baseAccounts,
      categories: baseCategories,
      transactions,
      assignments,
      viewedMonth: "2026-10",
    });

    expect(oct.categoriesById["cat_groceries"]?.available).toBe(M(-30));
    expect(oct.categoriesById["cat_groceries"]?.cashOverspent).toBe(0n);
    expect(oct.categoriesById["cat_groceries"]?.creditOverspent).toBe(M(-30));
    expect(oct.categoriesById["cat_cc_visa"]?.available).toBe(M(50));

    // Next month: RTA stays at 450 (not reduced by credit overspending)
    const nov = computeBudgetState({
      accounts: baseAccounts,
      categories: baseCategories,
      transactions,
      assignments,
      viewedMonth: "2026-11",
    });

    expect(nov.readyToAssign).toBe(M(450));
    expect(nov.rtaBreakdown.cashOverspendingInPreviousMonth).toBe(0n);
    expect(nov.categoriesById["cat_cc_visa"]?.carryover).toBe(M(50));
  });

  it("Future month protection: assigning in M+1 reduces ReadyToAssign in M (AssignedInFuture)", () => {
    const transactions: EngineTransaction[] = [
      {
        id: "tx_in",
        accountId: "checking",
        date: "2026-10-01",
        categoryId: "cat_rta",
        amountMilliunits: M(1000),
        cleared: "cleared",
        isSplit: false,
        transferTransactionId: null,
      },
    ];
    const assignments: EngineMonthAssignment[] = [
      { categoryId: "cat_groceries", monthKey: "2026-10", assignedMilliunits: M(400), targetSnoozed: false },
      { categoryId: "cat_groceries", monthKey: "2026-11", assignedMilliunits: M(350), targetSnoozed: false },
    ];

    const oct = computeBudgetState({
      accounts: baseAccounts,
      categories: baseCategories,
      transactions,
      assignments,
      viewedMonth: "2026-10",
    });

    expect(oct.rtaBreakdown.assignedInCurrentMonth).toBe(M(400));
    expect(oct.rtaBreakdown.assignedInFuture).toBe(M(350));
    expect(oct.readyToAssign).toBe(M(250));
  });

  it("Flow 4: Handles split transactions with mixed spending and on-budget transfer", () => {
    const transactions: EngineTransaction[] = [
      {
        id: "tx_in",
        accountId: "checking",
        date: "2026-10-01",
        categoryId: "cat_rta",
        amountMilliunits: M(500),
        cleared: "cleared",
        isSplit: false,
        transferTransactionId: null,
      },
      {
        id: "tx_split",
        accountId: "checking",
        date: "2026-10-12",
        categoryId: null,
        amountMilliunits: M(-150),
        cleared: "cleared",
        isSplit: true,
        transferTransactionId: null,
        subTransactions: [
          {
            id: "sub1",
            transactionId: "tx_split",
            categoryId: "cat_groceries",
            amountMilliunits: M(-100),
            transferTransactionId: null,
          },
          {
            id: "sub2",
            transactionId: "tx_split",
            categoryId: null,
            amountMilliunits: M(-50),
            transferTransactionId: "tx_sav_in",
          },
        ],
      },
      {
        id: "tx_sav_in",
        accountId: "savings",
        date: "2026-10-12",
        categoryId: null,
        amountMilliunits: M(50),
        cleared: "cleared",
        isSplit: false,
        transferTransactionId: "tx_split",
        transferSubTransactionId: "sub2",
      },
    ];
    const assignments: EngineMonthAssignment[] = [
      { categoryId: "cat_groceries", monthKey: "2026-10", assignedMilliunits: M(200), targetSnoozed: false },
    ];

    const oct = computeBudgetState({
      accounts: baseAccounts,
      categories: baseCategories,
      transactions,
      assignments,
      viewedMonth: "2026-10",
    });

    expect(oct.categoriesById["cat_groceries"]?.activity).toBe(M(-100));
    expect(oct.categoriesById["cat_groceries"]?.available).toBe(M(100));
    expect(oct.readyToAssign).toBe(M(300));
  });

  it("FR-092: computes exact CC breakdown (prior + spending + interest + payments = current) and CC payments history", () => {
    const transactions: EngineTransaction[] = [
      {
        id: "tx_chk_in",
        accountId: "checking",
        date: "2026-09-01",
        categoryId: "cat_rta",
        amountMilliunits: M(2000),
        cleared: "cleared",
        isSplit: false,
        transferTransactionId: null,
      },
      // Prior balance in Sep: -$200 on Visa
      {
        id: "tx_visa_sep",
        accountId: "visa",
        date: "2026-09-15",
        categoryId: "cat_groceries",
        amountMilliunits: M(-200),
        cleared: "cleared",
        isSplit: false,
        transferTransactionId: null,
      },
      // Oct spending: -$80 groceries
      {
        id: "tx_visa_oct_spend",
        accountId: "visa",
        date: "2026-10-05",
        categoryId: "cat_groceries",
        amountMilliunits: M(-80),
        cleared: "cleared",
        isSplit: false,
        transferTransactionId: null,
      },
      // Oct interest charge: -$15
      {
        id: "tx_visa_oct_int",
        accountId: "visa",
        date: "2026-10-15",
        categoryId: "cat_dining",
        isInterestCharge: true,
        amountMilliunits: M(-15),
        cleared: "cleared",
        isSplit: false,
        transferTransactionId: null,
      },
      // Oct payment: $100 from Checking -> Visa
      {
        id: "tx_pay_out",
        accountId: "checking",
        date: "2026-10-20",
        categoryId: null,
        amountMilliunits: M(-100),
        cleared: "cleared",
        isSplit: false,
        transferTransactionId: "tx_pay_in",
      },
      {
        id: "tx_pay_in",
        accountId: "visa",
        date: "2026-10-20",
        categoryId: null,
        amountMilliunits: M(100),
        cleared: "cleared",
        isSplit: false,
        transferTransactionId: "tx_pay_out",
      },
    ];

    const assignments: EngineMonthAssignment[] = [
      { categoryId: "cat_groceries", monthKey: "2026-09", assignedMilliunits: M(200), targetSnoozed: false },
      { categoryId: "cat_groceries", monthKey: "2026-10", assignedMilliunits: M(80), targetSnoozed: false },
    ];

    const oct = computeBudgetState({
      accounts: baseAccounts,
      categories: baseCategories,
      transactions,
      assignments,
      viewedMonth: "2026-10",
    });

    const br = oct.ccBreakdownsByAccountId["visa"];
    expect(br).toBeDefined();
    expect(br?.priorBalance).toBe(M(-200));
    expect(br?.spendingOutflows).toBe(M(-80));
    expect(br?.interestCharges).toBe(M(-15));
    expect(br?.paymentsInflows).toBe(M(100));
    expect(br?.currentBalance).toBe(M(-195));
    // Accounting identity holds exactly
    expect(
      br!.priorBalance +
        br!.spendingOutflows +
        br!.interestCharges +
        br!.paymentsInflows,
    ).toBe(br!.currentBalance);
    expect(br?.paymentsFromCash).toBe(M(100));
    expect(oct.ccPaymentsByAccountAndMonth["visa"]?.["2026-10"]).toBe(M(100));
  });

  it("FR-132 & FR-136: tracks uncategorized spending, deducts cash deficit from next month RTA, excludes CC system adjustments, and records carryover history", () => {
    const transactions: EngineTransaction[] = [
      {
        id: "tx_inc",
        accountId: "checking",
        date: "2026-10-01",
        categoryId: "cat_rta",
        amountMilliunits: M(1000),
        cleared: "cleared",
        isSplit: false,
        transferTransactionId: null,
      },
      // Credit card Starting Balance with categoryId: null must NOT count as uncategorized
      {
        id: "tx_cc_start",
        accountId: "visa",
        date: "2026-10-01",
        categoryId: null,
        amountMilliunits: M(-250),
        cleared: "cleared",
        isSplit: false,
        transferTransactionId: null,
        isSystemBalanceAdjustment: true,
      },
      // Uncategorized cash expense (-$45) + uncategorized CC expense (-$20)
      {
        id: "tx_uncat_cash",
        accountId: "checking",
        date: "2026-10-10",
        categoryId: null,
        amountMilliunits: M(-45),
        cleared: "cleared",
        isSplit: false,
        transferTransactionId: null,
      },
      {
        id: "tx_uncat_cc",
        accountId: "visa",
        date: "2026-10-12",
        categoryId: null,
        amountMilliunits: M(-20),
        cleared: "cleared",
        isSplit: false,
        transferTransactionId: null,
      },
    ];
    const assignments: EngineMonthAssignment[] = [
      { categoryId: "cat_groceries", monthKey: "2026-10", assignedMilliunits: M(200), targetSnoozed: false },
    ];

    const oct = computeBudgetState({
      accounts: baseAccounts,
      categories: baseCategories,
      transactions,
      assignments,
      viewedMonth: "2026-10",
    });

    expect(oct.uncategorized.count).toBe(2);
    expect(oct.uncategorized.cashActivity).toBe(M(-45));
    expect(oct.uncategorized.creditActivity).toBe(M(-20));
    expect(oct.uncategorized.activity).toBe(M(-65));
    expect(oct.uncategorized.available).toBe(M(-65));
    expect(oct.uncategorized.cashOverspent).toBe(M(-45));
    expect(oct.uncategorized.creditOverspent).toBe(M(-20));

    // Next month: uncategorized cash overspending (-$45) reduces RTA from $800 -> $755
    const nov = computeBudgetState({
      accounts: baseAccounts,
      categories: baseCategories,
      transactions,
      assignments,
      viewedMonth: "2026-11",
    });
    expect(nov.uncategorized.count).toBe(0);
    expect(nov.rtaBreakdown.cashOverspendingInPreviousMonth).toBe(M(-45));
    expect(nov.readyToAssign).toBe(M(755));
    // FR-136: carryover history recorded per month
    expect(nov.carryoverByCategoryAndMonth["cat_groceries"]?.["2026-10"]).toBe(0n);
    expect(nov.carryoverByCategoryAndMonth["cat_groceries"]?.["2026-11"]).toBe(M(200));
  });

  it("FR-117: detects Stealing from the Future when current-month cash overspending pushes future RTA below 0 while current RTA stays 0", () => {
    const transactions: EngineTransaction[] = [
      {
        id: "tx_in",
        accountId: "checking",
        date: "2026-10-01",
        categoryId: "cat_rta",
        amountMilliunits: M(1000),
        cleared: "cleared",
        isSplit: false,
        transferTransactionId: null,
      },
      // Overspend Groceries by $120 in cash (assigned $200, spent $320)
      {
        id: "tx_over",
        accountId: "checking",
        date: "2026-10-15",
        categoryId: "cat_groceries",
        amountMilliunits: M(-320),
        cleared: "cleared",
        isSplit: false,
        transferTransactionId: null,
      },
    ];
    const assignments: EngineMonthAssignment[] = [
      { categoryId: "cat_groceries", monthKey: "2026-10", assignedMilliunits: M(200), targetSnoozed: false },
      { categoryId: "cat_dining", monthKey: "2026-10", assignedMilliunits: M(300), targetSnoozed: false },
      // Remaining $500 fully assigned in Nov 2026
      { categoryId: "cat_groceries", monthKey: "2026-11", assignedMilliunits: M(500), targetSnoozed: false },
    ];

    const oct = computeBudgetState({
      accounts: baseAccounts,
      categories: baseCategories,
      transactions,
      assignments,
      viewedMonth: "2026-10",
    });

    // Current month RTA deceptively looks like $0.00!
    expect(oct.readyToAssign).toBe(0n);
    // FR-117 catches the -$120 stolen from 2026-11
    expect(oct.stealingFromFuture).not.toBeNull();
    expect(oct.stealingFromFuture?.stealingAmount).toBe(M(120));
    expect(oct.stealingFromFuture?.firstNegativeMonth).toBe("2026-11");
    expect(oct.stealingFromFuture?.worstNegativeMonth).toBe("2026-11");
    expect(oct.stealingFromFuture?.worstNegativeRta).toBe(M(-120));
    expect(oct.stealingFromFuture?.affectedMonthCount).toBe(1);

    // Covering the $120 overspending from Dining in Oct clears the alert
    const coveredAssignments: EngineMonthAssignment[] = [
      { categoryId: "cat_groceries", monthKey: "2026-10", assignedMilliunits: M(320), targetSnoozed: false },
      { categoryId: "cat_dining", monthKey: "2026-10", assignedMilliunits: M(180), targetSnoozed: false },
      { categoryId: "cat_groceries", monthKey: "2026-11", assignedMilliunits: M(500), targetSnoozed: false },
    ];
    const octFixed = computeBudgetState({
      accounts: baseAccounts,
      categories: baseCategories,
      transactions,
      assignments: coveredAssignments,
      viewedMonth: "2026-10",
    });
    expect(octFixed.readyToAssign).toBe(0n);
    expect(octFixed.stealingFromFuture).toBeNull();
  });
});
