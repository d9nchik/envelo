"use client";

import React from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { PlanDTO } from "@/lib/types";
import { formatMoney, formatMonthShort } from "@/domain/formatting";

export interface NetWorthDTO {
  currentNetWorth: string;
  currentAssets: string;
  currentDebts: string;
  changeInNetWorth: string;
  changeInNetWorthPct: number | null;
  months: Array<{
    monthKey: string;
    assets: string;
    debts: string;
    netWorth: string;
    monthlyChange: string;
    monthlyChangePct: number | null;
  }>;
}

export function NetWorthView({
  plan,
  data,
}: {
  plan: PlanDTO;
  data: NetWorthDTO;
}) {
  const chartData = data.months.map((m) => ({
    label: formatMonthShort(m.monthKey),
    Assets: Number(BigInt(m.assets)) / 1000,
    Debts: -Number(BigInt(m.debts)) / 1000,
    "Net Worth": Number(BigInt(m.netWorth)) / 1000,
    raw: m,
  }));

  const change = BigInt(data.changeInNetWorth);

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Net Worth
          </div>
          <div
            data-money="true"
            className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900"
          >
            {formatMoney(BigInt(data.currentNetWorth), plan)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Assets
          </div>
          <div
            data-money="true"
            className="mt-1 text-2xl font-bold tabular-nums text-emerald-700"
          >
            {formatMoney(BigInt(data.currentAssets), plan)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Debts
          </div>
          <div
            data-money="true"
            className="mt-1 text-2xl font-bold tabular-nums text-rose-700"
          >
            {formatMoney(BigInt(data.currentDebts), plan)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Change in Net Worth
          </div>
          <div
            data-money="true"
            className={`mt-1 text-2xl font-bold tabular-nums ${
              change >= 0n ? "text-emerald-700" : "text-rose-700"
            }`}
          >
            {change > 0n ? "+" : ""}
            {formatMoney(change, plan)}
          </div>
          {data.changeInNetWorthPct !== null && (
            <div className="text-xs text-slate-500 tabular-nums">
              {data.changeInNetWorthPct >= 0 ? "+" : ""}
              {data.changeInNetWorthPct.toFixed(1)}%
            </div>
          )}
        </div>
      </div>

      {/* Composed Bar + Line Chart */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <h3 className="mb-4 text-sm font-semibold text-slate-900">
          Assets, Debts &amp; Net Worth Over Time
        </h3>
        <div className="h-80">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="label" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip
                formatter={(value, name) => [
                  formatMoney(
                    BigInt(Math.round(Number(value) * 1000)),
                    plan,
                  ),
                  String(name),
                ]}
              />
              <Legend />
              <Bar dataKey="Assets" fill="#10b981" radius={[4, 4, 0, 0]} />
              <Bar dataKey="Debts" fill="#f43f5e" radius={[0, 0, 4, 4]} />
              <Line
                type="monotone"
                dataKey="Net Worth"
                stroke="#0f172a"
                strokeWidth={2.5}
                dot={{ r: 4 }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Monthly Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <h3 className="mb-3 text-sm font-semibold text-slate-900">
          Monthly Breakdown
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="py-2">Month</th>
                <th className="py-2 text-right">Assets</th>
                <th className="py-2 text-right">Debts</th>
                <th className="py-2 text-right">Net Worth</th>
                <th className="py-2 text-right">Monthly Change</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.months.map((m) => {
                const mc = BigInt(m.monthlyChange);
                return (
                  <tr key={m.monthKey} className="hover:bg-slate-50">
                    <td className="py-2.5 font-medium text-slate-900">
                      {formatMonthShort(m.monthKey)}
                    </td>
                    <td
                      data-money="true"
                      className="py-2.5 text-right tabular-nums text-emerald-700"
                    >
                      {formatMoney(BigInt(m.assets), plan)}
                    </td>
                    <td
                      data-money="true"
                      className="py-2.5 text-right tabular-nums text-rose-700"
                    >
                      {formatMoney(BigInt(m.debts), plan)}
                    </td>
                    <td
                      data-money="true"
                      className="py-2.5 text-right font-bold tabular-nums text-slate-900"
                    >
                      {formatMoney(BigInt(m.netWorth), plan)}
                    </td>
                    <td
                      data-money="true"
                      className={`py-2.5 text-right tabular-nums ${
                        mc >= 0n ? "text-emerald-700" : "text-rose-700"
                      }`}
                    >
                      {mc > 0n ? "+" : ""}
                      {formatMoney(mc, plan)}
                      {m.monthlyChangePct !== null
                        ? ` (${m.monthlyChangePct >= 0 ? "+" : ""}${m.monthlyChangePct.toFixed(1)}%)`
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
