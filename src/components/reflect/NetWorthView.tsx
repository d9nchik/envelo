"use client";

import React, { useMemo, useState } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Share2 } from "lucide-react";
import type { PlanDTO } from "@/lib/types";
import { formatMoney, formatMonthShort } from "@/domain/formatting";
import {
  ShareProgressModal,
  type ShareProgressCardConfig,
} from "./ShareProgressModal";

export interface NetWorthDTO {
  resolvedStartMonth?: string;
  resolvedEndMonth?: string;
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

type SeriesKey = "Assets" | "Debts" | "Net Worth";

export function NetWorthView({
  plan,
  data,
}: {
  plan: PlanDTO;
  data: NetWorthDTO;
}) {
  const [hiddenSeries, setHiddenSeries] = useState<Set<SeriesKey>>(
    () => new Set(),
  );
  const [shareOpen, setShareOpen] = useState(false);

  const toggleSeries = (key: SeriesKey) => {
    setHiddenSeries((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const chartData = data.months.map((m) => ({
    label: formatMonthShort(m.monthKey),
    Assets: Number(BigInt(m.assets)) / 1000,
    Debts: -Number(BigInt(m.debts)) / 1000,
    "Net Worth": Number(BigInt(m.netWorth)) / 1000,
    raw: m,
  }));

  const change = BigInt(data.changeInNetWorth);

  const shareConfig = useMemo<ShareProgressCardConfig>(() => {
    const firstMonth = data.months[0]?.monthKey;
    const lastMonth = data.months[data.months.length - 1]?.monthKey;
    const subtitle =
      firstMonth && lastMonth
        ? `${formatMonthShort(firstMonth)} – ${formatMonthShort(lastMonth)}`
        : plan.name;
    const pctStr =
      data.changeInNetWorthPct !== null
        ? `${data.changeInNetWorthPct >= 0 ? "+" : ""}${data.changeInNetWorthPct.toFixed(1)}%`
        : "Net Worth Tracked";
    const assetsBig = BigInt(data.currentAssets);
    const debtsBig = BigInt(data.currentDebts);
    const gross = assetsBig + debtsBig;
    const assetsShare =
      gross > 0n ? `${Math.round(Number((assetsBig * 100n) / gross))}%` : "0%";
    const debtsShare =
      gross > 0n ? `${Math.round(Number((debtsBig * 100n) / gross))}%` : "0%";

    return {
      eyebrow: "Net Worth Progress",
      title: plan.name,
      subtitle,
      headlineMetric: formatMoney(BigInt(data.currentNetWorth), plan),
      headlinePctOnly: pctStr,
      series: data.months.map((m) => Number(BigInt(m.netWorth)) / 1000),
      seriesLabel: "NET WORTH TREND",
      stats: [
        {
          label: "Period Change",
          value: `${change > 0n ? "+" : ""}${formatMoney(change, plan)}`,
          pctValue: pctStr,
        },
        {
          label: "Assets",
          value: formatMoney(assetsBig, plan),
          pctValue: `${assetsShare} of total`,
        },
        {
          label: "Debts",
          value: formatMoney(debtsBig, plan),
          pctValue: `${debtsShare} of total`,
        },
      ],
    };
  }, [data, plan, change]);

  const legendItems: Array<{ key: SeriesKey; color: string }> = [
    { key: "Assets", color: "#10b981" },
    { key: "Debts", color: "#f43f5e" },
    { key: "Net Worth", color: "#0f172a" },
  ];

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
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-slate-900">
            Assets, Debts &amp; Net Worth Over Time
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            {legendItems.map((item) => {
              const hidden = hiddenSeries.has(item.key);
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => toggleSeries(item.key)}
                  aria-pressed={!hidden}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                    hidden
                      ? "border-slate-200 bg-slate-50 text-slate-400 line-through"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{
                      backgroundColor: item.color,
                      opacity: hidden ? 0.3 : 1,
                    }}
                  />
                  {item.key}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
            >
              <Share2 className="h-3.5 w-3.5" />
              Share Your Progress
            </button>
          </div>
        </div>
        <div className="h-80">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="label" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip
                formatter={(value, name, item) => {
                  const raw = (
                    item as {
                      payload?: {
                        raw?: { assets: string; debts: string; netWorth: string };
                      };
                    }
                  )?.payload?.raw;
                  const label = String(name);
                  let milli: bigint;
                  if (raw && label === "Debts") {
                    milli = BigInt(raw.debts);
                  } else if (raw && label === "Assets") {
                    milli = BigInt(raw.assets);
                  } else if (raw && label === "Net Worth") {
                    milli = BigInt(raw.netWorth);
                  } else {
                    const num =
                      label === "Debts"
                        ? Math.abs(Number(value))
                        : Number(value);
                    milli = BigInt(Math.round(num * 1000));
                  }
                  return [formatMoney(milli, plan), label];
                }}
              />
              <Bar
                dataKey="Assets"
                fill="#10b981"
                radius={[4, 4, 0, 0]}
                hide={hiddenSeries.has("Assets")}
              />
              <Bar
                dataKey="Debts"
                fill="#f43f5e"
                radius={[0, 0, 4, 4]}
                hide={hiddenSeries.has("Debts")}
              />
              <Line
                type="monotone"
                dataKey="Net Worth"
                stroke="#0f172a"
                strokeWidth={2.5}
                dot={{ r: 4 }}
                hide={hiddenSeries.has("Net Worth")}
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

      <ShareProgressModal
        open={shareOpen}
        onOpenChange={setShareOpen}
        config={shareConfig}
      />
    </div>
  );
}
