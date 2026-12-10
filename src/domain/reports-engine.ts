import {
  addMonths,
  dateToMonthKey,
  getMonthSequence,
  parseMonthKey,
} from "./formatting";
import { absBigInt, maxBigInt } from "./milliunits";
import { isOnBudgetAccount, type AccountGroup } from "./budget-engine";

export interface ReportAccount {
  id: string;
  name: string;
  accountGroup: AccountGroup;
  closed: boolean;
}

export interface ReportCategoryGroup {
  id: string;
  name: string;
  isSystem: boolean;
}

export interface ReportCategory {
  id: string;
  groupId: string;
  name: string;
  isCreditCardPayment: boolean;
  systemType: "rta_inflow" | null;
}

export interface ReportPayee {
  id: string;
  name: string;
  isTransferPayee: boolean;
}

export interface ReportSubTransaction {
  id: string;
  transactionId: string;
  categoryId: string | null;
  payeeId: string | null;
  memo: string;
  amountMilliunits: bigint;
  transferTransactionId: string | null;
}

export interface ReportTransaction {
  id: string;
  accountId: string;
  date: string; // YYYY-MM-DD
  payeeId: string | null;
  categoryId: string | null;
  memo: string;
  amountMilliunits: bigint;
  isSplit: boolean;
  transferTransactionId: string | null;
  subTransactions?: ReportSubTransaction[];
}

export interface ReportFilter {
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  accountIds?: string[];
  categoryIds?: string[];
}

export interface SpendingBreakdownRow {
  id: string;
  name: string;
  groupId?: string;
  groupName?: string;
  totalMilliunits: bigint;
  percentage: number;
  transactionCount: number;
}

export interface SpendingBreakdownResult {
  totalSpending: bigint;
  averageMonthlySpending: bigint;
  averageDailySpending: bigint;
  mostFrequentCategory: { name: string; count: number } | null;
  largestOutflow: {
    amount: bigint;
    payeeName: string;
    categoryName: string;
    date: string;
  } | null;
  byCategory: SpendingBreakdownRow[];
  byGroup: SpendingBreakdownRow[];
  positiveInflowCategories: SpendingBreakdownRow[];
}

function daysBetweenInclusive(startDate: string, endDate: string): number {
  const s = new Date(`${startDate}T00:00:00Z`).getTime();
  const e = new Date(`${endDate}T00:00:00Z`).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return 1;
  return Math.floor((e - s) / (1000 * 60 * 60 * 24)) + 1;
}

