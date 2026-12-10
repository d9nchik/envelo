"use client";

import React, { useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { PlanDTO } from "@/lib/types";
import { formatDate, formatMoney } from "@/domain/formatting";
import type { ReportDrilldownRequest } from "./ReportDrilldownModal";

export interface SpendingBreakdownDTO {
  resolvedStartDate?: string;
  resolvedEndDate?: string;
  totalSpending: string;
  averageMonthlySpending: string;
  averageDailySpending: string;
  mostFrequentCategory: { name: string; count: number } | null;
  largestOutflow: {
    amount: string;
    payeeName: string;
    categoryName: string;
    date: string;
  } | null;
  byCategory: Array<{
    id: string;
    name: string;
    groupName?: string;
    totalMilliunits: string;
    percentage: number;
    transactionCount: number;
  }>;
  byGroup: Array<{
    id: string;
    name: string;
    totalMilliunits: string;
    percentage: number;
    transactionCount: number;
  }>;
  positiveInflowCategories: Array<{
    id: string;
    name: string;
    groupName?: string;
    totalMilliunits: string;
    transactionCount: number;
  }>;
}

const CHART_COLORS = [
  "#0d9488",
  "#2563eb",
  "#d97706",
  "#7c3aed",
  "#e11d48",
  "#059669",
  "#ea580c",
  "#4f46e5",
  "#0891b2",
  "#65a30d",
];

type DrilldownTrigger = (
  req: Omit<ReportDrilldownRequest, "accountIds" | "categoryIds" | "allDates">,
) => void;

export function SpendingBreakdownView({
  plan,
  data,
  onDrilldown,
}: {
  plan: PlanDTO;
  data: SpendingBreakdownDTO;
  onDrilldown?: DrilldownTrigger;
}) {
  const [mode, setMode] = useState<"categories" | "groups">("categories");
  const [showPositive, setShowPositive] = useState(true);

  const rows = mode === "categories" ? data.byCategory : data.byGroup;
  const chartData = rows.map((r, i) => ({
    id: r.id,
    name: r.name,
    value: Number(BigInt(r.totalMilliunits)) / 1000,
    milliunits: r.totalMilliunits,
    percentage: r.percentage,
    color: CHART_COLORS[i % CHART_COLORS.length]!,
  }));

  const triggerRowDrilldown = (row: { id: string; name: string }) => {
    if (!onDrilldown) return;
    if (mode === "categories") {
      onDrilldown({
        title: row.name,
        subtitle: "Spending Breakdown — Category",
        filterCategoryId: row.id,
        kind: "expense",
        registerSearchTerm: `category:"${row.name}"`,
      });
    } else {
      onDrilldown({
        title: row.name,
        subtitle: "Spending Breakdown — Category Group",
        filterGroupId: row.id,
        kind: "expense",
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Total Spending
          </div>
          <div
            data-money="true"
            className="mt-1 text-xl font-bold tabular-nums text-slate-900"
          >
            {formatMoney(BigInt(data.totalSpending), plan)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Avg Monthly Spending
          </div>
          <div
            data-money="true"
            className="mt-1 text-xl font-bold tabular-nums text-slate-900"
          >
            {formatMoney(BigInt(data.averageMonthlySpending), plan)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Avg Daily Spending
          </div>
          <div
            data-money="true"
            className="mt-1 text-xl font-bold tabular-nums text-slate-900"
          >
            {formatMoney(BigInt(data.averageDailySpending), plan)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Most Frequent
          </div>
          <div className="mt-1 truncate text-base font-bold text-slate-900">
            {data.mostFrequentCategory
              ? data.mostFrequentCategory.name
              : "—"}
          </div>
          {data.mostFrequentCategory && (
            <div className="text-xs text-slate-500">
              {data.mostFrequentCategory.count} transactions
            </div>
          )}
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Largest Outflow
          </div>
          <div
            data-money="true"
            className="mt-1 text-base font-bold tabular-nums text-slate-900"
          >
            {data.largestOutflow
              ? formatMoney(BigInt(data.largestOutflow.amount), plan)
              : "—"}
          </div>
          {data.largestOutflow && (
            <div className="truncate text-xs text-slate-500">
              {data.largestOutflow.payeeName} •{" "}
              {formatDate(data.largestOutflow.date, plan.dateFormat)}
            </div>
          )}
        </div>
      </div>

      {/* Main Chart + Breakdown Table */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Spending Distribution
              </h3>
              <p className="text-[11px] text-slate-400">
                Click any slice or row to inspect transactions
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setMode("categories")}
                className={`rounded-md px-2.5 py-1 font-medium ${
                  mode === "categories"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600"
                }`}
              >
                Categories
              </button>
              <button
                type="button"
                onClick={() => setMode("groups")}
                className={`rounded-md px-2.5 py-1 font-medium ${
                  mode === "groups"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600"
                }`}
              >
                Groups
              </button>
            </div>
          </div>

          {chartData.length === 0 ? (
            <div className="flex h-72 items-center justify-center text-sm text-slate-400">
              No spending in the selected range.
            </div>
          ) : (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={chartData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={64}
                    outerRadius={105}
                    paddingAngle={2}
                    className="cursor-pointer"
                    onClick={(entry) => {
                      const payload = (entry?.payload ?? entry) as
                        | { id?: string; name?: string }
                        | undefined;
                      if (payload?.id && payload?.name) {
                        triggerRowDrilldown({
                          id: payload.id,
                          name: payload.name,
                        });
                      }
                    }}
                  >
                    {chartData.map((entry, idx) => (
                      <Cell key={idx} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(_val, _name, item) => {
                      const payload = item?.payload as
                        | { milliunits?: string; percentage?: number }
                        | undefined;
                      if (!payload?.milliunits) return "";
                      return [
                        `${formatMoney(BigInt(payload.milliunits), plan)} (${(payload.percentage ?? 0).toFixed(1)}%)`,
                        "",
                      ];
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-7">
          <h3 className="mb-3 text-sm font-semibold text-slate-900">
            {mode === "categories" ? "By Category" : "By Category Group"}
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="py-2">Name</th>
                  <th className="py-2 text-right">Txns</th>
                  <th className="py-2 text-right">Share</th>
                  <th className="py-2 text-right">Total Spending</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="py-8 text-center text-slate-400"
                    >
                      No spending recorded.
                    </td>
                  </tr>
                ) : (
                  rows.map((r, i) => (
                    <tr
                      key={r.id}
                      onClick={() => triggerRowDrilldown(r)}
                      className="cursor-pointer hover:bg-teal-50/50"
                    >
                      <td className="flex items-center gap-2 py-2.5 font-medium text-slate-900">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{
                            backgroundColor:
                              CHART_COLORS[i % CHART_COLORS.length],
                          }}
                        />
                        <span className="hover:text-teal-700 hover:underline">
                          {r.name}
                        </span>
                      </td>
                      <td className="py-2.5 text-right tabular-nums text-slate-500">
                        {r.transactionCount}
                      </td>
                      <td className="py-2.5 text-right tabular-nums text-slate-600">
                        {r.percentage.toFixed(1)}%
                      </td>
                      <td
                        data-money="true"
                        className="py-2.5 text-right font-semibold tabular-nums text-slate-900"
                      >
                        {formatMoney(BigInt(r.totalMilliunits), plan)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {data.positiveInflowCategories.length > 0 && (
            <div className="mt-5 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setShowPositive((v) => !v)}
                className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700"
              >
                {showPositive ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
                Positive Inflow Categories (
                {data.positiveInflowCategories.length})
              </button>
              {showPositive && (
                <div className="mt-2 space-y-1 text-xs">
                  {data.positiveInflowCategories.map((c) => (
                    <button
                      type="button"
                      key={c.id}
                      onClick={() =>
                        onDrilldown?.({
                          title: c.name,
                          subtitle: "Positive Inflow Category",
                          filterCategoryId: c.id,
                          kind: "expense",
                          registerSearchTerm: `category:"${c.name}"`,
                        })
                      }
                      className="flex w-full justify-between rounded-lg bg-emerald-50/70 px-3 py-1.5 text-left transition hover:bg-emerald-100/70"
                    >
                      <span className="font-medium text-emerald-900">
                        {c.name}
                      </span>
                      <span className="font-semibold tabular-nums text-emerald-700">
                        +{formatMoney(BigInt(c.totalMilliunits), plan)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
