import { eq } from "drizzle-orm";
import { db } from "@/db";
import {
  accounts,
  categories,
  categoryGroups,
  payees,
  subTransactions,
  transactions,
} from "@/db/schema";
import {
  computeAgeOfMoney,
  computeIncomeVsExpense,
  computeNetWorth,
  computeReportDrilldown,
  computeSpendingBreakdown,
  computeSpendingTrends,
  type ReportSubTransaction,
  type ReportTransaction,
} from "@/domain/reports-engine";
import { currentMonthKey, dateToMonthKey, todayIsoDate } from "@/domain/formatting";

async function loadReportDataset(planId: string) {
  const [accRows, grpRows, catRows, payeeRows, txRows, subRows] =
    await Promise.all([
      db.select().from(accounts).where(eq(accounts.planId, planId)),
      db.select().from(categoryGroups).where(eq(categoryGroups.planId, planId)),
      db.select().from(categories).where(eq(categories.planId, planId)),
      db.select().from(payees).where(eq(payees.planId, planId)),
      db.select().from(transactions).where(eq(transactions.planId, planId)),
      db
        .select()
        .from(subTransactions)
        .where(eq(subTransactions.planId, planId)),
    ]);

  const subsByTx = new Map<string, ReportSubTransaction[]>();
  for (const s of subRows) {
    const arr = subsByTx.get(s.transactionId) ?? [];
    arr.push({
      id: s.id,
      transactionId: s.transactionId,
      categoryId: s.categoryId,
      payeeId: s.payeeId,
      memo: s.memo,
      amountMilliunits: s.amountMilliunits,
      transferTransactionId: s.transferTransactionId,
    });
    subsByTx.set(s.transactionId, arr);
  }

  const reportTxs: ReportTransaction[] = txRows.map((t) => ({
    id: t.id,
    accountId: t.accountId,
    date: t.date,
    payeeId: t.payeeId,
    categoryId: t.categoryId,
    memo: t.memo,
    amountMilliunits: t.amountMilliunits,
    isSplit: t.isSplit,
    transferTransactionId: t.transferTransactionId,
    subTransactions: subsByTx.get(t.id),
  }));

  return { accRows, grpRows, catRows, payeeRows, reportTxs };
}

function resolveAllDatesBounds(
  reportTxs: ReportTransaction[],
  accountIds?: string[],
): { startDate: string; endDate: string; startMonth: string; endMonth: string } {
  const accSet = accountIds ? new Set(accountIds) : null;
  let minDate: string | null = null;
  let maxDate: string | null = null;

  for (const t of reportTxs) {
    if (accSet && !accSet.has(t.accountId)) continue;
    if (!minDate || t.date < minDate) minDate = t.date;
    if (!maxDate || t.date > maxDate) maxDate = t.date;
  }

  const curMonth = currentMonthKey();
  const today = todayIsoDate();
  const startDate = minDate ?? `${curMonth}-01`;
  const endDate = maxDate && maxDate > today ? maxDate : today;
  const startMonth = dateToMonthKey(startDate);
  const endMonth =
    maxDate && dateToMonthKey(maxDate) > curMonth
      ? dateToMonthKey(maxDate)
      : curMonth;
  return { startDate, endDate, startMonth, endMonth };
}

export async function getSpendingBreakdownReport(
  planId: string,
  params: {
    startDate: string;
    endDate: string;
    allDates?: boolean;
    accountIds?: string[];
    categoryIds?: string[];
  },
) {
  const { grpRows, catRows, payeeRows, reportTxs } =
    await loadReportDataset(planId);
  const bounds = params.allDates
    ? resolveAllDatesBounds(reportTxs, params.accountIds)
    : { startDate: params.startDate, endDate: params.endDate };

  const res = computeSpendingBreakdown({
    transactions: reportTxs,
    categories: catRows,
    categoryGroups: grpRows,
    payees: payeeRows,
    filter: {
      startDate: bounds.startDate,
      endDate: bounds.endDate,
      accountIds: params.accountIds,
      categoryIds: params.categoryIds,
    },
  });

  return {
    resolvedStartDate: bounds.startDate,
    resolvedEndDate: bounds.endDate,
    totalSpending: res.totalSpending.toString(),
    averageMonthlySpending: res.averageMonthlySpending.toString(),
    averageDailySpending: res.averageDailySpending.toString(),
    mostFrequentCategory: res.mostFrequentCategory,
    largestOutflow: res.largestOutflow
      ? {
          ...res.largestOutflow,
          amount: res.largestOutflow.amount.toString(),
        }
      : null,
    byCategory: res.byCategory.map((r) => ({
      ...r,
      totalMilliunits: r.totalMilliunits.toString(),
    })),
    byGroup: res.byGroup.map((r) => ({
      ...r,
      totalMilliunits: r.totalMilliunits.toString(),
    })),
    positiveInflowCategories: res.positiveInflowCategories.map((r) => ({
      ...r,
      totalMilliunits: r.totalMilliunits.toString(),
    })),
  };
}

