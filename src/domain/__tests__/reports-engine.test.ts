import { describe, expect, it } from "vitest";
import {
  computeIncomeVsExpense,
  computeNetWorth,
  computeReportDrilldown,
  computeSpendingBreakdown,
  computeSpendingTrends,
  toCsv,
  type ReportAccount,
  type ReportCategory,
  type ReportCategoryGroup,
  type ReportPayee,
  type ReportTransaction,
} from "../reports-engine";

const M = (n: number) => BigInt(n * 1000);

const accounts: ReportAccount[] = [
  { id: "chk", name: "Checking", accountGroup: "cash", closed: false },
  { id: "cc", name: "Visa", accountGroup: "credit", closed: false },
];

const groups: ReportCategoryGroup[] = [
  { id: "g_sys", name: "Internal", isSystem: true },
  { id: "g_living", name: "Living", isSystem: false },
];

const categories: ReportCategory[] = [
  { id: "c_rta", groupId: "g_sys", name: "Inflow: Ready to Assign", isCreditCardPayment: false, systemType: "rta_inflow" },
  { id: "c_food", groupId: "g_living", name: "Food", isCreditCardPayment: false, systemType: null },
  { id: "c_rent", groupId: "g_living", name: "Rent", isCreditCardPayment: false, systemType: null },
  { id: "c_reimb", groupId: "g_living", name: "Reimbursements", isCreditCardPayment: false, systemType: null },
];

const payees: ReportPayee[] = [
  { id: "p_emp", name: "Employer", isTransferPayee: false },
  { id: "p_mkt", name: "Market", isTransferPayee: false },
  { id: "p_ll", name: "Landlord", isTransferPayee: false },
];

const txs: ReportTransaction[] = [
  { id: "1", accountId: "chk", date: "2026-10-01", payeeId: "p_emp", categoryId: "c_rta", memo: "", amountMilliunits: M(3000), isSplit: false, transferTransactionId: null },
  { id: "2", accountId: "chk", date: "2026-10-02", payeeId: "p_ll", categoryId: "c_rent", memo: "", amountMilliunits: M(-1200), isSplit: false, transferTransactionId: null },
  { id: "3", accountId: "cc", date: "2026-10-05", payeeId: "p_mkt", categoryId: "c_food", memo: "", amountMilliunits: M(-300), isSplit: false, transferTransactionId: null },
  { id: "4", accountId: "chk", date: "2026-10-10", payeeId: "p_emp", categoryId: "c_reimb", memo: "", amountMilliunits: M(75), isSplit: false, transferTransactionId: null },
  { id: "5", accountId: "chk", date: "2026-11-01", payeeId: "p_emp", categoryId: "c_rta", memo: "", amountMilliunits: M(3000), isSplit: false, transferTransactionId: null },
  { id: "6", accountId: "chk", date: "2026-11-02", payeeId: "p_ll", categoryId: "c_rent", memo: "", amountMilliunits: M(-1200), isSplit: false, transferTransactionId: null },
];

