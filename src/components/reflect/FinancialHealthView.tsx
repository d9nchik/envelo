"use client";

import React from "react";
import * as Popover from "@radix-ui/react-popover";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  HeartPulse,
  PiggyBank,
  Settings2,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import { formatMoney, formatMonthLong, formatMonthShort } from "@/domain/formatting";
import type {
  CategoryOptionDTO,
  PlanDTO,
  SidebarAccountDTO,
} from "@/lib/types";
import type { ReportDrilldownRequest } from "./ReportDrilldownModal";

export interface FinancialHealthDTO {
  targetMonth: string;
  currentMonth: {
    income: string;
    spending: string;
    netSavings: string;
    savingsRatePct: number | null;
  };
  trailing12Months: {
    income: string;
    spending: string;
    netSavings: string;
    savingsRatePct: number | null;
  };
  monthlySavingsSeries: Array<{
    monthKey: string;
    income: string;
    spending: string;
    netSavings: string;
    savingsRatePct: number | null;
  }>;
  essentialRunway: {
    runwayMonths: number | null;
    liquidCash: string;
    emergencyAccountCash: string;
    avgMonthlyEssentialSpending: string;
    essentialCategoryIds: string[];
    lookbackMonths: number;
  };
  daysOfBuffering: number | null;
  anomalies: Array<{
    categoryId: string;
    categoryName: string;
    groupId: string;
    groupName: string;
    currentMonthSpending: string;
    sixMonthAverage: string;
    deltaMilliunits: string;
    percentAboveAvg: number;
    transactionCount: number;
  }>;
}

function monthDateBounds(monthKey: string): { startDate: string; endDate: string } {
  const [y, m] = monthKey.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y!, m!, 0)).toISOString().slice(0, 10);
  return { startDate: `${monthKey}-01`, endDate: lastDay };
}

