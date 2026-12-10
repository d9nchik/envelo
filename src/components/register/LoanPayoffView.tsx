"use client";

import React, { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Calculator, Check, Landmark, Pencil, Sparkles, TrendingDown } from "lucide-react";
import type { PlanDTO, SidebarAccountDTO } from "@/lib/types";
import { compareLoanPayoff } from "@/domain/loan-engine";
import { formatMoney, formatMonthShort } from "@/domain/formatting";
import { absBigInt } from "@/domain/milliunits";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { apiFetch } from "@/lib/client-api";

export function LoanPayoffView({
  plan,
  account,
  onAccountUpdated,
}: {
  plan: PlanDTO;
  account: SidebarAccountDTO;
  onAccountUpdated: () => Promise<void>;
}) {
  const debtMilliunits = absBigInt(BigInt(account.workingBalance));

  const [editingTerms, setEditingTerms] = useState(
    account.interestRateBps === null || account.minimumPaymentMilliunits === null,
  );
  const [aprInput, setAprInput] = useState(
    account.interestRateBps !== null
      ? (account.interestRateBps / 100).toFixed(2)
      : "6.50",
  );
  const [minPayMilli, setMinPayMilli] = useState<bigint>(
    account.minimumPaymentMilliunits
      ? BigInt(account.minimumPaymentMilliunits)
      : debtMilliunits > 0n
        ? debtMilliunits / 60n
        : 500_000n,
  );
  const [savingTerms, setSavingTerms] = useState(false);

  // Interactive what-if simulator inputs
  const [extraMonthlyMilli, setExtraMonthlyMilli] = useState<bigint>(0n);
  const [oneTimeExtraMilli, setOneTimeExtraMilli] = useState<bigint>(0n);
  const [showSchedule, setShowSchedule] = useState(false);

  const effectiveBps = Math.max(
    0,
    Math.round((parseFloat(aprInput) || 0) * 100),
  );

  const comparison = useMemo(
    () =>
      compareLoanPayoff({
        balanceMilliunits: debtMilliunits,
        interestRateBps: effectiveBps,
        monthlyPaymentMilliunits: minPayMilli,
        extraMonthlyMilliunits: extraMonthlyMilli,
        oneTimeExtraMilliunits: oneTimeExtraMilli,
      }),
    [debtMilliunits, effectiveBps, minPayMilli, extraMonthlyMilli, oneTimeExtraMilli],
  );

  const chartData = useMemo(() => {
    const baseSched = comparison.baseline.schedule;
    const accSched = comparison.accelerated.schedule;
    const maxLen = Math.max(baseSched.length, accSched.length);
    if (maxLen === 0) return [];

    // Sample up to ~36 chart points for crisp rendering on 30-year mortgages
    const step = Math.max(1, Math.ceil(maxLen / 36));
    const points: Array<{
      month: string;
      Baseline: number;
      "With Extra": number;
    }> = [
      {
        month: "Now",
        Baseline: Number(debtMilliunits) / 1000,
        "With Extra": Number(
          debtMilliunits > oneTimeExtraMilli
            ? debtMilliunits - oneTimeExtraMilli
            : 0n,
        ) / 1000,
      },
    ];

    for (let i = step - 1; i < maxLen; i += step) {
      const bRow = baseSched[i];
      const aRow = accSched[i];
      const label = (bRow ?? aRow)?.monthKey ?? "";
      points.push({
        month: formatMonthShort(label),
        Baseline: bRow ? Number(bRow.remainingBalanceMilliunits) / 1000 : 0,
        "With Extra": aRow ? Number(aRow.remainingBalanceMilliunits) / 1000 : 0,
      });
    }

    const lastIdx = maxLen - 1;
    if ((lastIdx + 1) % step !== 0) {
      const bRow = baseSched[lastIdx];
      const aRow = accSched[lastIdx];
      const label = (bRow ?? aRow)?.monthKey ?? "";
      points.push({
        month: formatMonthShort(label),
        Baseline: bRow ? Number(bRow.remainingBalanceMilliunits) / 1000 : 0,
        "With Extra": aRow ? Number(aRow.remainingBalanceMilliunits) / 1000 : 0,
      });
    }

    return points;
  }, [comparison, debtMilliunits, oneTimeExtraMilli]);

  const handleSaveTerms = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTerms(true);
    try {
      await apiFetch(`/api/plans/${plan.id}/accounts/${account.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          interestRateBps: effectiveBps,
          minimumPaymentMilliunits: minPayMilli.toString(),
        }),
      });
      await onAccountUpdated();
      setEditingTerms(false);
    } finally {
      setSavingTerms(false);
    }
  };

  const formatDuration = (months: number) => {
    const yrs = Math.floor(months / 12);
    const rem = months % 12;
    if (yrs === 0) return `${rem} mo`;
    if (rem === 0) return `${yrs} yr`;
    return `${yrs} yr ${rem} mo`;
  };

  const extraMonthlySliderVal = Math.min(2000, Number(extraMonthlyMilli / 1000n));

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50/70 p-4 sm:p-6">
      <div className="mx-auto max-w-5xl space-y-5 pb-16">
        {/* Top KPI Summary Cards */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <span>Remaining Balance</span>
              <Landmark className="h-3.5 w-3.5 text-slate-400" />
            </div>
            <div
              data-money="true"
              className="mt-1.5 text-2xl font-extrabold tabular-nums text-slate-900"
            >
              {formatMoney(debtMilliunits, plan)}
            </div>
            <div className="mt-0.5 text-xs text-slate-500">
              {(effectiveBps / 100).toFixed(2)}% APR •{" "}
              <span data-money="true">
                {formatMoney(
                  comparison.baseline.monthlyInterestAtStartMilliunits,
                  plan,
                )}
              </span>
              /mo interest
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Scheduled Payoff
            </div>
            <div className="mt-1.5 text-2xl font-extrabold text-slate-900">
              {comparison.accelerated.willPayOff &&
              comparison.accelerated.payoffMonthKey
                ? formatMonthShort(comparison.accelerated.payoffMonthKey)
                : "Won't pay off"}
            </div>
            <div className="mt-0.5 text-xs text-slate-500">
              {comparison.accelerated.willPayOff
                ? formatDuration(comparison.accelerated.monthsToPayoff)
                : "Payment must exceed monthly interest"}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Total Interest Remaining
            </div>
            <div
              data-money="true"
              className="mt-1.5 text-2xl font-extrabold tabular-nums text-amber-700"
            >
              {comparison.accelerated.willPayOff
                ? formatMoney(
                    comparison.accelerated.totalInterestMilliunits,
                    plan,
                  )
                : "—"}
            </div>
            <div className="mt-0.5 text-xs text-slate-500">
              Monthly payment:{" "}
              <span data-money="true" className="font-semibold">
                {formatMoney(
                  comparison.accelerated.effectiveMonthlyPaymentMilliunits,
                  plan,
                )}
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-2xs">
            <div className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-emerald-800">
              <Sparkles className="h-3.5 w-3.5" />
              Extra Payment Savings
            </div>
            <div
              data-money="true"
              className="mt-1.5 text-2xl font-extrabold tabular-nums text-emerald-700"
            >
              {formatMoney(comparison.interestSavedMilliunits, plan)}
            </div>
            <div className="mt-0.5 text-xs font-medium text-emerald-800">
              {comparison.monthsSaved > 0
                ? `${formatDuration(comparison.monthsSaved)} faster payoff`
                : "Add extra payment below to simulate"}
            </div>
          </div>
        </div>

        {/* Loan Terms & What-If Simulator */}
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            {/* Saved Loan Terms Card */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Loan Terms</h3>
                <button
                  type="button"
                  onClick={() => setEditingTerms((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline"
                >
                  <Pencil className="h-3 w-3" />
                  {editingTerms ? "Cancel" : "Edit Terms"}
                </button>
              </div>

              {editingTerms ? (
                <form onSubmit={handleSaveTerms} className="space-y-3 text-xs">
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">
                      Interest Rate (APR %)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      value={aprInput}
                      onChange={(e) => setAprInput(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">
                      Minimum Monthly Payment
                    </label>
                    <MoneyInput
                      formatSettings={plan}
                      valueMilliunits={minPayMilli}
                      onCommit={setMinPayMilli}
                      onLiveChange={setMinPayMilli}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-right text-sm tabular-nums"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={savingTerms}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" />
                    {savingTerms ? "Saving..." : "Save Loan Terms"}
                  </button>
                </form>
              ) : (
                <dl className="space-y-2 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Interest Rate (APR)</dt>
                    <dd className="font-bold tabular-nums text-slate-900">
                      {(effectiveBps / 100).toFixed(2)}%
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Minimum Monthly Payment</dt>
                    <dd
                      data-money="true"
                      className="font-bold tabular-nums text-slate-900"
                    >
                      {formatMoney(minPayMilli, plan)}
                    </dd>
                  </div>
                </dl>
              )}
            </div>

            {/* Interactive Payoff Simulator */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <div className="mb-3 flex items-center gap-2">
                <Calculator className="h-4 w-4 text-teal-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Payoff Simulator
                </h3>
              </div>
              <div className="space-y-4 text-xs">
                <div>
                  <div className="mb-1 flex justify-between">
                    <label className="font-semibold text-slate-700">
                      Extra Monthly Payment
                    </label>
                    <span
                      data-money="true"
                      className="font-bold tabular-nums text-teal-700"
                    >
                      +{formatMoney(extraMonthlyMilli, plan)}/mo
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2000}
                    step={25}
                    value={extraMonthlySliderVal}
                    onChange={(e) =>
                      setExtraMonthlyMilli(BigInt(Number(e.target.value)) * 1000n)
                    }
                    className="w-full accent-teal-600"
                  />
                  <div className="mt-1.5 flex gap-1.5">
                    {[0, 100, 250, 500].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() =>
                          setExtraMonthlyMilli(BigInt(amt) * 1000n)
                        }
                        className={`rounded-md px-2 py-1 text-[11px] font-semibold ${
                          extraMonthlyMilli === BigInt(amt) * 1000n
                            ? "bg-teal-600 text-white"
                            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                        }`}
                      >
                        +${amt}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    One-Time Lump Sum Payment
                  </label>
                  <MoneyInput
                    formatSettings={plan}
                    valueMilliunits={oneTimeExtraMilli}
                    onCommit={setOneTimeExtraMilli}
                    onLiveChange={setOneTimeExtraMilli}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-right text-xs tabular-nums"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Payoff Comparison Chart */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs lg:col-span-7">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <TrendingDown className="h-4 w-4 text-teal-600" />
                Balance Trajectory
              </h3>
              <button
                type="button"
                onClick={() => setShowSchedule((v) => !v)}
                className="text-xs font-semibold text-teal-700 hover:underline"
              >
                {showSchedule ? "Hide Schedule" : "View Amortization Table"}
              </button>
            </div>

            {chartData.length === 0 ? (
              <div className="flex h-72 items-center justify-center text-sm text-slate-400">
                {debtMilliunits === 0n
                  ? "This loan is paid off!"
                  : "Increase monthly payment above monthly interest to project payoff."}
              </div>
            ) : (
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip
                      formatter={(val, name) => [
                        formatMoney(
                          BigInt(Math.round(Number(val) * 1000)),
                          plan,
                        ),
                        String(name),
                      ]}
                    />
                    <Legend />
                    <Area
                      type="monotone"
                      dataKey="Baseline"
                      stroke="#94a3b8"
                      fill="#e2e8f0"
                      fillOpacity={0.5}
                      strokeWidth={2}
                    />
                    <Area
                      type="monotone"
                      dataKey="With Extra"
                      stroke="#0d9488"
                      fill="#99f6e4"
                      fillOpacity={0.55}
                      strokeWidth={2.5}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>

        {/* Optional Amortization Table */}
        {showSchedule && comparison.accelerated.schedule.length > 0 && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <h3 className="mb-3 text-sm font-bold text-slate-900">
              Amortization Schedule ({comparison.accelerated.schedule.length}{" "}
              months)
            </h3>
            <div className="max-h-96 overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-3 py-2">#</th>
                    <th className="px-3 py-2">Month</th>
                    <th className="px-3 py-2 text-right">Payment</th>
                    <th className="px-3 py-2 text-right">Principal</th>
                    <th className="px-3 py-2 text-right">Interest</th>
                    <th className="px-3 py-2 text-right">Remaining</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {comparison.accelerated.schedule.map((row) => (
                    <tr key={row.monthIndex} className="hover:bg-slate-50">
                      <td className="px-3 py-2 tabular-nums text-slate-400">
                        {row.monthIndex}
                      </td>
                      <td className="px-3 py-2 font-medium text-slate-900">
                        {formatMonthShort(row.monthKey)}
                      </td>
                      <td
                        data-money="true"
                        className="px-3 py-2 text-right tabular-nums"
                      >
                        {formatMoney(row.paymentMilliunits, plan)}
                      </td>
                      <td
                        data-money="true"
                        className="px-3 py-2 text-right font-medium tabular-nums text-emerald-700"
                      >
                        {formatMoney(row.principalMilliunits, plan)}
                      </td>
                      <td
                        data-money="true"
                        className="px-3 py-2 text-right tabular-nums text-amber-700"
                      >
                        {formatMoney(row.interestMilliunits, plan)}
                      </td>
                      <td
                        data-money="true"
                        className="px-3 py-2 text-right font-bold tabular-nums text-slate-900"
                      >
                        {formatMoney(row.remainingBalanceMilliunits, plan)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
