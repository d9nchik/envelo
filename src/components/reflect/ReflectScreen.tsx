"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import * as Popover from "@radix-ui/react-popover";
import { Download, Filter } from "lucide-react";
import { usePlan } from "@/components/shell/PlanProvider";
import type { CategoryOptionDTO } from "@/lib/types";
import {
  addMonths,
  currentMonthKey,
  todayIsoDate,
} from "@/domain/formatting";
import { apiFetch } from "@/lib/client-api";
import {
  SpendingBreakdownView,
  type SpendingBreakdownDTO,
} from "./SpendingBreakdownView";
import {
  SpendingTrendsView,
  type SpendingTrendsDTO,
} from "./SpendingTrendsView";
import { NetWorthView, type NetWorthDTO } from "./NetWorthView";
import {
  IncomeVsExpenseView,
  type IncomeVsExpenseDTO,
} from "./IncomeVsExpenseView";
import { AgeOfMoneyView, type AgeOfMoneyDTO } from "./AgeOfMoneyView";

export type ReportType =
  | "spending-breakdown"
  | "spending-trends"
  | "net-worth"
  | "income-expense"
  | "age-of-money";

type RangePreset =
  | "this_month"
  | "last_3_months"
  | "last_6_months"
  | "last_12_months"
  | "ytd"
  | "last_year"
  | "custom";

function computeReportRange(preset: RangePreset): {
  startDate: string;
  endDate: string;
  startMonth: string;
  endMonth: string;
} {
  const curMonth = currentMonthKey();
  const today = todayIsoDate();
  const year = Number(curMonth.slice(0, 4));
  switch (preset) {
    case "this_month":
      return {
        startDate: `${curMonth}-01`,
        endDate: today,
        startMonth: curMonth,
        endMonth: curMonth,
      };
    case "last_3_months": {
      const sm = addMonths(curMonth, -2);
      return {
        startDate: `${sm}-01`,
        endDate: today,
        startMonth: sm,
        endMonth: curMonth,
      };
    }
    case "last_6_months": {
      const sm = addMonths(curMonth, -5);
      return {
        startDate: `${sm}-01`,
        endDate: today,
        startMonth: sm,
        endMonth: curMonth,
      };
    }
    case "last_12_months": {
      const sm = addMonths(curMonth, -11);
      return {
        startDate: `${sm}-01`,
        endDate: today,
        startMonth: sm,
        endMonth: curMonth,
      };
    }
    case "ytd":
      return {
        startDate: `${year}-01-01`,
        endDate: today,
        startMonth: `${year}-01`,
        endMonth: curMonth,
      };
    case "last_year":
      return {
        startDate: `${year - 1}-01-01`,
        endDate: `${year - 1}-12-31`,
        startMonth: `${year - 1}-01`,
        endMonth: `${year - 1}-12`,
      };
    default: {
      const sm = addMonths(curMonth, -5);
      return {
        startDate: `${sm}-01`,
        endDate: today,
        startMonth: sm,
        endMonth: curMonth,
      };
    }
  }
}

