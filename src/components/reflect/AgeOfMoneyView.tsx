"use client";

import React from "react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Clock, ShieldCheck } from "lucide-react";
import { formatMoney, formatMonthShort } from "@/domain/formatting";
import type { BufferingLookback } from "@/domain/reports-engine";
import type { PlanDTO } from "@/lib/types";

export interface AgeOfMoneyDTO {
  currentAgeDays: number;
  points: Array<{
    monthKey: string;
    ageDays: number;
  }>;
}

export interface DaysOfBufferingDTO {
  daysOfBuffering: number | null;
  totalBudgetCash: string;
  averageDailyOutflow: string;
  totalOutflowInWindow: string;
  lookback: BufferingLookback;
  effectiveDays: number;
  startDate: string;
  endDate: string;
  points: Array<{
    monthKey: string;
    daysOfBuffering: number | null;
  }>;
}

export function AgeOfMoneyView({
  plan,
  data,
  daysOfBuffering,
  rangeMonths,
  onRangeChange,
  lookback,
  onLookbackChange,
}: {
  plan: PlanDTO;
  data: AgeOfMoneyDTO;
  daysOfBuffering: DaysOfBufferingDTO | null;
  rangeMonths: 6 | 12 | 24;
  onRangeChange: (next: 6 | 12 | 24) => void;
  lookback: BufferingLookback;
  onLookbackChange: (next: BufferingLookback) => void;
}) {
  const dobByMonth = new Map(
    (daysOfBuffering?.points ?? []).map((p) => [p.monthKey, p.daysOfBuffering]),
  );

  const chartData = data.points.map((p) => ({
    label: formatMonthShort(p.monthKey),
    "Age of Money": p.ageDays,
    "Days of Buffering": dobByMonth.get(p.monthKey) ?? null,
  }));

  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Age of Money KPI Card */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-6">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
            <Clock className="h-4 w-4 text-teal-600" />
            Current Age of Money
          </div>
          <div className="mt-2 text-4xl font-extrabold tabular-nums text-teal-700">
            {data.currentAgeDays}{" "}
            <span className="text-lg font-semibold text-slate-500">
              {data.currentAgeDays === 1 ? "day" : "days"}
            </span>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-slate-600">
            Age of Money measures how long, on average, cash sits in your
            on-budget cash accounts between earning and spending (FIFO across
            your last 10 cash outflows). Reaching 30+ days means you&apos;re
            spending last month&apos;s income.
          </p>
        </div>

        {/* Days of Buffering KPI Card (FR-119) */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <ShieldCheck className="h-4 w-4 text-indigo-600" />
              Days of Buffering
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
              {(
                [
                  ["3M", "3M"],
                  ["6M", "6M"],
                  ["12M", "12M"],
                  ["all", "All"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => onLookbackChange(id)}
                  className={`rounded-md px-2 py-0.5 font-semibold transition ${
                    lookback === id
                      ? "bg-white text-indigo-700 shadow-2xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div
            data-testid="days-of-buffering-value"
            className="mt-2 text-4xl font-extrabold tabular-nums text-indigo-700"
          >
            {daysOfBuffering && daysOfBuffering.daysOfBuffering !== null ? (
              <>
                {daysOfBuffering.daysOfBuffering}{" "}
                <span className="text-lg font-semibold text-slate-500">
                  {daysOfBuffering.daysOfBuffering === 1 ? "day" : "days"}
                </span>
              </>
            ) : (
              <span className="text-2xl text-slate-400">No outflows yet</span>
            )}
          </div>

          {daysOfBuffering && (
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
              <span>
                Budget Cash:{" "}
                <strong
                  data-money="true"
                  className="font-semibold text-slate-900 tabular-nums"
                >
                  {formatMoney(BigInt(daysOfBuffering.totalBudgetCash), plan)}
                </strong>
              </span>
              <span>
                Avg Daily Outflow:{" "}
                <strong
                  data-money="true"
                  className="font-semibold text-slate-900 tabular-nums"
                >
                  {formatMoney(
                    BigInt(daysOfBuffering.averageDailyOutflow),
                    plan,
                  )}
                  /day
                </strong>
              </span>
              <span className="text-slate-400">
                ({daysOfBuffering.effectiveDays}d window)
              </span>
            </div>
          )}

          <p className="mt-2.5 text-xs leading-relaxed text-slate-500">
            Total on-budget cash divided by your historical average daily
            outflow — immune to lump-sum paycheck distortions.
          </p>
        </div>
      </div>

      {/* Combined Trend Chart */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">
            Age of Money vs. Days of Buffering Over Time
          </h3>
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
            {(
              [
                [6, "6 Months"],
                [12, "1 Year"],
                [24, "2 Years"],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => onRangeChange(m)}
                className={`rounded-md px-2.5 py-1 font-semibold transition ${
                  rangeMonths === m
                    ? "bg-white text-teal-700 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="label" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} unit="d" />
              <Tooltip
                formatter={(val, name) => [
                  val === null || val === undefined ? "—" : `${val} days`,
                  String(name),
                ]}
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line
                type="monotone"
                dataKey="Age of Money"
                stroke="#0d9488"
                strokeWidth={2.5}
                dot={{ r: 3.5 }}
              />
              <Line
                type="monotone"
                dataKey="Days of Buffering"
                stroke="#4f46e5"
                strokeWidth={2.5}
                strokeDasharray="5 3"
                dot={{ r: 3.5 }}
                connectNulls
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
