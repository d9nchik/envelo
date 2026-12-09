"use client";

import React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { PlanDTO } from "@/lib/types";
import { formatMoney, formatMonthShort } from "@/domain/formatting";

export interface SpendingTrendsDTO {
  totalSpending: string;
  averageMonthlySpending: string;
  months: Array<{
    monthKey: string;
    totalSpending: string;
    deltaFromAverage: string;
    deltaPct: number | null;
  }>;
}

export function SpendingTrendsView({
  plan,
  data,
}: {
  plan: PlanDTO;
  data: SpendingTrendsDTO;
}) {
  const avgNum = Number(BigInt(data.averageMonthlySpending)) / 1000;
  const chartData = data.months.map((m) => ({
    label: formatMonthShort(m.monthKey),
    Spending: Number(BigInt(m.totalSpending)) / 1000,
  }));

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
        <h3 className="mb-4 text-sm font-semibold text-slate-900">
          Monthly Spending Trend
        </h3>
        <div className="h-80">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="label" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip
                formatter={(value) => [
                  formatMoney(BigInt(Math.round(Number(value) * 1000)), plan),
                  "Spending",
                ]}
              />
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
              <Bar dataKey="Spending" fill="#0d9488" radius={[6, 6, 0, 0]} />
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
                  <tr key={m.monthKey} className="hover:bg-slate-50">
                    <td className="py-2.5 font-medium text-slate-900">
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