function daysDiff(laterIso: string, earlierIso: string): number {
  const a = new Date(`${laterIso}T00:00:00Z`).getTime();
  const b = new Date(`${earlierIso}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.floor((a - b) / (1000 * 60 * 60 * 24)));
}

/**
 * Spending Breakdown Report (FR-080).
 */
export function computeSpendingBreakdown(params: {
  transactions: ReportTransaction[];
  categories: ReportCategory[];
  categoryGroups: ReportCategoryGroup[];
  payees: ReportPayee[];
  filter: ReportFilter;
}): SpendingBreakdownResult {
  const { transactions, categories, categoryGroups, payees, filter } = params;
  const catById = new Map(categories.map((c) => [c.id, c]));
  const groupById = new Map(categoryGroups.map((g) => [g.id, g]));
  const payeeById = new Map(payees.map((p) => [p.id, p]));
  const accountSet = filter.accountIds ? new Set(filter.accountIds) : null;
  const categorySet = filter.categoryIds ? new Set(filter.categoryIds) : null;

  const netByCat = new Map<string, bigint>();
  const countByCat = new Map<string, number>();
  let largestOutflow: SpendingBreakdownResult["largestOutflow"] = null;

  const processLeaf = (
    date: string,
    payeeId: string | null,
    categoryId: string | null,
    amount: bigint,
    isTransfer: boolean,
  ) => {
    if (isTransfer && !categoryId) return;
    if (!categoryId) return;
    const cat = catById.get(categoryId);
    if (!cat || cat.systemType === "rta_inflow" || cat.isCreditCardPayment) return;
    if (categorySet && !categorySet.has(categoryId)) return;

    netByCat.set(categoryId, (netByCat.get(categoryId) ?? 0n) + amount);
    countByCat.set(categoryId, (countByCat.get(categoryId) ?? 0) + 1);

    if (amount < 0n) {
      const outflowAbs = absBigInt(amount);
      if (!largestOutflow || outflowAbs > largestOutflow.amount) {
        largestOutflow = {
          amount: outflowAbs,
          payeeName: (payeeId ? payeeById.get(payeeId)?.name : undefined) ?? "Unknown",
          categoryName: cat.name,
          date,
        };
      }
    }
  };

  for (const tx of transactions) {
    if (tx.date < filter.startDate || tx.date > filter.endDate) continue;
    if (accountSet && !accountSet.has(tx.accountId)) continue;

    if (tx.isSplit && tx.subTransactions && tx.subTransactions.length > 0) {
      for (const sub of tx.subTransactions) {
        processLeaf(
          tx.date,
          sub.payeeId ?? tx.payeeId,
          sub.categoryId,
          sub.amountMilliunits,
          Boolean(sub.transferTransactionId),
        );
      }
    } else {
      processLeaf(
        tx.date,
        tx.payeeId,
        tx.categoryId,
        tx.amountMilliunits,
        Boolean(tx.transferTransactionId),
      );
    }
  }

  const spendingCats: Array<{
    id: string;
    name: string;
    groupId: string;
    groupName: string;
    total: bigint;
    count: number;
  }> = [];
  const positiveCats: SpendingBreakdownRow[] = [];

  let totalSpending = 0n;
  for (const [catId, net] of netByCat.entries()) {
    const cat = catById.get(catId)!;
    const grp = groupById.get(cat.groupId);
    const count = countByCat.get(catId) ?? 0;
    if (net < 0n) {
      const spent = absBigInt(net);
      totalSpending += spent;
      spendingCats.push({
        id: cat.id,
        name: cat.name,
        groupId: cat.groupId,
        groupName: grp?.name ?? "Uncategorized",
        total: spent,
        count,
      });
    } else if (net > 0n) {
      positiveCats.push({
        id: cat.id,
        name: cat.name,
        groupId: cat.groupId,
        groupName: grp?.name ?? "Uncategorized",
        totalMilliunits: net,
        percentage: 0,
        transactionCount: count,
      });
    }
  }

  spendingCats.sort((a, b) => (b.total > a.total ? 1 : b.total < a.total ? -1 : 0));
  positiveCats.sort((a, b) =>
    b.totalMilliunits > a.totalMilliunits
      ? 1
      : b.totalMilliunits < a.totalMilliunits
        ? -1
        : 0,
  );

  const byCategory: SpendingBreakdownRow[] = spendingCats.map((c) => ({
    id: c.id,
    name: c.name,
    groupId: c.groupId,
    groupName: c.groupName,
    totalMilliunits: c.total,
    percentage:
      totalSpending > 0n
        ? Number((c.total * 10000n) / totalSpending) / 100
        : 0,
    transactionCount: c.count,
  }));

  const groupTotals = new Map<
    string,
    { id: string; name: string; total: bigint; count: number }
  >();
  for (const c of spendingCats) {
    const existing = groupTotals.get(c.groupId) ?? {
      id: c.groupId,
      name: c.groupName,
      total: 0n,
      count: 0,
    };
    existing.total += c.total;
    existing.count += c.count;
    groupTotals.set(c.groupId, existing);
  }
  const byGroup: SpendingBreakdownRow[] = Array.from(groupTotals.values())
    .sort((a, b) => (b.total > a.total ? 1 : b.total < a.total ? -1 : 0))
    .map((g) => ({
      id: g.id,
      name: g.name,
      totalMilliunits: g.total,
      percentage:
        totalSpending > 0n
          ? Number((g.total * 10000n) / totalSpending) / 100
          : 0,
      transactionCount: g.count,
    }));

  let mostFrequentCategory: { name: string; count: number } | null = null;
  for (const c of spendingCats) {
    if (!mostFrequentCategory || c.count > mostFrequentCategory.count) {
      mostFrequentCategory = { name: c.name, count: c.count };
    }
  }

  const monthsCount = Math.max(
    1,
    getMonthSequence(
      dateToMonthKey(filter.startDate),
      dateToMonthKey(filter.endDate),
    ).length,
  );
  const daysCount = daysBetweenInclusive(filter.startDate, filter.endDate);

  return {
    totalSpending,
    averageMonthlySpending: totalSpending / BigInt(monthsCount),
    averageDailySpending: totalSpending / BigInt(daysCount),
    mostFrequentCategory,
    largestOutflow,
    byCategory,
    byGroup,
    positiveInflowCategories: positiveCats,
  };
}

export interface SpendingTrendMonth {
  monthKey: string;
  totalSpending: bigint;
  deltaFromAverage: bigint;
  deltaPct: number | null;
  byGroup: Record<string, bigint>;
}

export interface SpendingTrendsResult {
  totalSpending: bigint;
  averageMonthlySpending: bigint;
  groups: Array<{ id: string; name: string }>;
  months: SpendingTrendMonth[];
}

/**
 * Spending Trends Report (FR-081, FR-109): monthly spending bars, stacked-by-group breakdown & comparison to average.
 */
export function computeSpendingTrends(params: {
  transactions: ReportTransaction[];
  categories: ReportCategory[];
  categoryGroups?: ReportCategoryGroup[];
  startMonth: string;
  endMonth: string;
  accountIds?: string[];
  categoryIds?: string[];
}): SpendingTrendsResult {
  const {
    transactions,
    categories,
    categoryGroups = [],
    startMonth,
    endMonth,
    accountIds,
    categoryIds,
  } = params;
  const months = getMonthSequence(startMonth, endMonth);
  const catById = new Map(categories.map((c) => [c.id, c]));
  const groupById = new Map(categoryGroups.map((g) => [g.id, g]));
  const accountSet = accountIds ? new Set(accountIds) : null;
  const categorySet = categoryIds ? new Set(categoryIds) : null;

  const netByMonth = new Map<string, bigint>();
  const netByMonthAndGroup = new Map<string, Map<string, bigint>>();
  const seenGroupIds = new Set<string>();
  for (const mk of months) {
    netByMonth.set(mk, 0n);
    netByMonthAndGroup.set(mk, new Map());
  }

  const processLeaf = (
    monthKey: string,
    categoryId: string | null,
    amount: bigint,
    isTransfer: boolean,
  ) => {
    if (isTransfer && !categoryId) return;
    if (!categoryId) return;
    const cat = catById.get(categoryId);
    if (!cat || cat.systemType === "rta_inflow" || cat.isCreditCardPayment) return;
    if (categorySet && !categorySet.has(categoryId)) return;
    // Outflows are negative; spending is -amount
    netByMonth.set(monthKey, (netByMonth.get(monthKey) ?? 0n) - amount);
    const gm = netByMonthAndGroup.get(monthKey);
    if (gm) {
      gm.set(cat.groupId, (gm.get(cat.groupId) ?? 0n) - amount);
      seenGroupIds.add(cat.groupId);
    }
  };

  for (const tx of transactions) {
    if (accountSet && !accountSet.has(tx.accountId)) continue;
    const mk = dateToMonthKey(tx.date);
    if (mk < startMonth || mk > endMonth) continue;

    if (tx.isSplit && tx.subTransactions && tx.subTransactions.length > 0) {
      for (const sub of tx.subTransactions) {
        processLeaf(
          mk,
          sub.categoryId,
          sub.amountMilliunits,
          Boolean(sub.transferTransactionId),
        );
      }
    } else {
      processLeaf(
        mk,
        tx.categoryId,
        tx.amountMilliunits,
        Boolean(tx.transferTransactionId),
      );
    }
  }

  const groups = Array.from(seenGroupIds)
    .map((gid) => ({
      id: gid,
      name: groupById.get(gid)?.name ?? "Other",
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  let totalSpending = 0n;
  const monthlyVals = months.map((mk) => {
    const val = maxBigInt(0n, netByMonth.get(mk) ?? 0n);
    totalSpending += val;
    const gm = netByMonthAndGroup.get(mk) ?? new Map<string, bigint>();
    const byGroup: Record<string, bigint> = {};
    for (const g of groups) {
      byGroup[g.id] = maxBigInt(0n, gm.get(g.id) ?? 0n);
    }
    return { monthKey: mk, totalSpending: val, byGroup };
  });

  const avg =
    months.length > 0 ? totalSpending / BigInt(months.length) : 0n;

  return {
    totalSpending,
    averageMonthlySpending: avg,
    groups,
    months: monthlyVals.map((m) => {
      const delta = m.totalSpending - avg;
      const deltaPct =
        avg > 0n ? Number((delta * 10000n) / avg) / 100 : null;
      return {
        monthKey: m.monthKey,
        totalSpending: m.totalSpending,
        deltaFromAverage: delta,
        deltaPct,
        byGroup: m.byGroup,
      };
    }),
  };
}

export interface ReportDrilldownRow {
  transactionId: string;
  accountId: string;
  accountName: string;
  date: string;
  payeeName: string | null;
  categoryName: string | null;
  memo: string;
  amountMilliunits: bigint;
}

export interface ReportDrilldownResult {
  rows: ReportDrilldownRow[];
  totalMilliunits: bigint;
}

/**
 * Extracts exact contributing transaction leaves for Reflect drill-down modals (FR-107),
 * matching Spending Breakdown, Spending Trends, and Income v Expense inclusion rules.
 */
export function computeReportDrilldown(params: {
  accounts: ReportAccount[];
  categories: ReportCategory[];
  payees: ReportPayee[];
  transactions: ReportTransaction[];
  startDate: string;
  endDate: string;
  accountIds?: string[];
  categoryIds?: string[];
  filterCategoryId?: string;
  filterGroupId?: string;
  filterPayeeId?: string; // "__unknown_payee__" matches null payee
  kind: "expense" | "income" | "all";
}): ReportDrilldownResult {
  const {
    accounts,
    categories,
    payees,
    transactions,
    startDate,
    endDate,
    accountIds,
    categoryIds,
    filterCategoryId,
    filterGroupId,
    filterPayeeId,
    kind,
  } = params;

  const accById = new Map(accounts.map((a) => [a.id, a]));
  const catById = new Map(categories.map((c) => [c.id, c]));
  const payeeById = new Map(payees.map((p) => [p.id, p]));
  const accountSet = accountIds ? new Set(accountIds) : null;
  const categorySet = categoryIds ? new Set(categoryIds) : null;

  const rows: ReportDrilldownRow[] = [];
  let totalMilliunits = 0n;

  const inspectLeaf = (
    tx: ReportTransaction,
    categoryId: string | null,
    payeeId: string | null,
    memo: string,
    amountMilliunits: bigint,
    isTransfer: boolean,
  ) => {
    if (isTransfer && !categoryId) return;
    if (!categoryId) return;
    const cat = catById.get(categoryId);
    if (!cat || cat.isCreditCardPayment) return;

    const isRta = cat.systemType === "rta_inflow";
    if (kind === "income") {
      if (!isRta) return;
      if (filterPayeeId) {
        const effPayeeKey = payeeId ?? "__unknown_payee__";
        if (effPayeeKey !== filterPayeeId) return;
      }
    } else if (kind === "expense") {
      if (isRta) return;
      if (categorySet && !categorySet.has(categoryId)) return;
      if (filterCategoryId && categoryId !== filterCategoryId) return;
      if (filterGroupId && cat.groupId !== filterGroupId) return;
    } else {
      if (!isRta && categorySet && !categorySet.has(categoryId)) return;
      if (filterCategoryId && categoryId !== filterCategoryId) return;
      if (filterGroupId && cat.groupId !== filterGroupId) return;
      if (filterPayeeId && (payeeId ?? "__unknown_payee__") !== filterPayeeId) return;
    }

    const acc = accById.get(tx.accountId);
    const payee = payeeId ? payeeById.get(payeeId) : undefined;
    rows.push({
      transactionId: tx.id,
      accountId: tx.accountId,
      accountName: acc?.name ?? "",
      date: tx.date,
      payeeName: payee?.name ?? null,
      categoryName: cat.name,
      memo,
      amountMilliunits,
    });
    totalMilliunits += amountMilliunits;
  };

  for (const tx of transactions) {
    if (accountSet && !accountSet.has(tx.accountId)) continue;
    if (tx.date < startDate || tx.date > endDate) continue;

    if (tx.isSplit && tx.subTransactions && tx.subTransactions.length > 0) {
      for (const sub of tx.subTransactions) {
        inspectLeaf(
          tx,
          sub.categoryId,
          sub.payeeId ?? tx.payeeId,
          sub.memo || tx.memo,
          sub.amountMilliunits,
          Boolean(sub.transferTransactionId),
        );
      }
    } else {
      inspectLeaf(
        tx,
        tx.categoryId,
        tx.payeeId,
        tx.memo,
        tx.amountMilliunits,
        Boolean(tx.transferTransactionId),
      );
    }
  }

  rows.sort((a, b) => b.date.localeCompare(a.date));
  return { rows, totalMilliunits };
}

export interface NetWorthMonthPoint {
  monthKey: string;
  assets: bigint;
  debts: bigint;
  netWorth: bigint;
  monthlyChange: bigint;
  monthlyChangePct: number | null;
}

export interface NetWorthResult {
  currentNetWorth: bigint;
  currentAssets: bigint;
  currentDebts: bigint;
  changeInNetWorth: bigint;
  changeInNetWorthPct: number | null;
  months: NetWorthMonthPoint[];
}

/**
 * Net Worth Report (FR-082).
 */
export function computeNetWorth(params: {
  accounts: ReportAccount[];
  transactions: ReportTransaction[];
  startMonth: string;
  endMonth: string;
  accountIds?: string[];
}): NetWorthResult {
  const { accounts, transactions, startMonth, endMonth, accountIds } = params;
  const accountSet = accountIds ? new Set(accountIds) : null;
  const selectedAccounts = accounts.filter(
    (a) => !accountSet || accountSet.has(a.id),
  );
  const selectedIds = new Set(selectedAccounts.map((a) => a.id));

  const months = getMonthSequence(startMonth, endMonth);
  const runningBalanceByAcc = new Map<string, bigint>();
  const deltaByMonthAndAcc = new Map<string, Map<string, bigint>>();

  for (const tx of transactions) {
    if (!selectedIds.has(tx.accountId)) continue;
    const mk = dateToMonthKey(tx.date);
    if (mk < startMonth) {
      runningBalanceByAcc.set(
        tx.accountId,
        (runningBalanceByAcc.get(tx.accountId) ?? 0n) + tx.amountMilliunits,
      );
    } else if (mk <= endMonth) {
      let mMap = deltaByMonthAndAcc.get(mk);
      if (!mMap) {
        mMap = new Map();
        deltaByMonthAndAcc.set(mk, mMap);
      }
      mMap.set(tx.accountId, (mMap.get(tx.accountId) ?? 0n) + tx.amountMilliunits);
    }
  }

  const points: NetWorthMonthPoint[] = [];
  let prevNetWorth: bigint | null = null;

  for (const mk of months) {
    const deltas = deltaByMonthAndAcc.get(mk);
    if (deltas) {
      for (const [accId, delta] of deltas.entries()) {
        runningBalanceByAcc.set(
          accId,
          (runningBalanceByAcc.get(accId) ?? 0n) + delta,
        );
      }
    }

    let assets = 0n;
    let debts = 0n;
    for (const acc of selectedAccounts) {
      const bal = runningBalanceByAcc.get(acc.id) ?? 0n;
      if (bal >= 0n) {
        assets += bal;
      } else {
        debts += absBigInt(bal);
      }
    }
    const netWorth = assets - debts;
    const monthlyChange = prevNetWorth === null ? 0n : netWorth - prevNetWorth;
    const monthlyChangePct =
      prevNetWorth !== null && prevNetWorth !== 0n
        ? Number((monthlyChange * 10000n) / absBigInt(prevNetWorth)) / 100
        : null;

    points.push({
      monthKey: mk,
      assets,
      debts,
      netWorth,
      monthlyChange,
      monthlyChangePct,
    });
    prevNetWorth = netWorth;
  }

  const first = points[0];
  const last = points[points.length - 1];
  const changeInNetWorth =
    first && last ? last.netWorth - first.netWorth : 0n;
  const changeInNetWorthPct =
    first && first.netWorth !== 0n
      ? Number((changeInNetWorth * 10000n) / absBigInt(first.netWorth)) / 100
      : null;

  return {
    currentNetWorth: last?.netWorth ?? 0n,
    currentAssets: last?.assets ?? 0n,
    currentDebts: last?.debts ?? 0n,
    changeInNetWorth,
    changeInNetWorthPct,
    months: points,
  };
}

export interface IncomeExpenseRow {
  id: string;
  name: string;
  byMonth: Record<string, bigint>;
  average: bigint;
  total: bigint;
}

export interface IncomeExpenseGroup {
  id: string;
  name: string;
  byMonth: Record<string, bigint>;
  average: bigint;
  total: bigint;
  categories: IncomeExpenseRow[];
}

export interface IncomeVsExpenseResult {
  months: string[];
  incomeRows: IncomeExpenseRow[];
  totalIncome: IncomeExpenseRow;
  expenseGroups: IncomeExpenseGroup[];
  totalExpense: IncomeExpenseRow;
  netIncome: IncomeExpenseRow;
}

/**
 * Income v Expense P&L Report (FR-083).
 */
export function computeIncomeVsExpense(params: {
  transactions: ReportTransaction[];
  categories: ReportCategory[];
  categoryGroups: ReportCategoryGroup[];
  payees: ReportPayee[];
  startMonth: string;
  endMonth: string;
  accountIds?: string[];
  categoryIds?: string[];
}): IncomeVsExpenseResult {
  const {
    transactions,
    categories,
    categoryGroups,
    payees,
    startMonth,
    endMonth,
    accountIds,
    categoryIds,
  } = params;

  const months = getMonthSequence(startMonth, endMonth);
  const monthCount = BigInt(Math.max(1, months.length));
  const catById = new Map(categories.map((c) => [c.id, c]));
  const groupById = new Map(categoryGroups.map((g) => [g.id, g]));
  const payeeById = new Map(payees.map((p) => [p.id, p]));
  const accountSet = accountIds ? new Set(accountIds) : null;
  const categorySet = categoryIds ? new Set(categoryIds) : null;

  const emptyMonthMap = (): Record<string, bigint> => {
    const m: Record<string, bigint> = {};
    for (const mk of months) m[mk] = 0n;
    return m;
  };

  const incomeByPayee = new Map<
    string,
    { id: string; name: string; byMonth: Record<string, bigint> }
  >();
  const expenseByCat = new Map<string, Record<string, bigint>>();

  const processLeaf = (
    monthKey: string,
    payeeId: string | null,
    categoryId: string | null,
    amount: bigint,
    isTransfer: boolean,
  ) => {
    if (isTransfer && !categoryId) return;
    if (!categoryId) return;
    const cat = catById.get(categoryId);
    if (!cat || cat.isCreditCardPayment) return;

    if (cat.systemType === "rta_inflow") {
      const pid = payeeId ?? "__unknown_payee__";
      const pname =
        (payeeId ? payeeById.get(payeeId)?.name : undefined) ?? "Other Income";
      let entry = incomeByPayee.get(pid);
      if (!entry) {
        entry = { id: pid, name: pname, byMonth: emptyMonthMap() };
        incomeByPayee.set(pid, entry);
      }
      entry.byMonth[monthKey] = (entry.byMonth[monthKey] ?? 0n) + amount;
      return;
    }

    if (categorySet && !categorySet.has(categoryId)) return;

    let mMap = expenseByCat.get(categoryId);
    if (!mMap) {
      mMap = emptyMonthMap();
      expenseByCat.set(categoryId, mMap);
    }
    mMap[monthKey] = (mMap[monthKey] ?? 0n) + amount;
  };

  for (const tx of transactions) {
    if (accountSet && !accountSet.has(tx.accountId)) continue;
    const mk = dateToMonthKey(tx.date);
    if (mk < startMonth || mk > endMonth) continue;

    if (tx.isSplit && tx.subTransactions && tx.subTransactions.length > 0) {
      for (const sub of tx.subTransactions) {
        processLeaf(
          mk,
          sub.payeeId ?? tx.payeeId,
          sub.categoryId,
          sub.amountMilliunits,
          Boolean(sub.transferTransactionId),
        );
      }
    } else {
      processLeaf(
        mk,
        tx.payeeId,
        tx.categoryId,
        tx.amountMilliunits,
        Boolean(tx.transferTransactionId),
      );
    }
  }

  const finalizeRow = (
    id: string,
    name: string,
    byMonth: Record<string, bigint>,
  ): IncomeExpenseRow => {
    let total = 0n;
    for (const mk of months) total += byMonth[mk] ?? 0n;
    return { id, name, byMonth, average: total / monthCount, total };
  };

  const incomeRows = Array.from(incomeByPayee.values())
    .map((e) => finalizeRow(e.id, e.name, e.byMonth))
    .sort((a, b) => (b.total > a.total ? 1 : b.total < a.total ? -1 : 0));

  const totalIncomeMonths = emptyMonthMap();
  for (const r of incomeRows) {
    for (const mk of months) {
      totalIncomeMonths[mk] =
        (totalIncomeMonths[mk] ?? 0n) + (r.byMonth[mk] ?? 0n);
    }
  }
  const totalIncome = finalizeRow("total_income", "Total Income", totalIncomeMonths);

  const groupBuckets = new Map<string, IncomeExpenseRow[]>();
  for (const [catId, mMap] of expenseByCat.entries()) {
    const cat = catById.get(catId);
    if (!cat) continue;
    const row = finalizeRow(cat.id, cat.name, mMap);
    const list = groupBuckets.get(cat.groupId) ?? [];
    list.push(row);
    groupBuckets.set(cat.groupId, list);
  }

  const expenseGroups: IncomeExpenseGroup[] = [];
  const totalExpenseMonths = emptyMonthMap();

  for (const [groupId, catRows] of groupBuckets.entries()) {
    const grp = groupById.get(groupId);
    const grpMonths = emptyMonthMap();
    for (const r of catRows) {
      for (const mk of months) {
        grpMonths[mk] = (grpMonths[mk] ?? 0n) + (r.byMonth[mk] ?? 0n);
        totalExpenseMonths[mk] =
          (totalExpenseMonths[mk] ?? 0n) + (r.byMonth[mk] ?? 0n);
      }
    }
    const grpFin = finalizeRow(groupId, grp?.name ?? "Other", grpMonths);
    expenseGroups.push({
      ...grpFin,
      categories: catRows.sort((a, b) => a.name.localeCompare(b.name)),
    });
  }

  const totalExpense = finalizeRow("total_expense", "Total Expense", totalExpenseMonths);

  const netIncomeMonths = emptyMonthMap();
  for (const mk of months) {
    netIncomeMonths[mk] =
      (totalIncomeMonths[mk] ?? 0n) + (totalExpenseMonths[mk] ?? 0n);
  }
  const netIncome = finalizeRow("net_income", "Net Income", netIncomeMonths);

  void parseMonthKey;

  return {
    months,
    incomeRows,
    totalIncome,
    expenseGroups,
    totalExpense,
    netIncome,
  };
}

export interface AgeOfMoneyPoint {
  monthKey: string;
  ageDays: number;
}

export interface AgeOfMoneyResult {
  currentAgeDays: number;
  points: AgeOfMoneyPoint[];
}

/**
 * Age of Money (FIFO Algorithm — docs/02 §6, FR-084).
 * Consumes cash inflows in FIFO order for each cash outflow (excluding cash-to-cash
 * transfers; credit card payments count as cash outflows when paid), and averages
 * the age over the last 10 cash outflows.
 */
export function computeAgeOfMoney(params: {
  accounts: ReportAccount[];
  transactions: ReportTransaction[];
  endMonth: string; // YYYY-MM
  rangeMonths: 6 | 12 | 24;
}): AgeOfMoneyResult {
  const { accounts, transactions, endMonth, rangeMonths } = params;
  const accById = new Map(accounts.map((a) => [a.id, a]));
  const txById = new Map(transactions.map((t) => [t.id, t]));

  const isCashAccount = (accountId: string) =>
    accById.get(accountId)?.accountGroup === "cash";

  // Filter to on-budget cash account transactions, excluding Cash <-> Cash transfers
  const cashEvents = transactions
    .filter((tx) => {
      if (!isCashAccount(tx.accountId)) return false;
      if (tx.transferTransactionId) {
        const peer = txById.get(tx.transferTransactionId);
        if (peer && isCashAccount(peer.accountId)) {
          return false; // Internal cash <-> cash transfer doesn't age or spend money
        }
      }
      return true;
    })
    .sort((a, b) => {
      const d = a.date.localeCompare(b.date);
      if (d !== 0) return d;
      // Process inflows before outflows on the same date
      if (a.amountMilliunits > 0n && b.amountMilliunits < 0n) return -1;
      if (a.amountMilliunits < 0n && b.amountMilliunits > 0n) return 1;
      return a.id.localeCompare(b.id);
    });

  const queue: Array<{ date: string; remaining: bigint }> = [];
  const outflowAges: Array<{ monthKey: string; ageDays: number }> = [];

  for (const tx of cashEvents) {
    if (tx.amountMilliunits > 0n) {
      queue.push({ date: tx.date, remaining: tx.amountMilliunits });
    } else if (tx.amountMilliunits < 0n) {
      let toConsume = absBigInt(tx.amountMilliunits);
      let weightedAgeSum = 0;
      let consumedTotal = 0;

      while (toConsume > 0n && queue.length > 0) {
        const head = queue[0]!;
        const take = head.remaining <= toConsume ? head.remaining : toConsume;
        const age = daysDiff(tx.date, head.date);
        const takeNum = Number(take);
        weightedAgeSum += age * takeNum;
        consumedTotal += takeNum;
        head.remaining -= take;
        toConsume -= take;
        if (head.remaining === 0n) {
          queue.shift();
        }
      }

      const txAge = consumedTotal > 0 ? weightedAgeSum / consumedTotal : 0;
      outflowAges.push({ monthKey: dateToMonthKey(tx.date), ageDays: txAge });
    }
  }

  const calcAverageForSlice = (
    items: Array<{ monthKey: string; ageDays: number }>,
  ): number => {
    if (items.length === 0) return 0;
    const recent = items.slice(-10);
    const avg = recent.reduce((acc, x) => acc + x.ageDays, 0) / recent.length;
    return Math.round(avg);
  };

  const startMonth = addMonths(endMonth, -(rangeMonths - 1));
  const months = getMonthSequence(startMonth, endMonth);

  const points: AgeOfMoneyPoint[] = months.map((mk) => {
    const upToMonth = outflowAges.filter((o) => o.monthKey <= mk);
    return {
      monthKey: mk,
      ageDays: calcAverageForSlice(upToMonth),
    };
  });

  const currentAgeDays = calcAverageForSlice(outflowAges);
  void isOnBudgetAccount;

  return { currentAgeDays, points };
}

/**
 * Generates an RFC-4180 CSV string for report exports (FR-079).
 */
export function toCsv(
  headers: string[],
  rows: Array<Array<string | number>>,
): string {
  const escapeCell = (val: string | number): string => {
    const s = String(val);
    if (
      s.includes(",") ||
      s.includes('"') ||
      s.includes("\n") ||
      s.includes("\r")
    ) {
      return `"${s.replaceAll('"', '""')}"`;
    }
    return s;
  };
  const lines = [
    headers.map(escapeCell).join(","),
    ...rows.map((r) => r.map(escapeCell).join(",")),
  ];
  return lines.join("\r\n") + "\r\n";
}