export function FinancialHealthView({
  plan,
  data,
  categories,
  accounts,
  selectedEssentialCategoryIds,
  onEssentialCategoryIdsChange,
  selectedEmergencyAccountIds,
  onEmergencyAccountIdsChange,
  onDrilldown,
}: {
  plan: PlanDTO;
  data: FinancialHealthDTO;
  categories: CategoryOptionDTO[];
  accounts: SidebarAccountDTO[];
  selectedEssentialCategoryIds: string[] | null;
  onEssentialCategoryIdsChange: (next: string[] | null) => void;
  selectedEmergencyAccountIds: string[];
  onEmergencyAccountIdsChange: (next: string[]) => void;
  onDrilldown: (
    req: Omit<ReportDrilldownRequest, "accountIds" | "categoryIds" | "allDates"> & {
      startDate?: string;
      endDate?: string;
    },
  ) => void;
}) {
  const effectiveEssentialIds = new Set(
    selectedEssentialCategoryIds ?? data.essentialRunway.essentialCategoryIds,
  );
  const trackingAccounts = accounts.filter(
    (a) => a.accountGroup === "tracking" && !a.closed,
  );

  const groupedCategories = React.useMemo(() => {
    const map = new Map<string, CategoryOptionDTO[]>();
    for (const c of categories) {
      const arr = map.get(c.groupName) ?? [];
      arr.push(c);
      map.set(c.groupName, arr);
    }
    return Array.from(map.entries());
  }, [categories]);

  const toggleEssentialCat = (catId: string) => {
    const base = new Set(
      selectedEssentialCategoryIds ?? data.essentialRunway.essentialCategoryIds,
    );
    if (base.has(catId)) base.delete(catId);
    else base.add(catId);
    onEssentialCategoryIdsChange(Array.from(base));
  };

  const toggleEmergencyAcc = (accId: string) => {
    const next = selectedEmergencyAccountIds.includes(accId)
      ? selectedEmergencyAccountIds.filter((x) => x !== accId)
      : [...selectedEmergencyAccountIds, accId];
    onEmergencyAccountIdsChange(next);
  };

  const chartData = data.monthlySavingsSeries.map((p) => ({
    label: formatMonthShort(p.monthKey),
    "Net Savings": Number(BigInt(p.netSavings)) / 1000,
    "Savings Rate %": p.savingsRatePct,
  }));

  const curRate = data.currentMonth.savingsRatePct;
  const t12Rate = data.trailing12Months.savingsRatePct;

  const rateColor = (pct: number | null) => {
    if (pct === null) return "text-slate-400";
    if (pct >= 20) return "text-emerald-700";
    if (pct >= 0) return "text-teal-700";
    return "text-rose-600";
  };

  const runwayColor = (months: number | null) => {
    if (months === null) return "text-slate-400";
    if (months >= 6) return "text-emerald-700";
    if (months >= 3) return "text-teal-700";
    return "text-amber-600";
  };

  const targetBounds = monthDateBounds(data.targetMonth);

  return (
    <div className="space-y-6">
      {/* KPI Strip (FR-125) */}
      <div className="grid gap-4 md:grid-cols-3">
        {/* 1. Savings Rate % */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <PiggyBank className="h-4 w-4 text-emerald-600" />
              Savings Rate ({formatMonthShort(data.targetMonth)})
            </div>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
              12M Avg: {t12Rate !== null ? `${t12Rate.toFixed(1)}%` : "—"}
            </span>
          </div>
          <div
            data-testid="savings-rate-current"
            className={`mt-2 text-3xl font-extrabold tabular-nums ${rateColor(curRate)}`}
          >
            {curRate !== null ? `${curRate.toFixed(1)}%` : "—"}
          </div>
          <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
            <span>
              Income:{" "}
              <strong data-money="true" className="font-semibold text-slate-900 tabular-nums">
                {formatMoney(BigInt(data.currentMonth.income), plan)}
              </strong>
            </span>
            <span>
              Spent:{" "}
              <strong data-money="true" className="font-semibold text-slate-900 tabular-nums">
                {formatMoney(BigInt(data.currentMonth.spending), plan)}
              </strong>
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Trailing 12M Net Savings:{" "}
            <span data-money="true" className="font-semibold text-slate-700 tabular-nums">
              {formatMoney(BigInt(data.trailing12Months.netSavings), plan)}
            </span>
          </div>
        </div>

        {/* 2. Essential Runway */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <HeartPulse className="h-4 w-4 text-teal-600" />
              Essential Runway
            </div>
            <Popover.Root>
              <Popover.Trigger asChild>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                >
                  <Settings2 className="h-3 w-3" />
                  Essentials ({effectiveEssentialIds.size})
                </button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  sideOffset={6}
                  align="end"
                  className="z-50 max-h-96 w-80 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-xl"
                >
                  <div className="mb-2 flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                    <span className="font-semibold text-slate-800">
                      Essential Categories
                    </span>
                    <div className="flex items-center gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() =>
                          onEssentialCategoryIdsChange(
                            categories.map((c) => c.id),
                          )
                        }
                        className="font-semibold text-slate-600 hover:text-slate-900 hover:underline"
                      >
                        All
                      </button>
                      <button
                        type="button"
                        onClick={() => onEssentialCategoryIdsChange([])}
                        className="font-semibold text-slate-500 hover:text-slate-900 hover:underline"
                      >
                        None
                      </button>
                      <button
                        type="button"
                        onClick={() => onEssentialCategoryIdsChange(null)}
                        className="font-semibold text-teal-700 hover:underline"
                      >
                        Auto-detect
                      </button>
                    </div>
                  </div>
                  <div className="space-y-2.5">
                    {groupedCategories.map(([gName, items]) => (
                      <div key={gName}>
                        <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                          {gName}
                        </div>
                        <div className="space-y-1 pl-1">
                          {items.map((c) => (
                            <label
                              key={c.id}
                              className="flex cursor-pointer items-center gap-2 text-slate-700 hover:text-slate-900"
                            >
                              <input
                                type="checkbox"
                                checked={effectiveEssentialIds.has(c.id)}
                                onChange={() => toggleEssentialCat(c.id)}
                              />
                              <span className="truncate">{c.name}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>

                  {trackingAccounts.length > 0 && (
                    <div className="mt-3 border-t border-slate-100 pt-2.5">
                      <div className="mb-1.5 font-semibold text-slate-800">
                        Include Liquid Tracking Accounts
                      </div>
                      <div className="space-y-1">
                        {trackingAccounts.map((acc) => (
                          <label
                            key={acc.id}
                            className="flex cursor-pointer items-center gap-2 text-slate-700"
                          >
                            <input
                              type="checkbox"
                              checked={selectedEmergencyAccountIds.includes(acc.id)}
                              onChange={() => toggleEmergencyAcc(acc.id)}
                            />
                            <span className="truncate">{acc.name}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          </div>

          <div
            data-testid="essential-runway-months"
            className={`mt-2 text-3xl font-extrabold tabular-nums ${runwayColor(
              data.essentialRunway.runwayMonths,
            )}`}
          >
            {data.essentialRunway.runwayMonths !== null ? (
              <>
                {data.essentialRunway.runwayMonths.toFixed(1)}{" "}
                <span className="text-base font-semibold text-slate-500">
                  months
                </span>
              </>
            ) : (
              "—"
            )}
          </div>
          <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
            <span>
              Liquid Cash:{" "}
              <strong data-money="true" className="font-semibold text-slate-900 tabular-nums">
                {formatMoney(BigInt(data.essentialRunway.liquidCash), plan)}
              </strong>
            </span>
            <span>
              Essentials Avg:{" "}
              <strong data-money="true" className="font-semibold text-slate-900 tabular-nums">
                {formatMoney(
                  BigInt(data.essentialRunway.avgMonthlyEssentialSpending),
                  plan,
                )}
                /mo
              </strong>
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Based on {data.essentialRunway.lookbackMonths || 1} month(s) of
            essential spending history.
          </div>
        </div>

        {/* 3. Days of Buffering & Anomalies Count */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
            <ShieldCheck className="h-4 w-4 text-indigo-600" />
            Cash Buffer &amp; Anomalies
          </div>
          <div className="mt-2 flex items-baseline gap-3">
            <div className="text-3xl font-extrabold tabular-nums text-indigo-700">
              {data.daysOfBuffering !== null ? `${data.daysOfBuffering}d` : "—"}
            </div>
            <span className="text-xs font-medium text-slate-500">
              Days of Buffering (6M avg)
            </span>
          </div>
          <div className="mt-3 flex items-center gap-2 text-xs">
            {data.anomalies.length > 0 ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 font-semibold text-amber-800 ring-1 ring-amber-200">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                {data.anomalies.length} spending{" "}
                {data.anomalies.length === 1 ? "anomaly" : "anomalies"} in{" "}
                {formatMonthShort(data.targetMonth)}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700 ring-1 ring-emerald-200">
                <TrendingUp className="h-3.5 w-3.5" />
                No categories &gt;25% above 6M average
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 12-Month Savings Rate Chart */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              12-Month Savings Rate &amp; Net Savings
            </h3>
            <p className="text-xs text-slate-500">
              Monthly savings rate percentage (Income − Spending) ÷ Income
            </p>
          </div>
        </div>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="label" tick={{ fontSize: 12 }} />
              <YAxis
                yAxisId="left"
                tick={{ fontSize: 12 }}
                tickFormatter={(v) => `${v}%`}
              />
              <YAxis
                yAxisId="right"
                orientation="right"
                tick={{ fontSize: 12 }}
              />
              <ReferenceLine yAxisId="left" y={0} stroke="#94a3b8" strokeDasharray="3 3" />
              <Tooltip
                formatter={(val, name) => {
                  if (name === "Savings Rate %") {
                    return [
                      val === null || val === undefined
                        ? "—"
                        : `${Number(val).toFixed(1)}%`,
                      "Savings Rate",
                    ];
                  }
                  return [
                    formatMoney(BigInt(Math.round(Number(val) * 1000)), plan),
                    "Net Savings",
                  ];
                }}
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar
                yAxisId="right"
                dataKey="Net Savings"
                fill="#99f6e4"
                stroke="#0d9488"
                radius={[4, 4, 0, 0]}
                barSize={24}
              />
              <Line
                yAxisId="left"
                type="monotone"
                dataKey="Savings Rate %"
                stroke="#0f766e"
                strokeWidth={2.5}
                dot={{ r: 3.5 }}
                connectNulls
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Month-over-Month Category Spending Anomalies (FR-125) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Spending Anomalies — {formatMonthLong(data.targetMonth)}
            </h3>
            <p className="text-xs text-slate-500">
              Categories spending more than 25% above their trailing 6-month
              average. Click any row to inspect transactions.
            </p>
          </div>
        </div>

        {data.anomalies.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-8 text-center text-xs text-slate-500">
            All categories in {formatMonthLong(data.targetMonth)} are within 25%
            of their 6-month historical average (or more history is needed).
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-2 pr-3">Category</th>
                  <th className="py-2 px-3">Group</th>
                  <th className="py-2 px-3 text-right">
                    {formatMonthShort(data.targetMonth)}
                  </th>
                  <th className="py-2 px-3 text-right">6M Avg</th>
                  <th className="py-2 px-3 text-right">Over Avg</th>
                  <th className="py-2 pl-3 text-right">Variance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.anomalies.map((row) => (
                  <tr
                    key={row.categoryId}
                    onClick={() =>
                      onDrilldown({
                        title: `${row.categoryName} — ${formatMonthLong(data.targetMonth)}`,
                        filterCategoryId: row.categoryId,
                        kind: "expense",
                        startDate: targetBounds.startDate,
                        endDate: targetBounds.endDate,
                      })
                    }
                    className="cursor-pointer transition hover:bg-amber-50/50"
                  >
                    <td className="py-2.5 pr-3 font-semibold text-slate-900">
                      {row.categoryName}
                      <span className="ml-1.5 text-[11px] font-normal text-slate-400">
                        ({row.transactionCount})
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-500">
                      {row.groupName}
                    </td>
                    <td
                      data-money="true"
                      className="py-2.5 px-3 text-right font-semibold tabular-nums text-slate-900"
                    >
                      {formatMoney(BigInt(row.currentMonthSpending), plan)}
                    </td>
                    <td
                      data-money="true"
                      className="py-2.5 px-3 text-right tabular-nums text-slate-500"
                    >
                      {formatMoney(BigInt(row.sixMonthAverage), plan)}
                    </td>
                    <td
                      data-money="true"
                      className="py-2.5 px-3 text-right font-semibold tabular-nums text-rose-600"
                    >
                      +{formatMoney(BigInt(row.deltaMilliunits), plan)}
                    </td>
                    <td className="py-2.5 pl-3 text-right">
                      <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold tabular-nums text-amber-800">
                        +{row.percentAboveAvg.toFixed(0)}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
