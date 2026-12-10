"use client";

import React, { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { PlanDTO } from "@/lib/types";
import { formatMoney, formatMonthShort } from "@/domain/formatting";
import type { ReportDrilldownRequest } from "./ReportDrilldownModal";

export interface SpendingTrendsDTO {
  resolvedStartMonth?: string;
  resolvedEndMonth?: string;
  totalSpending: string;
  averageMonthlySpending: string;
  groups?: Array<{ id: string; name: string }>;
  months: Array<{
    monthKey: string;
    totalSpending: string;
    deltaFromAverage: string;
    deltaPct: number | null;
    byGroup?: Record<string, string>;
  }>;
}

const STACK_COLORS = [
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

function monthEndIso(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  return new Date(Date.UTC(y!, m!, 0)).toISOString().slice(0, 10);
}

type DrilldownTrigger = (
  req: Omit<ReportDrilldownRequest, "accountIds" | "categoryIds" | "allDates">,
) => void;

export function SpendingTrendsView({
  plan,
  data,
  onDrilldown,
}: {
  plan: PlanDTO;
  data: SpendingTrendsDTO;
  onDrilldown?: DrilldownTrigger;
}) {
  const [chartMode, setChartMode] = useState<"total" | "stacked">("total");
  const groups = data.groups ?? [];
  const avgNum = Number(BigInt(data.averageMonthlySpending)) / 1000;

  const chartData = data.months.map((m) => {
    const row: Record<string, string | number> = {
      monthKey: m.monthKey,
      label: formatMonthShort(m.monthKey),
      Spending: Number(BigInt(m.totalSpending)) / 1000,
    };
    for (const g of groups) {
      row[`g_${g.id}`] = Number(BigInt(m.byGroup?.[g.id] ?? "0")) / 1000;
    }
    return row;
  });

  const openMonthDrilldown = (
    monthKey: string,
    group?: { id: string; name: string },
  ) => {
    if (!onDrilldown) return;
    onDrilldown({
      title: group
        ? `${group.name} — ${formatMonthShort(monthKey)}`
        : `Spending — ${formatMonthShort(monthKey)}`,
      subtitle: "Spending Trends",
      startDate: `${monthKey}-01`,
      endDate: monthEndIso(monthKey),
      filterGroupId: group?.id,
      kind: "expense",
    });
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Total Spending
          </div>
          <div
            data-money="true"
            className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900"
          >
            {formatMoney(BigInt(data.totalSpending), plan)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Average Monthly Spending
          </div>
          <div
            data-money="true"
            className="mt-1 text-2xl font-bold tabular-nums text-teal-700"
          >
            {formatMoney(BigInt(data.averageMonthlySpending), plan)}
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Monthly Spending Trend
            </h3>
            <p className="text-[11px] text-slate-400">
              Click any bar or month row to inspect transactions
            </p>
          </div>
          {groups.length > 0 && (
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setChartMode("total")}
                className={`rounded-md px-2.5 py-1 font-medium ${
                  chartMode === "total"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600"
                }`}
              >
                Total
              </button>
              <button
                type="button"
                onClick={() => setChartMode("stacked")}
                className={`rounded-md px-2.5 py-1 font-medium ${
                  chartMode === "stacked"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600"
                }`}
              >
                Stacked by Group
              </button>
            </div>
          )}
        </div>
        <div className="h-80">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="label" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip
                formatter={(value, name) => [
                  formatMoney(BigInt(Math.round(Number(value) * 1000)), plan),
                  String(name),
                ]}
              />
              {chartMode === "stacked" && <Legend />}
              {avgNum > 0 && (
                <ReferenceLine
                  y={avgNum}
                  stroke="#0f766e"
                  strokeDasharray="4 4"
                  label={{
                    value: "Average",
                    position: "insideTopRight",
                    fontSize: 11,
                    fill: "#0f766e",
                  }}
                />
              )}
              {chartMode === "total" ? (
                <Bar
                  dataKey="Spending"
                  fill="#0d9488"
                  radius={[6, 6, 0, 0]}
                  className="cursor-pointer"
                  onClick={(entry) => {
                    const mk = (entry?.payload as { monthKey?: string } | undefined)
                      ?.monthKey;
                    if (mk) openMonthDrilldown(mk);
                  }}
                />
              ) : (
                groups.map((g, idx) => (
                  <Bar
                    key={g.id}
                    dataKey={`g_${g.id}`}
                    name={g.name}
                    stackId="spending"
                    fill={STACK_COLORS[idx % STACK_COLORS.length]}
                    className="cursor-pointer"
                    onClick={(entry) => {
                      const mk = (entry?.payload as { monthKey?: string } | undefined)
                        ?.monthKey;
                      if (mk) openMonthDrilldown(mk, g);
                    }}
                  />
                ))
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <h3 className="mb-3 text-sm font-semibold text-slate-900">
          Compared to Average
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="py-2">Month</th>
                <th className="py-2 text-right">Total Spending</th>
                <th className="py-2 text-right">Compared to Average</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.months.map((m) => {
                const delta = BigInt(m.deltaFromAverage);
                return (
                  <tr
                    key={m.monthKey}
                    onClick={() => openMonthDrilldown(m.monthKey)}
                    className="cursor-pointer hover:bg-teal-50/50"
                  >
                    <td className="py-2.5 font-medium text-slate-900 hover:text-teal-700 hover:underline">
                      {formatMonthShort(m.monthKey)}
                    </td>
                    <td
                      data-money="true"
                      className="py-2.5 text-right font-semibold tabular-nums text-slate-900"
                    >
                      {formatMoney(BigInt(m.totalSpending), plan)}
                    </td>
                    <td
                      data-money="true"
                      className={`py-2.5 text-right tabular-nums ${
                        delta <= 0n ? "text-emerald-700" : "text-rose-700"
                      }`}
                    >
                      {delta > 0n ? "+" : ""}
                      {formatMoney(delta, plan)}
                      {m.deltaPct !== null
                        ? ` (${m.deltaPct >= 0 ? "+" : ""}${m.deltaPct.toFixed(1)}%)`
                        : ""}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
