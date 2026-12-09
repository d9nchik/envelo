"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  BellOff,
  Calendar,
  CheckCircle2,
  Sparkles,
  Target as TargetIcon,
  Trash2,
  Zap,
} from "lucide-react";
import type {
  AutoAssignStrategy,
  BudgetMonthViewDTO,
  CategoryBudgetRowDTO,
  PlanDTO,
} from "@/lib/types";
import type { TargetBehavior, TargetCadence } from "@/domain/target-engine";
import {
  formatMoney,
  formatMonthLong,
  formatMonthShort,
  todayIsoDate,
} from "@/domain/formatting";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { apiFetch } from "@/lib/client-api";

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

function ProgressRing({ pct, status }: { pct: number; status: string }) {
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, pct));
  const offset = circumference - (clamped / 100) * circumference;

  const strokeColor =
    status === "overspent_cash"
      ? "#dc2626"
      : status === "overspent_credit" || status === "underfunded"
        ? "#d97706"
        : status === "snoozed"
          ? "#94a3b8"
          : "#0d9488";

  return (
    <div className="relative flex h-16 w-16 shrink-0 items-center justify-center">
      <svg className="h-16 w-16 -rotate-90" viewBox="0 0 64 64">
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          stroke="#e2e8f0"
          strokeWidth="6"
        />
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="absolute text-xs font-bold tabular-nums text-slate-800">
        {clamped}%
      </span>
    </div>
  );
}

