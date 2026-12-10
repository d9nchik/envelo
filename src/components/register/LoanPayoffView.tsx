"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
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
import {
  Calculator,
  Check,
  CreditCard,
  Landmark,
  Link2,
  Pencil,
  Share2,
  Sparkles,
  Target,
  TrendingDown,
} from "lucide-react";
import type {
  CategoryOptionDTO,
  PlanDTO,
  SidebarAccountDTO,
} from "@/lib/types";
import { compareLoanPayoff } from "@/domain/loan-engine";
import { getCurrencyInfo } from "@/domain/currencies";
import {
  currentMonthKey,
  formatMoney,
  formatMonthShort,
} from "@/domain/formatting";
import { absBigInt } from "@/domain/milliunits";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { useToast } from "@/components/ui/UiFeedbackProvider";
import {
  ShareProgressModal,
  type ShareProgressCardConfig,
} from "@/components/reflect/ShareProgressModal";
import { apiFetch } from "@/lib/client-api";

export function LoanPayoffView({
  plan,
  account,
  categories = [],
  onRecordPayment,
  onAddActivity,
  onAccountUpdated,
}: {
  plan: PlanDTO;
  account: SidebarAccountDTO;
  categories?: CategoryOptionDTO[];
  onRecordPayment?: () => void;
  onAddActivity?: () => void;
  onAccountUpdated: () => Promise<void>;
}) {
  const { toast } = useToast();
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
  const [escrowMilli, setEscrowMilli] = useState<bigint>(
    account.escrowMilliunits ? BigInt(account.escrowMilliunits) : 0n,
  );
  const [pairedCatId, setPairedCatId] = useState<string>(
    account.pairedCategoryId ?? "",
  );
  const [savingTerms, setSavingTerms] = useState(false);
  const [creatingTarget, setCreatingTarget] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);

  // Interactive what-if simulator inputs
  const [extraMonthlyMilli, setExtraMonthlyMilli] = useState<bigint>(0n);
  const [oneTimeExtraMilli, setOneTimeExtraMilli] = useState<bigint>(0n);
  const [showSchedule, setShowSchedule] = useState(false);

  const syncTermsFromAccount = React.useCallback(() => {
    const absDebt = absBigInt(BigInt(account.workingBalance));
    setEditingTerms(
      account.interestRateBps === null ||
        account.minimumPaymentMilliunits === null,
    );
    setAprInput(
      account.interestRateBps !== null
        ? (account.interestRateBps / 100).toFixed(2)
        : "6.50",
    );
    setMinPayMilli(
      account.minimumPaymentMilliunits
        ? BigInt(account.minimumPaymentMilliunits)
        : absDebt > 0n
          ? absDebt / 60n
          : 500_000n,
    );
    setEscrowMilli(
      account.escrowMilliunits ? BigInt(account.escrowMilliunits) : 0n,
    );
    setPairedCatId(account.pairedCategoryId ?? "");
  }, [
    account.workingBalance,
    account.interestRateBps,
    account.minimumPaymentMilliunits,
    account.escrowMilliunits,
    account.pairedCategoryId,
  ]);

  // FR-140: Sync LoanPayoffView state whenever account prop changes
  useEffect(() => {
    syncTermsFromAccount();
  }, [account.id, syncTermsFromAccount]);

  useEffect(() => {
    setExtraMonthlyMilli(0n);
    setOneTimeExtraMilli(0n);
    setShowSchedule(false);
  }, [account.id]);

  const currencySymbol = getCurrencyInfo(plan.currencyCode).symbol;
  const formatExtraChip = (amt: number) => {
    if (plan.currencyPlacement === "hidden") return `+${amt}`;
    if (plan.currencyPlacement === "after") return `+${amt} ${currencySymbol}`;
    return `+${currencySymbol}${amt}`;
  };

  const effectiveBps = Math.max(
    0,
    Math.round((parseFloat(aprInput) || 0) * 100),
  );

  const pairedCategory = useMemo(
    () =>
      account.pairedCategoryId
        ? categories.find((c) => c.id === account.pairedCategoryId) ?? null
        : null,
    [account.pairedCategoryId, categories],
  );

  const nonSystemCategories = useMemo(
    () => categories.filter((c) => !c.isRta && !c.isCreditCardPayment),
    [categories],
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

    const step = Math.max(1, Math.ceil(maxLen / 36));
    const points: Array<{
      month: string;
      Baseline: number;
      "With Extra": number;
    }> = [
      {
        month: "Now",
        Baseline: Number(debtMilliunits) / 1000,
        "With Extra":
          Number(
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
          escrowMilliunits: escrowMilli > 0n ? escrowMilli.toString() : null,
          pairedCategoryId: pairedCatId || null,
        }),
      });
      await onAccountUpdated();
      setEditingTerms(false);
      toast({ title: "Loan terms updated", tone: "success" });
    } finally {
      setSavingTerms(false);
    }
  };

  const handleCreateDebtTarget = async () => {
    if (!pairedCategory) return;
    const totalMonthly = minPayMilli + escrowMilli + extraMonthlyMilli;
    if (totalMonthly <= 0n) return;
    setCreatingTarget(true);
    try {
      await apiFetch(
        `/api/plans/${plan.id}/categories/${pairedCategory.id}/target`,
        {
          method: "PUT",
          body: JSON.stringify({
            cadence: "monthly",
            behavior: "debt_pay_monthly",
            targetAmountMilliunits: totalMonthly.toString(),
          }),
        },
      );
      await onAccountUpdated();
      toast({
        title: `Debt payment target set on ${pairedCategory.name}`,
        description: `${formatMoney(totalMonthly, plan)} / month`,
        tone: "success",
      });
    } finally {
      setCreatingTarget(false);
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
  const totalMonthlyRequired = minPayMilli + escrowMilli;
  const interestSavedPct =
    comparison.baseline.totalInterestMilliunits > 0n
      ? (
          (Number(comparison.interestSavedMilliunits) /
            Number(comparison.baseline.totalInterestMilliunits)) *
          100
        ).toFixed(1)
      : "0.0";

  const shareConfig: ShareProgressCardConfig = {
    eyebrow: "Loan Payoff Plan",
    title: account.name,
    subtitle:
      comparison.accelerated.willPayOff && comparison.accelerated.payoffMonthKey
        ? `Projected Debt-Free: ${formatMonthShort(comparison.accelerated.payoffMonthKey)}`
        : `${(effectiveBps / 100).toFixed(2)}% APR Loan`,
    headlineMetric:
      comparison.interestSavedMilliunits > 0n
        ? `${formatMoney(comparison.interestSavedMilliunits, plan)} saved`
        : `${formatMoney(debtMilliunits, plan)} remaining`,
    headlinePctOnly:
      comparison.interestSavedMilliunits > 0n
        ? `${interestSavedPct}% interest saved`
        : comparison.accelerated.willPayOff
          ? `${formatDuration(comparison.accelerated.monthsToPayoff)} to debt-free`
          : "In Progress",
    stats: [
      {
        label: "Payoff Timeline",
        value: comparison.accelerated.willPayOff
          ? formatDuration(comparison.accelerated.monthsToPayoff)
          : "—",
        pctValue: comparison.accelerated.willPayOff
          ? formatDuration(comparison.accelerated.monthsToPayoff)
          : "—",
      },
      {
        label: "Time Saved",
        value:
          comparison.monthsSaved > 0
            ? formatDuration(comparison.monthsSaved)
            : "Baseline",
        pctValue:
          comparison.monthsSaved > 0
            ? `${formatDuration(comparison.monthsSaved)} faster`
            : "On schedule",
      },
      {
        label: "APR",
        value: `${(effectiveBps / 100).toFixed(2)}%`,
        pctValue: `${(effectiveBps / 100).toFixed(2)}%`,
      },
    ],
    series:
      chartData.length >= 2
        ? chartData.map((p) => p["With Extra"])
        : [Number(debtMilliunits) / 1000, 0],
    seriesLabel: "Projected Balance Trajectory",
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50/70 p-4 sm:p-6">
      <div className="mx-auto max-w-5xl space-y-5 pb-16">
        {/* Top Action Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-slate-500">
            Track principal, interest, escrow, and extra-payment savings.
          </div>
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50"
          >
            <Share2 className="h-3.5 w-3.5 text-teal-600" />
            Share Your Progress
          </button>
        </div>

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
              Monthly P&amp;I:{" "}
              <span data-money="true" className="font-semibold">
                {formatMoney(
                  comparison.accelerated.effectiveMonthlyPaymentMilliunits,
                  plan,
                )}
              </span>
              {escrowMilli > 0n && (
                <>
                  {" "}
                  +{" "}
                  <span data-money="true" className="font-semibold">
                    {formatMoney(escrowMilli, plan)}
                  </span>{" "}
                  escrow
                </>
              )}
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

        {/* FR-096: Paired Plan Category Card */}
        <div className="rounded-2xl border border-teal-200 bg-white p-5 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                <Link2 className="h-4 w-4" />
              </div>
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-teal-700">
                  Paired Plan Category
                </div>
                {pairedCategory ? (
                  <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-900">
                    <Link
                      href={`/plans/${plan.id}/budget/${currentMonthKey()}?categoryId=${pairedCategory.id}`}
                      className="hover:text-teal-700 hover:underline"
                    >
                      {pairedCategory.groupName}: {pairedCategory.name}
                    </Link>
                    {pairedCategory.availableMilliunits !== undefined && (
                      <span
                        data-money="true"
                        className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${
                          BigInt(pairedCategory.availableMilliunits) > 0n
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {formatMoney(
                          BigInt(pairedCategory.availableMilliunits),
                          plan,
                        )}{" "}
                        Available
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="text-xs text-slate-500">
                    No category paired yet. Pair a budget category to budget
                    monthly loan payments and auto-track targets.
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {pairedCategory ? (
                <>
                  <button
                    type="button"
                    disabled={creatingTarget || totalMonthlyRequired <= 0n}
                    onClick={handleCreateDebtTarget}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-teal-600 bg-white px-3 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50 disabled:opacity-50"
                  >
                    <Target className="h-3.5 w-3.5" />
                    {creatingTarget
                      ? "Saving Target..."
                      : "Create Debt Payment Target"}
                  </button>
                  {onRecordPayment && (
                    <button
                      type="button"
                      onClick={onRecordPayment}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                    >
                      <CreditCard className="h-3.5 w-3.5" />
                      Record Payment
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setEditingTerms(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  Pair with Category
                </button>
              )}
              {onAddActivity && (
                <button
                  type="button"
                  onClick={onAddActivity}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Add Activity
                </button>
              )}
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
                  onClick={() => {
                    if (editingTerms) {
                      syncTermsFromAccount();
                      setEditingTerms(false);
                    } else {
                      setEditingTerms(true);
                    }
                  }}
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
                      Minimum Monthly Payment (Principal &amp; Interest)
                    </label>
                    <MoneyInput
                      formatSettings={plan}
                      valueMilliunits={minPayMilli}
                      onCommit={setMinPayMilli}
                      onLiveChange={setMinPayMilli}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-right text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">
                      Monthly Escrow / Fees (optional)
                    </label>
                    <MoneyInput
                      formatSettings={plan}
                      valueMilliunits={escrowMilli}
                      onCommit={(v) => setEscrowMilli(absBigInt(v))}
                      onLiveChange={(v) => setEscrowMilli(absBigInt(v))}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-right text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">
                      Paired Plan Category
                    </label>
                    <select
                      value={pairedCatId}
                      onChange={(e) => setPairedCatId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                    >
                      <option value="">— None —</option>
                      {nonSystemCategories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.groupName}: {c.name}
                        </option>
                      ))}
                    </select>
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
                    <dt className="text-slate-500">
                      Minimum Payment (P&amp;I)
                    </dt>
                    <dd
                      data-money="true"
                      className="font-bold tabular-nums text-slate-900"
                    >
                      {formatMoney(minPayMilli, plan)}
                    </dd>
                  </div>
                  {escrowMilli > 0n && (
                    <>
                      <div className="flex justify-between">
                        <dt className="text-slate-500">
                          Monthly Escrow &amp; Fees
                        </dt>
                        <dd
                          data-money="true"
                          className="font-bold tabular-nums text-slate-900"
                        >
                          {formatMoney(escrowMilli, plan)}
                        </dd>
                      </div>
                      <div className="flex justify-between border-t border-slate-100 pt-2">
                        <dt className="font-semibold text-slate-700">
                          Total Monthly Payment
                        </dt>
                        <dd
                          data-money="true"
                          className="font-extrabold tabular-nums text-teal-700"
                        >
                          {formatMoney(totalMonthlyRequired, plan)}
                        </dd>
                      </div>
                    </>
                  )}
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
                        {formatExtraChip(amt)}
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

      <ShareProgressModal
        open={shareOpen}
        onOpenChange={setShareOpen}
        config={shareConfig}
      />
    </div>
  );
}
