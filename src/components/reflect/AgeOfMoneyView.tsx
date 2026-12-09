"use client";

import React from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Clock } from "lucide-react";
import { formatMonthShort } from "@/domain/formatting";

export interface AgeOfMoneyDTO {
  currentAgeDays: number;
  points: Array<{
    monthKey: string;
    ageDays: number;
  }>;
}

export function AgeOfMoneyView({
  data,
  rangeMonths,
  onRangeChange,
}: {
  data: AgeOfMoneyDTO;
  rangeMonths: 6 | 12 | 24;
  onRangeChange: (next: 6 | 12 | 24) => void;
}) {
  const chartData = data.points.map((p) => ({
    label: formatMonthShort(p.monthKey),
    Days: p.ageDays,
  }));

  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-4">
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

        <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-8">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              Age of Money Over Time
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
                <Tooltip formatter={(val) => [`${val} days`, "Age of Money"]} />
                <Line
                  type="monotone"
                  dataKey="Days"
                  stroke="#0d9488"
                  strokeWidth={2.5}
                  dot={{ r: 4 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