describe("reports engine (FR-079, FR-080, FR-082, FR-083)", () => {
  it("computes Spending Breakdown with Positive Inflow Categories and KPIs", () => {
    const res = computeSpendingBreakdown({
      transactions: txs,
      categories,
      categoryGroups: groups,
      payees,
      filter: { startDate: "2026-10-01", endDate: "2026-10-31" },
    });

    expect(res.totalSpending).toBe(M(1500));
    expect(res.byCategory.map((r) => r.name)).toEqual(["Rent", "Food"]);
    expect(res.byCategory[0]?.percentage).toBe(80);
    expect(res.positiveInflowCategories).toHaveLength(1);
    expect(res.positiveInflowCategories[0]?.totalMilliunits).toBe(M(75));
    expect(res.largestOutflow?.amount).toBe(M(1200));
  });

  it("computes Net Worth across months with assets, debts, and change", () => {
    const res = computeNetWorth({
      accounts,
      transactions: txs,
      startMonth: "2026-10",
      endMonth: "2026-11",
    });

    // Oct: chk = +1875, cc = -300 -> Assets 1875, Debts 300, NW = 1575
    expect(res.months[0]?.assets).toBe(M(1875));
    expect(res.months[0]?.debts).toBe(M(300));
    expect(res.months[0]?.netWorth).toBe(M(1575));
    // Nov: chk = +3675, cc = -300 -> NW = 3375, change = +1800
    expect(res.currentNetWorth).toBe(M(3375));
    expect(res.changeInNetWorth).toBe(M(1800));
  });

  it("computes Income v Expense P&L matrix and exports CSV", () => {
    const res = computeIncomeVsExpense({
      transactions: txs,
      categories,
      categoryGroups: groups,
      payees,
      startMonth: "2026-10",
      endMonth: "2026-11",
    });

    expect(res.totalIncome.total).toBe(M(6000));
    expect(res.totalExpense.total).toBe(M(-2625)); // -1200 -300 +75 -1200
    expect(res.netIncome.total).toBe(M(3375));
    expect(res.netIncome.average).toBe(M(1687.5));

    const csv = toCsv(["Name", "Total"], [["Employer, Inc.", "6000.00"]]);
    expect(csv).toBe('Name,Total\r\n"Employer, Inc.",6000.00\r\n');
  });

  it("FR-107 & FR-108: computes stacked Spending Trends by group and exact Drilldown rows", () => {
    const trends = computeSpendingTrends({
      transactions: txs,
      categories,
      categoryGroups: groups,
      startMonth: "2026-10",
      endMonth: "2026-11",
    });

    expect(trends.groups).toEqual([{ id: "g_living", name: "Living" }]);
    // Oct net spending across Living group: 1200 + 300 - 75 = 1425
    expect(trends.months[0]?.totalSpending).toBe(M(1425));
    expect(trends.months[0]?.byGroup["g_living"]).toBe(M(1425));

    const drillExpense = computeReportDrilldown({
      accounts,
      categories,
      payees,
      transactions: txs,
      startDate: "2026-10-01",
      endDate: "2026-10-31",
      filterCategoryId: "c_food",
      kind: "expense",
    });
    expect(drillExpense.rows).toHaveLength(1);
    expect(drillExpense.rows[0]?.payeeName).toBe("Market");
    expect(drillExpense.totalMilliunits).toBe(M(-300));

    const drillIncome = computeReportDrilldown({
      accounts,
      categories,
      payees,
      transactions: txs,
      startDate: "2026-10-01",
      endDate: "2026-11-30",
      filterPayeeId: "p_emp",
      kind: "income",
    });
    expect(drillIncome.rows).toHaveLength(2);
    expect(drillIncome.totalMilliunits).toBe(M(6000));
  });

  it("FR-141: explicit empty accountIds/categoryIds ([]) returns zeroed/empty reports", () => {
    const emptySpend = computeSpendingBreakdown({
      transactions: txs,
      categories,
      categoryGroups: groups,
      payees,
      filter: {
        startDate: "2026-10-01",
        endDate: "2026-11-30",
        accountIds: [],
      },
    });
    expect(emptySpend.totalSpending).toBe(0n);
    expect(emptySpend.byCategory).toHaveLength(0);

    const emptyCats = computeSpendingBreakdown({
      transactions: txs,
      categories,
      categoryGroups: groups,
      payees,
      filter: {
        startDate: "2026-10-01",
        endDate: "2026-11-30",
        categoryIds: [],
      },
    });
    expect(emptyCats.totalSpending).toBe(0n);

    const emptyNw = computeNetWorth({
      accounts,
      transactions: txs,
      startMonth: "2026-10",
      endMonth: "2026-11",
      accountIds: [],
    });
    expect(emptyNw.currentNetWorth).toBe(0n);
    expect(emptyNw.currentAssets).toBe(0n);
    expect(emptyNw.currentDebts).toBe(0n);
  });
});
