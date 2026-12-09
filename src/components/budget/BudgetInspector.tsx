"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Calendar, CheckCircle2, Target as TargetIcon, Trash2 } from "lucide-react";
import type {
  BudgetMonthViewDTO,
  CategoryBudgetRowDTO,
  PlanDTO,
} from "@/lib/types";
import { formatMoney, formatMonthLong, formatMonthShort } from "@/domain/formatting";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { apiFetch } from "@/lib/client-api";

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

export function BudgetInspector({
  plan,
  budget,
  selectedCategory,
  onReload,
}: {
  plan: PlanDTO;
  budget: BudgetMonthViewDTO;
  selectedCategory: CategoryBudgetRowDTO | null;
  onReload: () => Promise<void>;
}) {
  const [noteDraft, setNoteDraft] = useState(selectedCategory?.note ?? "");
  const [savingNote, setSavingNote] = useState(false);

  // Target editor state
  const [editingTarget, setEditingTarget] = useState(false);
  const [targetAmount, setTargetAmount] = useState<bigint>(0n);
  const [targetBehavior, setTargetBehavior] = useState<"set_aside" | "refill">(
    "set_aside",
  );
  const [targetDay, setTargetDay] = useState<number>(1);
  const [isLastDay, setIsLastDay] = useState(false);
  const [savingTarget, setSavingTarget] = useState(false);

  useEffect(() => {
    setNoteDraft(selectedCategory?.note ?? "");
    setEditingTarget(false);
    if (selectedCategory?.target) {
      setTargetAmount(BigInt(selectedCategory.target.targetAmountMilliunits));
      setTargetBehavior(
        selectedCategory.target.behavior === "refill" ? "refill" : "set_aside",
      );
      setTargetDay(selectedCategory.target.dayOfMonth ?? 1);
      setIsLastDay(selectedCategory.target.isLastDayOfMonth);
    } else {
      setTargetAmount(0n);
      setTargetBehavior("set_aside");
      setTargetDay(1);
      setIsLastDay(false);
    }
  }, [selectedCategory?.id, selectedCategory?.note, selectedCategory?.target]);

  const handleSaveNote = async () => {
    if (!selectedCategory || noteDraft === selectedCategory.note) return;
    setSavingNote(true);
    try {
      await apiFetch(
        `/api/plans/${plan.id}/categories/${selectedCategory.id}`,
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
    if (!selectedCategory || targetAmount <= 0n) return;
    setSavingTarget(true);
    try {
      await apiFetch(
        `/api/plans/${plan.id}/categories/${selectedCategory.id}/target`,
        {
          method: "PUT",
          body: JSON.stringify({
            behavior: targetBehavior,
            targetAmountMilliunits: targetAmount.toString(),
            dayOfMonth: isLastDay ? null : targetDay,
            isLastDayOfMonth: isLastDay,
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
    if (!selectedCategory) return;
    setSavingTarget(true);
    try {
      await apiFetch(
        `/api/plans/${plan.id}/categories/${selectedCategory.id}/target`,
        { method: "DELETE" },
      );
      setEditingTarget(false);
      await onReload();
    } finally {
      setSavingTarget(false);
    }
  };

  // State A: Month Overview Inspector (FR-035)
  if (!selectedCategory) {
    return (
      <aside className="hidden w-80 shrink-0 overflow-y-auto border-l border-slate-200 bg-slate-50/80 p-4 xl:block">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
            {formatMonthLong(budget.monthKey)} Summary
          </h3>
          <dl className="space-y-2.5 text-sm">
            <div className="flex justify-between">
              <dt className="text-slate-600">Left Over from Last Month</dt>
              <dd className="font-medium tabular-nums text-slate-900">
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
              <dd className="font-medium tabular-nums text-slate-900">
                {formatMoney(BigInt(budget.monthSummary.assignedInMonth), plan)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-600">Activity</dt>
              <dd className="font-medium tabular-nums text-slate-900">
                {formatMoney(BigInt(budget.monthSummary.activityInMonth), plan)}
              </dd>
            </div>
            <div className="flex justify-between border-t border-slate-100 pt-2.5">
              <dt className="font-semibold text-slate-900">Available</dt>
              <dd className="font-bold tabular-nums text-teal-700">
                {formatMoney(BigInt(budget.monthSummary.availableInMonth), plan)}
              </dd>
            </div>
          </dl>
        </div>

        {budget.futureAssignedByMonth.length > 0 && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Calendar className="h-3.5 w-3.5" />
              Assigned in Future Months
            </h3>
            <div className="space-y-1.5 text-sm">
              {budget.futureAssignedByMonth.map((f) => (
                <Link
                  key={f.monthKey}
                  href={`/plans/${plan.id}/budget/${f.monthKey}`}
                  className="flex items-center justify-between rounded-lg px-2 py-1.5 transition hover:bg-slate-50"
                >
                  <span className="font-medium text-teal-700">
                    {formatMonthLong(f.monthKey)}
                  </span>
                  <span className="font-semibold tabular-nums text-slate-900">
                    {formatMoney(BigInt(f.assigned), plan)}
                  </span>
                </Link>
              ))}
            </div>
          </div>
        )}

        <p className="mt-4 px-1 text-xs text-slate-400">
          Select any category row to inspect its balance breakdown, manage its
          Monthly Target, or edit notes.
        </p>
      </aside>
    );
  }

  // State B: Single Category Inspector (FR-038, FR-040, FR-042, FR-045)
  const available = BigInt(selectedCategory.available);
  const tEval = selectedCategory.targetEval;

  return (
    <aside className="hidden w-80 shrink-0 overflow-y-auto border-l border-slate-200 bg-slate-50/80 p-4 xl:block">
      <h2 className="mb-3 truncate text-base font-bold text-slate-900">
        {selectedCategory.name}
      </h2>

      {/* Available Balance Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Available Balance
          </span>
          <span
            className={`rounded-full px-2.5 py-0.5 text-sm font-bold tabular-nums ${
              BigInt(selectedCategory.cashOverspent) < 0n
                ? "bg-red-100 text-red-700"
                : BigInt(selectedCategory.creditOverspent) < 0n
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
            <dd className="font-medium tabular-nums text-slate-900">
              {formatMoney(BigInt(selectedCategory.carryover), plan)}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-600">Assigned This Month</dt>
            <dd className="font-medium tabular-nums text-slate-900">
              {formatMoney(BigInt(selectedCategory.assigned), plan)}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-600">
              {selectedCategory.isCreditCardPayment
                ? "Card Payments"
                : "Cash Spending"}
            </dt>
            <dd className="font-medium tabular-nums text-slate-900">
              {formatMoney(BigInt(selectedCategory.cashActivity), plan)}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-600">
              {selectedCategory.isCreditCardPayment
                ? "Budgeted Credit Spending"
                : "Credit Spending"}
            </dt>
            <dd className="font-medium tabular-nums text-slate-900">
              {formatMoney(BigInt(selectedCategory.creditActivity), plan)}
            </dd>
          </div>
        </dl>
      </div>

      {/* Monthly Target Card */}
      {!selectedCategory.isCreditCardPayment && (
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="mb-3 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <TargetIcon className="h-3.5 w-3.5 text-teal-600" />
              Monthly Target
            </span>
            {selectedCategory.target && !editingTarget && (
              <button
                type="button"
                onClick={() => setEditingTarget(true)}
                className="text-xs font-semibold text-teal-700 hover:underline"
              >
                Edit
              </button>
            )}
          </div>

          {!selectedCategory.target && !editingTarget ? (
            <div className="text-center">
              <p className="mb-3 text-xs text-slate-500">
                Set a Monthly Target to track funding progress and keep true
                expenses predictable.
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
              <div>
                <label className="mb-1 block font-medium text-slate-700">
                  I need
                </label>
                <MoneyInput
                  valueMilliunits={targetAmount}
                  formatSettings={plan}
                  onCommit={setTargetAmount}
                  onLiveChange={setTargetAmount}
                  autoFocus
                  ariaLabel="Monthly Target Amount"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm focus:border-teal-600"
                />
              </div>

              <div>
                <label className="mb-1 block font-medium text-slate-700">
                  By
                </label>
                <div className="flex items-center gap-2">
                  <select
                    disabled={isLastDay}
                    value={targetDay}
                    onChange={(e) => setTargetDay(Number(e.target.value))}
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 disabled:opacity-50"
                  >
                    {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                      <option key={d} value={d}>
                        Day {d} of the month
                      </option>
                    ))}
                  </select>
                </div>
                <label className="mt-1.5 flex items-center gap-1.5 text-slate-600">
                  <input
                    type="checkbox"
                    checked={isLastDay}
                    onChange={(e) => setIsLastDay(e.target.checked)}
                  />
                  Last day of month
                </label>
              </div>

              <div className="space-y-1.5">
                <span className="block font-medium text-slate-700">
                  Next month I want to
                </span>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 p-2 hover:bg-slate-50">
                  <input
                    type="radio"
                    name="target-behavior"
                    checked={targetBehavior === "set_aside"}
                    onChange={() => setTargetBehavior("set_aside")}
                  />
                  <span>Set aside another {formatMoney(targetAmount, plan)}</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 p-2 hover:bg-slate-50">
                  <input
                    type="radio"
                    name="target-behavior"
                    checked={targetBehavior === "refill"}
                    onChange={() => setTargetBehavior("refill")}
                  />
                  <span>Refill up to {formatMoney(targetAmount, plan)}</span>
                </label>
              </div>

              <div className="flex items-center justify-between pt-1">
                {selectedCategory.target ? (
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
                    {selectedCategory.target?.behavior === "refill"
                      ? "Refill up to "
                      : "Set aside another "}
                    {formatMoney(
                      BigInt(selectedCategory.target!.targetAmountMilliunits),
                      plan,
                    )}
                  </div>
                  <div className="mt-0.5 text-slate-500">
                    Monthly •{" "}
                    {selectedCategory.target?.isLastDayOfMonth
                      ? "Last day of month"
                      : `By day ${selectedCategory.target?.dayOfMonth ?? 1}`}
                  </div>
                  {tEval.status === "funded" && (
                    <div className="mt-1 inline-flex items-center gap-1 font-semibold text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Target Met
                    </div>
                  )}
                </div>
              </div>

              <dl className="space-y-1.5 border-t border-slate-100 pt-2.5 text-xs">
                <div className="flex justify-between">
                  <dt className="text-slate-600">Total to Assign</dt>
                  <dd className="font-medium tabular-nums text-slate-900">
                    {formatMoney(BigInt(tEval.totalToAssign), plan)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-600">Assigned So Far</dt>
                  <dd className="font-medium tabular-nums text-slate-900">
                    {formatMoney(BigInt(tEval.assignedSoFar), plan)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="font-semibold text-slate-800">To Go</dt>
                  <dd className="font-bold tabular-nums text-slate-900">
                    {formatMoney(BigInt(tEval.toGo), plan)}
                  </dd>
                </div>
              </dl>
            </div>
          )}
        </div>
      )}

      {/* Notes Card (FR-040) */}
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
          rows={4}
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