export async function getNetWorthReport(
  planId: string,
  params: {
    startMonth: string;
    endMonth: string;
    allDates?: boolean;
    accountIds?: string[];
  },
) {
  const { accRows, reportTxs } = await loadReportDataset(planId);
  const bounds = params.allDates
    ? resolveAllDatesBounds(reportTxs, params.accountIds)
    : { startMonth: params.startMonth, endMonth: params.endMonth };

  const res = computeNetWorth({
    accounts: accRows,
    transactions: reportTxs,
    startMonth: bounds.startMonth,
    endMonth: bounds.endMonth,
    accountIds: params.accountIds,
  });

  return {
    resolvedStartMonth: bounds.startMonth,
    resolvedEndMonth: bounds.endMonth,
    currentNetWorth: res.currentNetWorth.toString(),
    currentAssets: res.currentAssets.toString(),
    currentDebts: res.currentDebts.toString(),
    changeInNetWorth: res.changeInNetWorth.toString(),
    changeInNetWorthPct: res.changeInNetWorthPct,
    months: res.months.map((m) => ({
      monthKey: m.monthKey,
      assets: m.assets.toString(),
      debts: m.debts.toString(),
      netWorth: m.netWorth.toString(),
      monthlyChange: m.monthlyChange.toString(),
      monthlyChangePct: m.monthlyChangePct,
    })),
  };
}

export async function getIncomeVsExpenseReport(
  planId: string,
  params: {
    startMonth: string;
    endMonth: string;
    allDates?: boolean;
    accountIds?: string[];
    categoryIds?: string[];
  },
) {
  const { grpRows, catRows, payeeRows, reportTxs } =
    await loadReportDataset(planId);
  const bounds = params.allDates
    ? resolveAllDatesBounds(reportTxs, params.accountIds)
    : { startMonth: params.startMonth, endMonth: params.endMonth };

  const res = computeIncomeVsExpense({
    transactions: reportTxs,
    categories: catRows,
    categoryGroups: grpRows,
    payees: payeeRows,
    startMonth: bounds.startMonth,
    endMonth: bounds.endMonth,
    accountIds: params.accountIds,
    categoryIds: params.categoryIds,
  });

  const serializeRow = (r: typeof res.totalIncome) => ({
    id: r.id,
    name: r.name,
    byMonth: Object.fromEntries(
      Object.entries(r.byMonth).map(([k, v]) => [k, v.toString()]),
    ),
    average: r.average.toString(),
    total: r.total.toString(),
  });

  return {
    resolvedStartMonth: bounds.startMonth,
    resolvedEndMonth: bounds.endMonth,
    months: res.months,
    incomeRows: res.incomeRows.map(serializeRow),
    totalIncome: serializeRow(res.totalIncome),
    expenseGroups: res.expenseGroups.map((g) => ({
      ...serializeRow(g),
      categories: g.categories.map(serializeRow),
    })),
    totalExpense: serializeRow(res.totalExpense),
    netIncome: serializeRow(res.netIncome),
  };
}

export async function getSpendingTrendsReport(
  planId: string,
  params: {
    startMonth: string;
    endMonth: string;
    allDates?: boolean;
    accountIds?: string[];
    categoryIds?: string[];
  },
) {
  const { grpRows, catRows, reportTxs } = await loadReportDataset(planId);
  const bounds = params.allDates
    ? resolveAllDatesBounds(reportTxs, params.accountIds)
    : { startMonth: params.startMonth, endMonth: params.endMonth };

  const res = computeSpendingTrends({
    transactions: reportTxs,
    categories: catRows,
    categoryGroups: grpRows,
    startMonth: bounds.startMonth,
    endMonth: bounds.endMonth,
    accountIds: params.accountIds,
    categoryIds: params.categoryIds,
  });

  return {
    resolvedStartMonth: bounds.startMonth,
    resolvedEndMonth: bounds.endMonth,
    totalSpending: res.totalSpending.toString(),
    averageMonthlySpending: res.averageMonthlySpending.toString(),
    groups: res.groups,
    months: res.months.map((m) => ({
      monthKey: m.monthKey,
      totalSpending: m.totalSpending.toString(),
      deltaFromAverage: m.deltaFromAverage.toString(),
      deltaPct: m.deltaPct,
      byGroup: Object.fromEntries(
        Object.entries(m.byGroup).map(([gid, val]) => [gid, val.toString()]),
      ),
    })),
  };
}

export async function getReportDrilldown(
  planId: string,
  params: {
    startDate?: string;
    endDate?: string;
    allDates?: boolean;
    accountIds?: string[];
    categoryIds?: string[];
    filterCategoryId?: string;
    filterGroupId?: string;
    filterPayeeId?: string;
    kind: "expense" | "income" | "all";
  },
) {
  const { accRows, catRows, payeeRows, reportTxs } =
    await loadReportDataset(planId);
  const bounds = params.allDates
    ? resolveAllDatesBounds(reportTxs, params.accountIds)
    : {
        startDate: params.startDate ?? `${currentMonthKey()}-01`,
        endDate: params.endDate ?? todayIsoDate(),
      };

  const res = computeReportDrilldown({
    accounts: accRows,
    categories: catRows,
    payees: payeeRows,
    transactions: reportTxs,
    startDate: bounds.startDate,
    endDate: bounds.endDate,
    accountIds: params.accountIds,
    categoryIds: params.categoryIds,
    filterCategoryId: params.filterCategoryId,
    filterGroupId: params.filterGroupId,
    filterPayeeId: params.filterPayeeId,
    kind: params.kind,
  });

  return {
    startDate: bounds.startDate,
    endDate: bounds.endDate,
    totalMilliunits: res.totalMilliunits.toString(),
    rows: res.rows.map((r) => ({
      ...r,
      amountMilliunits: r.amountMilliunits.toString(),
    })),
  };
}

export async function getAgeOfMoneyReport(
  planId: string,
  params: {
    endMonth: string;
    rangeMonths: 6 | 12 | 24;
  },
) {
  const { accRows, reportTxs } = await loadReportDataset(planId);
  return computeAgeOfMoney({
    accounts: accRows,
    transactions: reportTxs,
    endMonth: params.endMonth,
    rangeMonths: params.rangeMonths,
  });
}