function AutoAssignPanel({
  plan,
  scopeCategories,
  onRun,
  busy,
}: {
  plan: PlanDTO;
  scopeCategories: CategoryBudgetRowDTO[];
  onRun: (strategy: AutoAssignStrategy) => Promise<void>;
  busy: boolean;
}) {
  const sum = (fn: (c: CategoryBudgetRowDTO) => bigint) =>
    scopeCategories.reduce((acc, c) => acc + fn(c), 0n);

  const previews: Array<{
    id: AutoAssignStrategy;
    label: string;
    amount: bigint;
  }> = [
    {
      id: "underfunded",
      label: "Underfunded",
      amount: sum((c) => BigInt(c.autoAssign.underfunded)),
    },
    {
      id: "assigned_last_month",
      label: "Assigned Last Month",
      amount: sum((c) => BigInt(c.autoAssign.assignedLastMonth)),
    },
    {
      id: "spent_last_month",
      label: "Spent Last Month",
      amount: sum((c) => BigInt(c.autoAssign.spentLastMonth)),
    },
    {
      id: "average_assigned",
      label: "Average Assigned",
      amount: sum((c) => BigInt(c.autoAssign.averageAssigned)),
    },
    {
      id: "average_spent",
      label: "Average Spent",
      amount: sum((c) => BigInt(c.autoAssign.averageSpent)),
    },
    {
      id: "reset_available",
      label: "Reset Available Amounts",
      amount: 0n,
    },
    {
      id: "reset_assigned",
      label: "Reset Assigned Amounts",
      amount: 0n,
    },
  ];

  return (
    <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
      <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
        <Zap className="h-3.5 w-3.5 text-teal-600" />
        Auto-Assign
      </h3>
      <div className="space-y-1.5">
        {previews.map((p) => (
          <button
            key={p.id}
            type="button"
            disabled={busy}
            onClick={() => onRun(p.id)}
            className="flex w-full items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-800 transition hover:border-teal-500 hover:bg-teal-50/60 disabled:opacity-50"
          >
            <span>{p.label}</span>
            <span
              data-money="true"
              className="font-semibold tabular-nums text-teal-700"
            >
              {formatMoney(p.amount, plan)}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function BudgetInspector({
  plan,
  budget,
  selectedCategories,
  allVisibleCategories,
  onReload,
  onRunAutoAssign,
  onToggleSnooze,
  onPlanUpdated,
}: {
  plan: PlanDTO;
  budget: BudgetMonthViewDTO;
  selectedCategories: CategoryBudgetRowDTO[];
  allVisibleCategories: CategoryBudgetRowDTO[];
  onReload: () => Promise<void>;
  onRunAutoAssign: (
    strategy: AutoAssignStrategy,
    categoryIds?: string[],
  ) => Promise<void>;
  onToggleSnooze: (categoryId: string, snoozed: boolean) => Promise<void>;
  onPlanUpdated: () => Promise<void>;
}) {
  const singleCategory =
    selectedCategories.length === 1 ? selectedCategories[0]! : null;

  const [noteDraft, setNoteDraft] = useState(singleCategory?.note ?? "");
  const [savingNote, setSavingNote] = useState(false);
  const [autoBusy, setAutoBusy] = useState(false);

  // Cost to Be Me Expected Income editor (FR-036)
  const [editingIncome, setEditingIncome] = useState(false);
  const [incomeDraft, setIncomeDraft] = useState<bigint>(
    BigInt(budget.costToBeMe.expectedMonthlyIncome),
  );

  // Unified Target editor state (Weekly / Monthly / Yearly / Custom)
  const [editingTarget, setEditingTarget] = useState(false);
  const [cadence, setCadence] = useState<TargetCadence>("monthly");
  const [behavior, setBehavior] = useState<TargetBehavior>("set_aside");
  const [targetAmount, setTargetAmount] = useState<bigint>(0n);
  const [dayOfWeek, setDayOfWeek] = useState<number>(0);
  const [dayOfMonth, setDayOfMonth] = useState<number>(1);
  const [isLastDay, setIsLastDay] = useState(false);
  const [hasDueDate, setHasDueDate] = useState(true);
  const [dueDate, setDueDate] = useState(todayIsoDate());
  const [repeatEnabled, setRepeatEnabled] = useState(false);
  const [repeatEveryN, setRepeatEveryN] = useState(3);
  const [repeatUnit, setRepeatUnit] = useState<"month" | "year">("month");
  const [savingTarget, setSavingTarget] = useState(false);

  useEffect(() => {
    setIncomeDraft(BigInt(budget.costToBeMe.expectedMonthlyIncome));
  }, [budget.costToBeMe.expectedMonthlyIncome]);

  useEffect(() => {
    setNoteDraft(singleCategory?.note ?? "");
    setEditingTarget(false);
    if (singleCategory?.target) {
      const t = singleCategory.target;
      setCadence(t.cadence);
      setBehavior(t.behavior);
      setTargetAmount(BigInt(t.targetAmountMilliunits));
      setDayOfWeek(t.dayOfWeek ?? 0);
      setDayOfMonth(t.dayOfMonth ?? 1);
      setIsLastDay(t.isLastDayOfMonth);
      setHasDueDate(Boolean(t.dueDate));
      setDueDate(t.dueDate ?? todayIsoDate());
      setRepeatEnabled(Boolean(t.repeatEveryN));
      setRepeatEveryN(t.repeatEveryN ?? 3);
      setRepeatUnit(t.repeatUnit ?? "month");
    } else {
      setCadence("monthly");
      setBehavior("set_aside");
      setTargetAmount(0n);
      setDayOfWeek(0);
      setDayOfMonth(1);
      setIsLastDay(false);
      setHasDueDate(true);
      setDueDate(todayIsoDate());
      setRepeatEnabled(false);
      setRepeatEveryN(3);
      setRepeatUnit("month");
    }
  }, [singleCategory?.id, singleCategory?.note, singleCategory?.target]);

  const handleSaveIncome = async () => {
    await apiFetch(`/api/plans/${plan.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        expectedMonthlyIncomeMilliunits: incomeDraft.toString(),
      }),
    });
    setEditingIncome(false);
    await Promise.all([onPlanUpdated(), onReload()]);
  };

  const handleSaveNote = async () => {
    if (!singleCategory || noteDraft === singleCategory.note) return;
    setSavingNote(true);
    try {
      await apiFetch(
        `/api/plans/${plan.id}/categories/${singleCategory.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ note: noteDraft }),
        },
      );
      await onReload();
    } finally {
      setSavingNote(false);
    }
  };

  const handleSaveTarget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!singleCategory || targetAmount <= 0n) return;
    setSavingTarget(true);
    try {
      const effBehavior: TargetBehavior =
        cadence !== "custom" && behavior === "balance" ? "set_aside" : behavior;
      await apiFetch(
        `/api/plans/${plan.id}/categories/${singleCategory.id}/target`,
        {
          method: "PUT",
          body: JSON.stringify({
            cadence,
            behavior: effBehavior,
            targetAmountMilliunits: targetAmount.toString(),
            dayOfWeek: cadence === "weekly" ? dayOfWeek : null,
            dayOfMonth: cadence === "monthly" && !isLastDay ? dayOfMonth : null,
            isLastDayOfMonth: cadence === "monthly" ? isLastDay : false,
            dueDate:
              cadence === "yearly" || (cadence === "custom" && hasDueDate)
                ? dueDate
                : null,
            repeatEveryN:
              cadence === "custom" && repeatEnabled ? repeatEveryN : null,
            repeatUnit:
              cadence === "custom" && repeatEnabled ? repeatUnit : null,
          }),
        },
      );
      setEditingTarget(false);
      await onReload();
    } finally {
      setSavingTarget(false);
    }
  };

  const handleDeleteTarget = async () => {
    if (!singleCategory) return;
    setSavingTarget(true);
    try {
      await apiFetch(
        `/api/plans/${plan.id}/categories/${singleCategory.id}/target`,
        { method: "DELETE" },
      );
      setEditingTarget(false);
      await onReload();
    } finally {
      setSavingTarget(false);
    }
  };

  const runScopedAuto = async (
    strategy: AutoAssignStrategy,
    ids?: string[],
  ) => {
    setAutoBusy(true);
    try {
      await onRunAutoAssign(strategy, ids);
    } finally {
      setAutoBusy(false);
    }
  };

  // STATE C: Multiple Categories Selected (FR-031)
  if (selectedCategories.length > 1) {
    const sum = (fn: (c: CategoryBudgetRowDTO) => bigint) =>
      selectedCategories.reduce((acc, c) => acc + fn(c), 0n);

    return (
      <aside className="hidden w-80 shrink-0 overflow-y-auto border-l border-slate-200 bg-slate-50/80 p-4 pb-16 xl:block">
        <h2 className="mb-3 text-base font-bold text-slate-900">
          {selectedCategories.length} Categories Selected
        </h2>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <dl className="space-y-2 text-xs">
            <div className="flex justify-between">
              <dt className="text-slate-600">Assigned</dt>
              <dd data-money="true" className="font-semibold tabular-nums">
                {formatMoney(sum((c) => BigInt(c.assigned)), plan)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-600">Activity</dt>
              <dd data-money="true" className="font-semibold tabular-nums">
                {formatMoney(sum((c) => BigInt(c.activity)), plan)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-600">Available</dt>
              <dd
                data-money="true"
                className="font-bold tabular-nums text-teal-700"
              >
                {formatMoney(sum((c) => BigInt(c.available)), plan)}
              </dd>
            </div>
            <div className="flex justify-between border-t border-slate-100 pt-2">
              <dt className="text-slate-600">Underfunded</dt>
              <dd
                data-money="true"
                className="font-bold tabular-nums text-amber-700"
              >
                {formatMoney(sum((c) => BigInt(c.autoAssign.underfunded)), plan)}
              </dd>
            </div>
          </dl>
        </div>

        <AutoAssignPanel
          plan={plan}
          scopeCategories={selectedCategories}
          busy={autoBusy}
          onRun={(s) =>
            runScopedAuto(
              s,
              selectedCategories.map((c) => c.id),
            )
          }
        />
      </aside>
    );
  }

  // STATE A: No Category Selected (Month Overview + Cost to Be Me + Global Auto-Assign)
  if (!singleCategory) {
    const targetsThis = BigInt(budget.costToBeMe.targetsThisMonth);
    const targetsNext = BigInt(budget.costToBeMe.targetsNextMonth);
    const expectedInc = BigInt(budget.costToBeMe.expectedMonthlyIncome);
    const overIncome = expectedInc > 0n && targetsThis > expectedInc;
    const nextDiff = targetsNext - targetsThis;

    return (
      <aside className="hidden w-80 shrink-0 overflow-y-auto border-l border-slate-200 bg-slate-50/80 p-4 pb-16 xl:block">
        {/* Month Summary */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
            {formatMonthLong(budget.monthKey)} Summary
          </h3>
          <dl className="space-y-2 text-xs">
            <div className="flex justify-between">
              <dt className="text-slate-600">Left Over from Last Month</dt>
              <dd data-money="true" className="font-medium tabular-nums">
                {formatMoney(
                  BigInt(budget.monthSummary.leftOverFromLastMonth),
                  plan,
                )}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-600">
                Assigned in {formatMonthShort(budget.monthKey).split(" ")[0]}
              </dt>
              <dd data-money="true" className="font-medium tabular-nums">
                {formatMoney(BigInt(budget.monthSummary.assignedInMonth), plan)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-600">Activity</dt>
              <dd data-money="true" className="font-medium tabular-nums">
                {formatMoney(BigInt(budget.monthSummary.activityInMonth), plan)}
              </dd>
            </div>
            <div className="flex justify-between border-t border-slate-100 pt-2 text-sm">
              <dt className="font-semibold text-slate-900">Available</dt>
              <dd
                data-money="true"
                className="font-bold tabular-nums text-teal-700"
              >
                {formatMoney(BigInt(budget.monthSummary.availableInMonth), plan)}
              </dd>
            </div>
          </dl>
        </div>

        {/* Cost to Be Me Widget (FR-036) */}
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="mb-2.5 flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Sparkles className="h-3.5 w-3.5 text-teal-600" />
              Cost to Be Me
            </h3>
            <button
              type="button"
              onClick={() => setEditingIncome((v) => !v)}
              className="text-[11px] font-semibold text-teal-700 hover:underline"
            >
              {editingIncome ? "Cancel" : "Edit income"}
            </button>
          </div>

          <dl className="space-y-2 text-xs">
            <div className="flex justify-between">
              <dt className="text-slate-600">
                {formatMonthShort(budget.monthKey).split(" ")[0]}&apos;s Targets
              </dt>
              <dd data-money="true" className="font-bold tabular-nums">
                {formatMoney(targetsThis, plan)}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-slate-600">Expected Income</dt>
              <dd data-money="true" className="font-semibold tabular-nums">
                {formatMoney(expectedInc, plan)}
              </dd>
            </div>
          </dl>

          {editingIncome && (
            <div className="mt-2.5 flex items-center gap-1.5">
              <MoneyInput
                valueMilliunits={incomeDraft}
                formatSettings={plan}
                onCommit={setIncomeDraft}
                onLiveChange={setIncomeDraft}
                autoFocus
                ariaLabel="Expected Monthly Income"
                className="flex-1 rounded-lg border border-teal-500 px-2 py-1 text-xs"
              />
              <button
                type="button"
                onClick={handleSaveIncome}
                className="rounded-lg bg-teal-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-700"
              >
                Save
              </button>
            </div>
          )}

          {expectedInc > 0n && (
            <div
              className={`mt-2.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium ${
                overIncome
                  ? "bg-amber-50 text-amber-800"
                  : "bg-emerald-50 text-emerald-800"
              }`}
            >
              {overIncome ? (
                <>
                  Targets exceed expected income by{" "}
                  <strong data-money="true" className="tabular-nums">
                    {formatMoney(targetsThis - expectedInc, plan)}
                  </strong>
                  .
                </>
              ) : (
                <>
                  <strong data-money="true" className="tabular-nums">
                    {formatMoney(expectedInc - targetsThis, plan)}
                  </strong>{" "}
                  left over after all targets.
                </>
              )}
            </div>
          )}

          {nextDiff !== 0n && (
            <p className="mt-2 text-[11px] text-slate-500">
              Next month&apos;s targets shift by{" "}
              <span data-money="true" className="font-semibold tabular-nums">
                {nextDiff > 0n ? "+" : ""}
                {formatMoney(nextDiff, plan)}
              </span>{" "}
              (to{" "}
              <span data-money="true" className="tabular-nums">
                {formatMoney(targetsNext, plan)}
              </span>
              ).
            </p>
          )}
        </div>

        {/* Global Auto-Assign */}
        <AutoAssignPanel
          plan={plan}
          scopeCategories={allVisibleCategories.filter(
            (c) => !c.isCreditCardPayment,
          )}
          busy={autoBusy}
          onRun={(s) => runScopedAuto(s)}
        />

        {/* Assigned in Future Months (FR-037) */}
        {budget.futureAssignedByMonth.length > 0 && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Calendar className="h-3.5 w-3.5" />
              Assigned in Future Months
            </h3>
            <div className="space-y-1 text-xs">
              {budget.futureAssignedByMonth.map((f) => (
                <Link
                  key={f.monthKey}
                  href={`/plans/${plan.id}/budget/${f.monthKey}`}
                  className="flex items-center justify-between rounded-lg px-2 py-1.5 transition hover:bg-slate-50"
                >
                  <span className="font-medium text-teal-700">
                    {formatMonthLong(f.monthKey)}
                  </span>
                  <span
                    data-money="true"
                    className="font-semibold tabular-nums text-slate-900"
                  >
                    {formatMoney(BigInt(f.assigned), plan)}
                  </span>
                </Link>
              ))}
            </div>
          </div>
        )}
      </aside>
    );
  }

  // STATE B: Single Category Selected (FR-038, FR-041–FR-046)
  const available = BigInt(singleCategory.available);
  const tEval = singleCategory.targetEval;

  const targetSummaryText = (() => {
    const t = singleCategory.target;
    if (!t) return "";
    const amtStr = formatMoney(BigInt(t.targetAmountMilliunits), plan);
    if (t.cadence === "weekly") {
      return `${t.behavior === "refill" ? "Refill up to" : "Set aside another"} ${amtStr}/wk`;
    }
    if (t.cadence === "monthly") {
      return `${t.behavior === "refill" ? "Refill up to" : "Set aside another"} ${amtStr}`;
    }
    if (t.cadence === "yearly") {
      return `${t.behavior === "refill" ? "Refill up to" : "Set aside"} ${amtStr}/yr`;
    }
    if (t.behavior === "balance") {
      return `Have a balance of ${amtStr}`;
    }
    return `${t.behavior === "refill" ? "Refill up to" : "Set aside"} ${amtStr}`;
  })();

  const targetCadenceSubtitle = (() => {
    const t = singleCategory.target;
    if (!t) return "";
    if (t.cadence === "weekly") {
      return `Weekly • Every ${WEEKDAYS[t.dayOfWeek ?? 0]} (${tEval.occurrencesInMonth ?? 4}× this month)`;
    }
    if (t.cadence === "monthly") {
      return `Monthly • ${t.isLastDayOfMonth ? "Last day of month" : `By day ${t.dayOfMonth ?? 1}`}`;
    }
    if (t.cadence === "yearly") {
      return `Yearly • Due ${t.dueDate ?? "annually"}`;
    }
    return t.dueDate
      ? `Custom • Due ${t.dueDate}${t.repeatEveryN ? ` (every ${t.repeatEveryN} ${t.repeatUnit}s)` : ""}`
      : "Custom • Eventually";
  })();

  return (
    <aside className="hidden w-80 shrink-0 overflow-y-auto border-l border-slate-200 bg-slate-50/80 p-4 pb-16 xl:block">
      <h2 className="mb-3 truncate text-base font-bold text-slate-900">
        {singleCategory.name}
      </h2>

      {/* Available Balance Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Available Balance
          </span>
          <span
            data-money="true"
            className={`rounded-full px-2.5 py-0.5 text-sm font-bold tabular-nums ${
              BigInt(singleCategory.cashOverspent) < 0n
                ? "bg-red-100 text-red-700"
                : BigInt(singleCategory.creditOverspent) < 0n
                  ? "bg-amber-100 text-amber-800"
                  : available > 0n
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-slate-100 text-slate-600"
            }`}
          >
            {formatMoney(available, plan)}
          </span>
        </div>

        <dl className="space-y-2 text-xs">
          <div className="flex justify-between">
            <dt className="text-slate-600">Cash Left Over From Last Month</dt>
            <dd data-money="true" className="font-medium tabular-nums">
              {formatMoney(BigInt(singleCategory.carryover), plan)}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-600">Assigned This Month</dt>
            <dd data-money="true" className="font-medium tabular-nums">
              {formatMoney(BigInt(singleCategory.assigned), plan)}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-600">
              {singleCategory.isCreditCardPayment
                ? "Card Payments"
                : "Cash Spending"}
            </dt>
            <dd data-money="true" className="font-medium tabular-nums">
              {formatMoney(BigInt(singleCategory.cashActivity), plan)}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-600">
              {singleCategory.isCreditCardPayment
                ? "Budgeted Credit Spending"
                : "Credit Spending"}
            </dt>
            <dd data-money="true" className="font-medium tabular-nums">
              {formatMoney(BigInt(singleCategory.creditActivity), plan)}
            </dd>
          </div>
          {BigInt(singleCategory.scheduledOutflows) > 0n && (
            <div className="flex justify-between border-t border-slate-100 pt-1.5 text-amber-700">
              <dt>Upcoming Scheduled</dt>
              <dd data-money="true" className="font-semibold tabular-nums">
                -{formatMoney(BigInt(singleCategory.scheduledOutflows), plan)}
              </dd>
            </div>
          )}
        </dl>
      </div>

      {/* Unified Target Card (Weekly / Monthly / Yearly / Custom + Snooze) */}
      {!singleCategory.isCreditCardPayment && (
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="mb-3 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <TargetIcon className="h-3.5 w-3.5 text-teal-600" />
              Target
            </span>
            {singleCategory.target && !editingTarget && (
              <button
                type="button"
                onClick={() => setEditingTarget(true)}
                className="text-xs font-semibold text-teal-700 hover:underline"
              >
                Edit Target
              </button>
            )}
          </div>

          {!singleCategory.target && !editingTarget ? (
            <div className="text-center">
              <p className="mb-3 text-xs text-slate-500">
                Set a Weekly, Monthly, Yearly, or Custom Target to keep true
                expenses on track.
              </p>
              <button
                type="button"
                onClick={() => setEditingTarget(true)}
                className="w-full rounded-lg border border-teal-600 px-3 py-2 text-xs font-semibold text-teal-700 transition hover:bg-teal-50"
              >
                + Create Target
              </button>
            </div>
          ) : editingTarget ? (
            <form onSubmit={handleSaveTarget} className="space-y-3 text-xs">
              {/* Cadence Tabs */}
              <div className="grid grid-cols-4 rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-semibold">
                {(["weekly", "monthly", "yearly", "custom"] as const).map(
                  (c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        setCadence(c);
                        if (c !== "custom" && behavior === "balance") {
                          setBehavior("set_aside");
                        }
                      }}
                      className={`rounded-md py-1 capitalize transition ${
                        cadence === c
                          ? "bg-teal-600 text-white"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {c}
                    </button>
                  ),
                )}
              </div>

              <div>
                <label className="mb-1 block font-medium text-slate-700">
                  {cadence === "custom" ? "Target Amount" : "I need"}
                </label>
                <MoneyInput
                  valueMilliunits={targetAmount}
                  formatSettings={plan}
                  onCommit={setTargetAmount}
                  onLiveChange={setTargetAmount}
                  autoFocus
                  ariaLabel="Target Amount"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm focus:border-teal-600"
                />
              </div>

              {cadence === "weekly" && (
                <div>
                  <label className="mb-1 block font-medium text-slate-700">
                    Every
                  </label>
                  <select
                    value={dayOfWeek}
                    onChange={(e) => setDayOfWeek(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  >
                    {WEEKDAYS.map((d, idx) => (
                      <option key={d} value={idx}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {cadence === "monthly" && (
                <div>
                  <label className="mb-1 block font-medium text-slate-700">
                    By
                  </label>
                  <select
                    disabled={isLastDay}
                    value={dayOfMonth}
                    onChange={(e) => setDayOfMonth(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 disabled:opacity-50"
                  >
                    {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                      <option key={d} value={d}>
                        Day {d} of the month
                      </option>
                    ))}
                  </select>
                  <label className="mt-1.5 flex items-center gap-1.5 text-slate-600">
                    <input
                      type="checkbox"
                      checked={isLastDay}
                      onChange={(e) => setIsLastDay(e.target.checked)}
                    />
                    Last day of month
                  </label>
                </div>
              )}

              {(cadence === "yearly" || cadence === "custom") && (
                <div className="space-y-2">
                  {cadence === "custom" && (
                    <label className="flex items-center gap-1.5 font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={hasDueDate}
                        onChange={(e) => setHasDueDate(e.target.checked)}
                      />
                      Target has a due date
                    </label>
                  )}
                  {(cadence === "yearly" || hasDueDate) && (
                    <div>
                      <label className="mb-1 block font-medium text-slate-700">
                        Due on
                      </label>
                      <input
                        type="date"
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                      />
                    </div>
                  )}
                  {cadence === "custom" && hasDueDate && (
                    <div className="space-y-1.5 rounded-lg bg-slate-50 p-2">
                      <label className="flex items-center gap-1.5 text-slate-700">
                        <input
                          type="checkbox"
                          checked={repeatEnabled}
                          onChange={(e) => setRepeatEnabled(e.target.checked)}
                        />
                        Repeat target
                      </label>
                      {repeatEnabled && (
                        <div className="flex items-center gap-1.5">
                          <span>Every</span>
                          <input
                            type="number"
                            min={1}
                            max={60}
                            value={repeatEveryN}
                            onChange={(e) =>
                              setRepeatEveryN(Math.max(1, Number(e.target.value)))
                            }
                            className="w-14 rounded border border-slate-300 px-1.5 py-1 text-center"
                          />
                          <select
                            value={repeatUnit}
                            onChange={(e) =>
                              setRepeatUnit(e.target.value as "month" | "year")
                            }
                            className="rounded border border-slate-300 bg-white px-2 py-1"
                          >
                            <option value="month">Month(s)</option>
                            <option value="year">Year(s)</option>
                          </select>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                <span className="block font-medium text-slate-700">
                  Target Behavior
                </span>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 p-2 hover:bg-slate-50">
                  <input
                    type="radio"
                    name="target-behavior"
                    checked={behavior === "set_aside"}
                    onChange={() => setBehavior("set_aside")}
                  />
                  <span>
                    Set aside another {formatMoney(targetAmount, plan)}
                  </span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 p-2 hover:bg-slate-50">
                  <input
                    type="radio"
                    name="target-behavior"
                    checked={behavior === "refill"}
                    onChange={() => setBehavior("refill")}
                  />
                  <span>Refill up to {formatMoney(targetAmount, plan)}</span>
                </label>
                {cadence === "custom" && (
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 p-2 hover:bg-slate-50">
                    <input
                      type="radio"
                      name="target-behavior"
                      checked={behavior === "balance"}
                      onChange={() => setBehavior("balance")}
                    />
                    <span>
                      Have a balance of {formatMoney(targetAmount, plan)}
                    </span>
                  </label>
                )}
              </div>

              <div className="flex items-center justify-between pt-1">
                {singleCategory.target ? (
                  <button
                    type="button"
                    disabled={savingTarget}
                    onClick={handleDeleteTarget}
                    className="inline-flex items-center gap-1 text-red-600 hover:underline"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditingTarget(false)}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingTarget || targetAmount <= 0n}
                    className="rounded-lg bg-teal-600 px-3 py-1.5 font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
                  >
                    Save Target
                  </button>
                </div>
              </div>
            </form>
          ) : (
            <div>
              <div className="mb-3 flex items-center gap-3">
                <ProgressRing pct={tEval.progressPct} status={tEval.status} />
                <div className="min-w-0 flex-1 text-xs">
                  <div className="font-semibold text-slate-900">
                    {targetSummaryText}
                  </div>
                  <div className="mt-0.5 text-slate-500">
                    {targetCadenceSubtitle}
                  </div>
                  {tEval.status === "funded" && (
                    <div className="mt-1 inline-flex items-center gap-1 font-semibold text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Target Met
                    </div>
                  )}
                  {singleCategory.targetSnoozed && (
                    <div className="mt-1 inline-flex items-center gap-1 font-semibold text-slate-500">
                      <BellOff className="h-3.5 w-3.5" />
                      Snoozed for {formatMonthShort(budget.monthKey)}
                    </div>
                  )}
                </div>
              </div>

              <dl className="space-y-1.5 border-t border-slate-100 pt-2.5 text-xs">
                <div className="flex justify-between">
                  <dt className="text-slate-600">Total to Assign</dt>
                  <dd data-money="true" className="font-medium tabular-nums">
                    {formatMoney(BigInt(tEval.totalToAssign), plan)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-600">Assigned So Far</dt>
                  <dd data-money="true" className="font-medium tabular-nums">
                    {formatMoney(BigInt(tEval.assignedSoFar), plan)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="font-semibold text-slate-800">To Go</dt>
                  <dd data-money="true" className="font-bold tabular-nums">
                    {formatMoney(BigInt(tEval.toGo), plan)}
                  </dd>
                </div>
              </dl>

              {/* Snooze Toggle (FR-046) */}
              <button
                type="button"
                onClick={() =>
                  onToggleSnooze(
                    singleCategory.id,
                    !singleCategory.targetSnoozed,
                  )
                }
                className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <BellOff className="h-3.5 w-3.5" />
                {singleCategory.targetSnoozed
                  ? "Unsnooze target"
                  : "Snooze target for this month (⇧Z)"}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Scoped Auto-Assign for this single category */}
      <AutoAssignPanel
        plan={plan}
        scopeCategories={[singleCategory]}
        busy={autoBusy}
        onRun={(s) => runScopedAuto(s, [singleCategory.id])}
      />

      {/* Notes Card */}
      <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Notes
          </span>
          {savingNote && (
            <span className="text-[11px] text-slate-400">Saving...</span>
          )}
        </div>
        <textarea
          rows={3}
          value={noteDraft}
          onChange={(e) => setNoteDraft(e.target.value)}
          onBlur={handleSaveNote}
          placeholder="Add a note for this category..."
          className="w-full rounded-lg border border-slate-200 p-2 text-xs text-slate-800 focus:border-teal-600 focus:outline-none"
        />
      </div>
    </aside>
  );
}