export function ReflectScreen({ reportType }: { reportType: ReportType }) {
  const { plan, accounts, dataVersion } = usePlan();
  const [rangePreset, setRangePreset] = useState<RangePreset>("last_6_months");
  const [customStart, setCustomStart] = useState(
    () => `${addMonths(currentMonthKey(), -5)}-01`,
  );
  const [customEnd, setCustomEnd] = useState(() => todayIsoDate());
  const [aomRangeMonths, setAomRangeMonths] = useState<6 | 12 | 24>(6);
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [categories, setCategories] = useState<CategoryOptionDTO[]>([]);

  const [spendingData, setSpendingData] = useState<SpendingBreakdownDTO | null>(
    null,
  );
  const [trendsData, setTrendsData] = useState<SpendingTrendsDTO | null>(null);
  const [netWorthData, setNetWorthData] = useState<NetWorthDTO | null>(null);
  const [pnlData, setPnlData] = useState<IncomeVsExpenseDTO | null>(null);
  const [aomData, setAomData] = useState<AgeOfMoneyDTO | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ categories: CategoryOptionDTO[] }>(
      `/api/plans/${plan.id}/categories`,
    ).then((res) =>
      setCategories(
        res.categories.filter((c) => !c.isRta && !c.isCreditCardPayment),
      ),
    );
  }, [plan.id]);

  const buildQueryParams = useCallback(() => {
    const params = new URLSearchParams();
    params.set("type", reportType);
    if (reportType === "age-of-money") {
      params.set("rangeMonths", String(aomRangeMonths));
      return params;
    }

    if (rangePreset === "custom") {
      params.set("startDate", customStart);
      params.set("endDate", customEnd);
      params.set("startMonth", customStart.slice(0, 7));
      params.set("endMonth", customEnd.slice(0, 7));
    } else {
      const r = computeReportRange(rangePreset);
      params.set("startDate", r.startDate);
      params.set("endDate", r.endDate);
      params.set("startMonth", r.startMonth);
      params.set("endMonth", r.endMonth);
    }
    if (selectedAccountIds.length > 0) {
      params.set("accountIds", selectedAccountIds.join(","));
    }
    if (selectedCategoryIds.length > 0 && reportType !== "net-worth") {
      params.set("categoryIds", selectedCategoryIds.join(","));
    }
    return params;
  }, [
    reportType,
    aomRangeMonths,
    rangePreset,
    customStart,
    customEnd,
    selectedAccountIds,
    selectedCategoryIds,
  ]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = buildQueryParams();
    apiFetch<{ report: unknown }>(
      `/api/plans/${plan.id}/reports?${params.toString()}`,
    )
      .then((res) => {
        if (!active) return;
        if (reportType === "spending-breakdown") {
          setSpendingData(res.report as SpendingBreakdownDTO);
        } else if (reportType === "spending-trends") {
          setTrendsData(res.report as SpendingTrendsDTO);
        } else if (reportType === "net-worth") {
          setNetWorthData(res.report as NetWorthDTO);
        } else if (reportType === "income-expense") {
          setPnlData(res.report as IncomeVsExpenseDTO);
        } else {
          setAomData(res.report as AgeOfMoneyDTO);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [plan.id, reportType, buildQueryParams, dataVersion]);

  const exportUrl = `/api/plans/${plan.id}/reports?${buildQueryParams().toString()}&format=csv`;

  const toggleItem = (
    id: string,
    list: string[],
    setter: React.Dispatch<React.SetStateAction<string[]>>,
  ) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const tabs: Array<{ id: ReportType; label: string }> = [
    { id: "spending-breakdown", label: "Spending Breakdown" },
    { id: "spending-trends", label: "Spending Trends" },
    { id: "net-worth", label: "Net Worth" },
    { id: "income-expense", label: "Income v Expense" },
    { id: "age-of-money", label: "Age of Money" },
  ];

  return (
    <div className="flex h-full flex-col overflow-hidden bg-slate-50">
      <header className="border-b border-slate-200 bg-white px-6 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Reflect
          </h1>
          <a
            href={exportUrl}
            download
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </a>
        </div>

        <nav className="mt-3 flex flex-wrap gap-6">
          {tabs.map((tab) => {
            const active = tab.id === reportType;
            return (
              <Link
                key={tab.id}
                href={`/plans/${plan.id}/reflect/${tab.id}`}
                className={`border-b-2 pb-2.5 text-sm font-semibold transition ${
                  active
                    ? "border-teal-600 text-teal-700"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                {tab.label}
              </Link>
            );
          })}
        </nav>
      </header>

      {/* Shared Filters Bar (hidden on Age of Money which uses 6m/1y/2y controls) */}
      {reportType !== "age-of-money" && (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-6 py-2.5 text-xs">
          <select
            value={rangePreset}
            onChange={(e) => setRangePreset(e.target.value as RangePreset)}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-800"
          >
            <option value="this_month">This Month</option>
            <option value="last_3_months">Last 3 Months</option>
            <option value="last_6_months">Last 6 Months</option>
            <option value="last_12_months">Last 12 Months</option>
            <option value="ytd">Year To Date</option>
            <option value="last_year">Last Year</option>
            <option value="custom">Custom Range</option>
          </select>

          {rangePreset === "custom" && (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="rounded-lg border border-slate-200 px-2 py-1 text-xs"
              />
              <span className="text-slate-400">to</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="rounded-lg border border-slate-200 px-2 py-1 text-xs"
              />
            </div>
          )}

          <Popover.Root>
            <Popover.Trigger asChild>
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
              >
                <Filter className="h-3.5 w-3.5 text-slate-400" />
                {selectedAccountIds.length === 0
                  ? "All Accounts"
                  : `${selectedAccountIds.length} Accounts`}
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                sideOffset={6}
                align="start"
                className="z-50 max-h-72 w-60 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-xl"
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-semibold text-slate-700">Accounts</span>
                  <button
                    type="button"
                    onClick={() => setSelectedAccountIds([])}
                    className="text-teal-700 hover:underline"
                  >
                    All
                  </button>
                </div>
                <div className="space-y-1.5">
                  {accounts.map((a) => (
                    <label
                      key={a.id}
                      className="flex cursor-pointer items-center gap-2 text-slate-700"
                    >
                      <input
                        type="checkbox"
                        checked={
                          selectedAccountIds.length === 0 ||
                          selectedAccountIds.includes(a.id)
                        }
                        onChange={() =>
                          toggleItem(
                            a.id,
                            selectedAccountIds.length === 0
                              ? accounts.map((x) => x.id)
                              : selectedAccountIds,
                            setSelectedAccountIds,
                          )
                        }
                      />
                      <span className="truncate">{a.name}</span>
                    </label>
                  ))}
                </div>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>

          {reportType !== "net-worth" && (
            <Popover.Root>
              <Popover.Trigger asChild>
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
                >
                  <Filter className="h-3.5 w-3.5 text-slate-400" />
                  {selectedCategoryIds.length === 0
                    ? "All Categories"
                    : `${selectedCategoryIds.length} Categories`}
                </button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  sideOffset={6}
                  align="start"
                  className="z-50 max-h-72 w-64 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-xl"
                >
                  <div className="mb-2 flex items-center justify-between">
                    <span className="font-semibold text-slate-700">
                      Categories
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedCategoryIds([])}
                      className="text-teal-700 hover:underline"
                    >
                      All
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {categories.map((c) => (
                      <label
                        key={c.id}
                        className="flex cursor-pointer items-center gap-2 text-slate-700"
                      >
                        <input
                          type="checkbox"
                          checked={
                            selectedCategoryIds.length === 0 ||
                            selectedCategoryIds.includes(c.id)
                          }
                          onChange={() =>
                            toggleItem(
                              c.id,
                              selectedCategoryIds.length === 0
                                ? categories.map((x) => x.id)
                                : selectedCategoryIds,
                              setSelectedCategoryIds,
                            )
                          }
                        />
                        <span className="truncate">{c.name}</span>
                      </label>
                    ))}
                  </div>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          )}
        </div>
      )}

      <main className="flex-1 overflow-y-auto p-6">
        {loading ? (
          <div className="py-16 text-center text-sm text-slate-400">
            Computing report...
          </div>
        ) : reportType === "spending-breakdown" && spendingData ? (
          <SpendingBreakdownView plan={plan} data={spendingData} />
        ) : reportType === "spending-trends" && trendsData ? (
          <SpendingTrendsView plan={plan} data={trendsData} />
        ) : reportType === "net-worth" && netWorthData ? (
          <NetWorthView plan={plan} data={netWorthData} />
        ) : reportType === "income-expense" && pnlData ? (
          <IncomeVsExpenseView plan={plan} data={pnlData} />
        ) : reportType === "age-of-money" && aomData ? (
          <AgeOfMoneyView
            data={aomData}
            rangeMonths={aomRangeMonths}
            onRangeChange={setAomRangeMonths}
          />
        ) : null}
      </main>
    </div>
  );
}
