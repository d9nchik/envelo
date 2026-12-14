"use client";

import React, { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  AlertTriangle,
  BellOff,
  Calculator,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CreditCard,
  EyeOff,
  Landmark,
  Sparkles,
  Target as TargetIcon,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import type {
  AutoAssignStrategy,
  BudgetMonthViewDTO,
  CategoryBudgetRowDTO,
  PlanDTO,
  SidebarAccountDTO,
} from "@/lib/types";
import type { TargetBehavior, TargetCadence } from "@/domain/target-engine";
import {
  formatMoney,
  formatMonthLong,
  formatMonthShort,
  todayIsoDate,
} from "@/domain/formatting";
import { absBigInt } from "@/domain/milliunits";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { MoveMoneyPopover } from "@/components/budget/MoveMoneyPopover";
import type { RecordPaymentPayload } from "@/components/register/RecordPaymentModal";
import { usePlan } from "@/components/shell/PlanProvider";
import { apiFetch } from "@/lib/client-api";

const RecordPaymentModal = dynamic(
  () =>
    import("@/components/register/RecordPaymentModal").then(
      (m) => m.RecordPaymentModal,
    ),
  { ssr: false },
);

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

function formatReadableDueDate(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return isoDate;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function ProgressRing({
  pct,
  status,
  size = "md",
}: {
  pct: number;
  status: string;
  size?: "md" | "lg";
}) {
  const isLg = size === "lg";
  const radius = isLg ? 38 : 26;
  const viewBox = isLg ? "0 0 96 96" : "0 0 64 64";
  const center = isLg ? 48 : 32;
  const strokeWidth = isLg ? 8 : 6;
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
          : "#10b981";

  return (
    <div
      className={`relative flex shrink-0 items-center justify-center ${
        isLg ? "h-24 w-24" : "h-16 w-16"
      }`}
    >
      <svg
        className={`-rotate-90 ${isLg ? "h-24 w-24" : "h-16 w-16"}`}
        viewBox={viewBox}
      >
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke="#e2e8f0"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <span
        className={`absolute font-bold tabular-nums text-slate-900 ${
          isLg ? "text-base" : "text-xs"
        }`}
      >
        {clamped}%
      </span>
    </div>
  );
}

const RECLAIM_STRATEGIES = new Set<AutoAssignStrategy>([
  "reduce_overfunding",
  "reset_available",
  "reset_assigned",
]);

function AutoAssignPanel({
  plan,
  scopeCategories,
  readyToAssign,
  isCreditCard = false,
  onRun,
  busy,
}: {
  plan: PlanDTO;
  scopeCategories: CategoryBudgetRowDTO[];
  readyToAssign: bigint;
  isCreditCard?: boolean;
  onRun: (strategy: AutoAssignStrategy) => Promise<void>;
  busy: boolean;
}) {
  const sum = (fn: (c: CategoryBudgetRowDTO) => bigint) =>
    scopeCategories.reduce((acc, c) => acc + fn(c), 0n);

  // FR-091 / FR-133: Net delta returned to Ready to Assign (negating delta = +reclaimed)
  const reduceOverfundingNet = sum(
    (c) => -BigInt(c.autoAssign.reduceOverfundingDelta ?? "0"),
  );
  const resetAvailableNet = sum((c) => -BigInt(c.autoAssign.resetAvailableDelta));
  const resetAssignedNet = sum((c) => -BigInt(c.autoAssign.resetAssignedDelta));
  const isRtaNegative = readyToAssign < 0n;

  const previews: Array<{
    id: AutoAssignStrategy;
    label: string;
    amount: bigint;
    isReset?: boolean;
  }> = isCreditCard
    ? [
        {
          id: "underfunded",
          label: "Underfunded",
          amount: sum((c) => BigInt(c.autoAssign.underfunded)),
        },
        {
          id: "paid_last_month",
          label: "Paid Last Month",
          amount: sum((c) => BigInt(c.autoAssign.paidLastMonth ?? "0")),
        },
        {
          id: "average_paid",
          label: "Average Paid",
          amount: sum((c) => BigInt(c.autoAssign.averagePaid ?? "0")),
        },
        {
          id: "assigned_last_month",
          label: "Assigned Last Month",
          amount: sum((c) => BigInt(c.autoAssign.assignedLastMonth)),
        },
        {
          id: "reduce_overfunding",
          label: "Reduce Overfunding",
          amount: reduceOverfundingNet,
          isReset: true,
        },
        {
          id: "reset_available",
          label: "Reset Available Amounts",
          amount: resetAvailableNet,
          isReset: true,
        },
        {
          id: "reset_assigned",
          label: "Reset Assigned Amounts",
          amount: resetAssignedNet,
          isReset: true,
        },
      ]
    : [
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
          id: "reduce_overfunding",
          label: "Reduce Overfunding",
          amount: reduceOverfundingNet,
          isReset: true,
        },
        {
          id: "reset_available",
          label: "Reset Available Amounts",
          amount: resetAvailableNet,
          isReset: true,
        },
        {
          id: "reset_assigned",
          label: "Reset Assigned Amounts",
          amount: resetAssignedNet,
          isReset: true,
        },
      ];

  return (
    <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
      <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
        <Zap className="h-3.5 w-3.5 text-teal-600" />
        Auto-Assign
      </h3>
      {isRtaNegative && (
        <p className="mb-2 rounded-lg bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">
          Ready to Assign is negative. Use Reduce Overfunding or Reset strategies
          to reclaim funds first.
        </p>
      )}
      <div className="space-y-1.5">
        {previews.map((p) => {
          const blockedByNegativeRta =
            isRtaNegative && !RECLAIM_STRATEGIES.has(p.id);
          return (
            <button
              key={p.id}
              type="button"
              disabled={busy || blockedByNegativeRta}
              title={
                blockedByNegativeRta
                  ? "Fix negative Ready to Assign before assigning more money."
                  : undefined
              }
              onClick={() => onRun(p.id)}
              className="flex w-full items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-800 transition hover:border-teal-500 hover:bg-teal-50/60 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <span>{p.label}</span>
              <span
                data-money="true"
                className={`font-semibold tabular-nums ${
                  p.isReset && p.amount > 0n
                    ? "text-emerald-700"
                    : p.isReset && p.amount < 0n
                      ? "text-rose-700"
                      : "text-teal-700"
                }`}
              >
                {p.isReset && p.amount > 0n ? "+" : ""}
                {formatMoney(p.amount, plan)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export const BudgetInspector = React.memo(function BudgetInspector({
  plan,
  accounts,
  budget,
  selectedCategories,
  allVisibleCategories,
  uncategorizedSelected = false,
  mode = "docked",
  onClose,
  onReload,
  onMoveMoney,
  onRunAutoAssign,
  onToggleSnooze,
  onPlanUpdated,
  onOpenActivity,
  onHideCategory,
  onDeleteCategory,
}: {
  plan: PlanDTO;
  accounts: SidebarAccountDTO[];
  budget: BudgetMonthViewDTO;
  selectedCategories: CategoryBudgetRowDTO[];
  allVisibleCategories: CategoryBudgetRowDTO[];
  uncategorizedSelected?: boolean;
  mode?: "docked" | "drawer";
  onClose?: () => void;
  onReload: () => Promise<void>;
  onMoveMoney: (params: {
    sourceCategoryId: string | null;
    targetCategoryId: string | null;
    amountMilliunits: bigint;
  }) => Promise<void>;
  onRunAutoAssign: (
    strategy: AutoAssignStrategy,
    categoryIds?: string[],
  ) => Promise<void>;
  onToggleSnooze: (categoryId: string, snoozed: boolean) => Promise<void>;
  onPlanUpdated: () => Promise<void>;
  onOpenActivity?: (cat: CategoryBudgetRowDTO) => void;
  onHideCategory?: (cat: CategoryBudgetRowDTO) => void;
  onDeleteCategory?: (cat: CategoryBudgetRowDTO) => void;
}) {
  const { refreshAccounts, pushCommand, bumpDataVersion } = usePlan();
  const singleCategory =
    selectedCategories.length === 1 ? selectedCategories[0]! : null;
  const isDebtTargetCategory = Boolean(
    singleCategory &&
      (singleCategory.isCreditCardPayment ||
        singleCategory.pairedLoan ||
        singleCategory.target?.behavior === "debt_pay_monthly" ||
        singleCategory.target?.behavior === "debt_payoff_by_date"),
  );
  const readyToAssign = BigInt(budget.readyToAssign);

  const [noteDraft, setNoteDraft] = useState(singleCategory?.note ?? "");
  const [savingNote, setSavingNote] = useState(false);
  const [autoBusy, setAutoBusy] = useState(false);

  // FR-092: Collapsible breakdowns for Credit Card Payment Inspector
  const [ccBalanceExpanded, setCcBalanceExpanded] = useState(false);
  const [ccAvailExpanded, setCcAvailExpanded] = useState(true);
  const [recordPayAccount, setRecordPayAccount] =
    useState<SidebarAccountDTO | null>(null);
  const [recordPaySuggested, setRecordPaySuggested] = useState<bigint>(0n);
  const [recordPayLoanCatId, setRecordPayLoanCatId] = useState<string | null>(
    null,
  );

  // Cost to Be Me Expected Income editor (FR-036)
  const [editingIncome, setEditingIncome] = useState(false);
  const [incomeDraft, setIncomeDraft] = useState<bigint>(
    BigInt(budget.costToBeMe.expectedMonthlyIncome),
  );

  // Unified Target editor state (Weekly / Monthly / Yearly / Custom + CC Debt Paydown)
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
    } else if (singleCategory?.isCreditCardPayment) {
      setCadence("monthly");
      setBehavior("debt_payoff_by_date");
      setTargetAmount(0n);
      setHasDueDate(true);
      setDueDate(todayIsoDate());
    } else if (singleCategory?.pairedLoan) {
      setCadence("monthly");
      setBehavior("debt_pay_monthly");
      setTargetAmount(
        BigInt(singleCategory.pairedLoan.minimumPaymentMilliunits ?? "0") +
          BigInt(singleCategory.pairedLoan.escrowMilliunits ?? "0"),
      );
      setHasDueDate(true);
      setDueDate(todayIsoDate());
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
  }, [
    singleCategory?.id,
    singleCategory?.note,
    singleCategory?.target,
    singleCategory?.isCreditCardPayment,
    singleCategory?.pairedLoan,
  ]);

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
    if (!singleCategory) return;
    const isPayoffByDate = behavior === "debt_payoff_by_date";
    if (!isPayoffByDate && targetAmount <= 0n) return;
    setSavingTarget(true);
    try {
      const effBehavior: TargetBehavior = isDebtTargetCategory
        ? behavior === "debt_pay_monthly"
          ? "debt_pay_monthly"
          : "debt_payoff_by_date"
        : cadence !== "custom" && behavior === "balance"
          ? "set_aside"
          : behavior;

      await apiFetch(
        `/api/plans/${plan.id}/categories/${singleCategory.id}/target`,
        {
          method: "PUT",
          body: JSON.stringify({
            cadence: isDebtTargetCategory ? "monthly" : cadence,
            behavior: effBehavior,
            targetAmountMilliunits: isPayoffByDate ? "0" : targetAmount.toString(),
            dayOfWeek: cadence === "weekly" ? dayOfWeek : null,
            dayOfMonth: cadence === "monthly" && !isLastDay ? dayOfMonth : null,
            isLastDayOfMonth: cadence === "monthly" ? isLastDay : false,
            dueDate:
              isPayoffByDate ||
              cadence === "yearly" ||
              (cadence === "custom" && hasDueDate)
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

  const wrapShell = (title: string, content: React.ReactNode) => {
    const inner = (
      <>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="truncate text-base font-bold text-slate-900">
            {title}
          </h2>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Inspector"
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        {content}

        {recordPayAccount && (
          <RecordPaymentModal
            open={Boolean(recordPayAccount)}
            onOpenChange={(open) => {
              if (!open) setRecordPayAccount(null);
            }}
            plan={plan}
            accounts={accounts}
            targetAccount={recordPayAccount}
            suggestedAmountMilliunits={recordPaySuggested}
            categoryIdForLoan={recordPayLoanCatId}
            onRecorded={async (
              createdTxId: string,
              payload: RecordPaymentPayload,
            ) => {
              const acctName = recordPayAccount.name;
              let currentId = createdTxId;
              pushCommand({
                label: `Record Payment to ${acctName}`,
                undo: async () => {
                  await apiFetch(
                    `/api/plans/${plan.id}/transactions/${currentId}?confirmReconciledEdit=true`,
                    { method: "DELETE" },
                  );
                  await Promise.all([onReload(), refreshAccounts()]);
                  bumpDataVersion();
                },
                redo: async () => {
                  const recreated = await apiFetch<{ id: string }>(
                    `/api/plans/${plan.id}/transactions`,
                    {
                      method: "POST",
                      body: JSON.stringify(payload),
                    },
                  );
                  currentId = recreated.id;
                  await Promise.all([onReload(), refreshAccounts()]);
                  bumpDataVersion();
                },
              });
              await Promise.all([onReload(), refreshAccounts()]);
              bumpDataVersion();
            }}
          />
        )}
      </>
    );

    if (mode === "drawer") {
      return (
        <div className="fixed inset-0 z-50 flex flex-col justify-end md:flex-row md:justify-end">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px]"
            onClick={onClose}
          />
          <aside
            aria-label="Budget Inspector"
            className="relative z-10 flex max-h-[88dvh] w-full flex-col overflow-y-auto rounded-t-3xl border-t border-slate-200 bg-slate-50 p-4 shadow-2xl md:h-full md:max-h-none md:w-96 md:rounded-none md:border-t-0 md:border-l"
            style={{
              paddingBottom: "max(2rem, env(safe-area-inset-bottom))",
            }}
          >
            <div className="mx-auto mb-2.5 h-1 w-10 shrink-0 rounded-full bg-slate-300 md:hidden" />
            {inner}
          </aside>
        </div>
      );
    }

    return (
      <aside
        aria-label="Budget Inspector"
        className="w-80 shrink-0 overflow-y-auto border-l border-slate-200 bg-slate-50/80 p-4 pb-16"
      >
        {inner}
      </aside>
    );
  };

  // FR-132: Virtual Uncategorized Transactions Row Selected
  if (uncategorizedSelected && budget.uncategorized.count > 0) {
    const uncat = budget.uncategorized;
    const uncatCashOver = BigInt(uncat.cashOverspent);
    const uncatCreditOver = BigInt(uncat.creditOverspent);
    const uncatAvail = BigInt(uncat.available);
    return wrapShell(
      "Uncategorized Transactions",
      <div className="space-y-4">
        <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4 shadow-xs">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-rose-800">
              <AlertTriangle className="h-3.5 w-3.5" />
              Needs Categorization ({uncat.count})
            </span>
            <span
              data-money="true"
              className="rounded-full bg-rose-100 px-2.5 py-0.5 text-sm font-bold tabular-nums text-rose-700"
            >
              {formatMoney(uncatAvail, plan)}
            </span>
          </div>
          <p className="text-xs leading-relaxed text-rose-900">
            Uncategorized transactions on on-budget accounts still affect your
            plan. Until you assign a category, uncategorized cash spending (
            <strong data-money="true" className="tabular-nums">
              {formatMoney(absBigInt(uncatCashOver), plan)}
            </strong>
            ) will be deducted from next month&apos;s{" "}
            <strong>Ready to Assign</strong>
            {uncatCreditOver < 0n ? (
              <>
                {" "}
                and uncategorized credit spending (
                <strong data-money="true" className="tabular-nums">
                  {formatMoney(absBigInt(uncatCreditOver), plan)}
                </strong>
                ) creates credit card debt
              </>
            ) : null}
            .
          </p>
          <Link
            href={`/plans/${plan.id}/accounts/all?search=is%3Auncategorized`}
            className="mt-3 inline-flex w-full items-center justify-center rounded-lg bg-rose-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-rose-700"
          >
            Categorize in Register
          </Link>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <dl className="space-y-2 text-xs">
            <div className="flex justify-between">
              <dt className="text-slate-600">Cash Activity</dt>
              <dd data-money="true" className="font-medium tabular-nums">
                {formatMoney(BigInt(uncat.cashActivity), plan)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-600">Credit Activity</dt>
              <dd data-money="true" className="font-medium tabular-nums">
                {formatMoney(BigInt(uncat.creditActivity), plan)}
              </dd>
            </div>
            <div className="flex justify-between border-t border-slate-100 pt-2 font-semibold">
              <dt className="text-slate-800">Total Activity</dt>
              <dd data-money="true" className="tabular-nums text-rose-700">
                {formatMoney(BigInt(uncat.activity), plan)}
              </dd>
            </div>
          </dl>
        </div>
      </div>,
    );
  }

  // STATE C: Multiple Categories Selected (FR-031)
  if (selectedCategories.length > 1) {
    const sum = (fn: (c: CategoryBudgetRowDTO) => bigint) =>
      selectedCategories.reduce((acc, c) => acc + fn(c), 0n);

    return wrapShell(
      `${selectedCategories.length} Categories Selected`,
      <>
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
          readyToAssign={readyToAssign}
          busy={autoBusy}
          onRun={(s) =>
            runScopedAuto(
              s,
              selectedCategories.map((c) => c.id),
            )
          }
        />
      </>,
    );
  }

  // STATE A: No Category Selected (Month Overview + Cost to Be Me + Global Auto-Assign)
  if (!singleCategory) {
    const targetsThis = BigInt(budget.costToBeMe.targetsThisMonth);
    const targetsNext = BigInt(budget.costToBeMe.targetsNextMonth);
    const expectedInc = BigInt(budget.costToBeMe.expectedMonthlyIncome);
    const overIncome = expectedInc > 0n && targetsThis > expectedInc;
    const nextDiff = targetsNext - targetsThis;

    return wrapShell(
      `${formatMonthLong(budget.monthKey)} Summary`,
      <>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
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
          readyToAssign={readyToAssign}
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
      </>,
    );
  }

  // STATE B: Single Category Selected (Regular, Credit Card Payment FR-092, or Loan Paired FR-096)
  const available = BigInt(singleCategory.available);
  const tEval = singleCategory.targetEval;
  const cc = singleCategory.ccDetails;
  const linkedCcAccount = singleCategory.linkedAccountId
    ? accounts.find((a) => a.id === singleCategory.linkedAccountId) ?? null
    : null;
  const pairedLoan = singleCategory.pairedLoan;
  const pairedLoanAccount = pairedLoan
    ? accounts.find((a) => a.id === pairedLoan.accountId) ?? null
    : null;

  const targetSummaryText = (() => {
    const t = singleCategory.target;
    if (!t) return "";
    if (t.behavior === "debt_payoff_by_date") {
      return `Pay off balance by ${t.dueDate ?? "target date"}`;
    }
    const amtStr = formatMoney(BigInt(t.targetAmountMilliunits), plan);
    if (t.behavior === "debt_pay_monthly") {
      return `Pay ${amtStr} each month`;
    }
    if (t.cadence === "weekly") {
      return `${t.behavior === "refill" ? "Refill up to" : "Set aside another"} ${amtStr}/wk`;
    }
    if (t.cadence === "monthly") {
      return `${t.behavior === "refill" ? "Refill up to" : "Set aside another"} ${amtStr}`;
    }
    if (t.cadence === "yearly") {
      return `${t.behavior === "refill" ? "Refill Up to" : "Set Aside"} ${amtStr} Each Year`;
    }
    if (t.behavior === "balance") {
      return `Have a Balance of ${amtStr}`;
    }
    return `${t.behavior === "refill" ? "Refill Up to" : "Set Aside"} ${amtStr}`;
  })();

  const activeDueDateStr = tEval.cycleDueDate ?? singleCategory.target?.dueDate ?? null;
  const formattedDueDate = activeDueDateStr
    ? formatReadableDueDate(activeDueDateStr)
    : null;

  const targetCadenceSubtitle = (() => {
    const t = singleCategory.target;
    if (!t) return "";
    if (t.behavior === "debt_payoff_by_date") {
      return formattedDueDate ? `By ${formattedDueDate}` : "Debt Paydown";
    }
    if (t.behavior === "debt_pay_monthly") {
      return "Debt Paydown • Monthly Payment";
    }
    if (t.cadence === "weekly") {
      return `Weekly • Every ${WEEKDAYS[t.dayOfWeek ?? 0]} (${tEval.occurrencesInMonth ?? 4}× this month)`;
    }
    if (t.cadence === "monthly") {
      return `Monthly • ${t.isLastDayOfMonth ? "Last day of month" : `By day ${t.dayOfMonth ?? 1}`}`;
    }
    if (t.cadence === "yearly") {
      return formattedDueDate ? `By ${formattedDueDate}` : "Yearly";
    }
    return formattedDueDate
      ? `By ${formattedDueDate}${t.repeatEveryN ? ` • Every ${t.repeatEveryN} ${t.repeatUnit}${t.repeatEveryN === 1 ? "" : "s"}` : ""}`
      : "Eventually";
  })();

  return wrapShell(
    singleCategory.name,
    <>
      {/* FR-092: Credit Card Payment Status + Collapsible Breakdowns */}
      {singleCategory.isCreditCardPayment && cc ? (
        <>
          <div
            className={`rounded-xl border p-4 shadow-xs ${
              cc.isPaidInFull
                ? "border-emerald-200 bg-emerald-50/70"
                : "border-amber-200 bg-amber-50/70"
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider">
                {cc.isPaidInFull ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    <span className="text-emerald-800">Paid in Full</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-4 w-4 text-amber-600" />
                    <span className="text-amber-900">
                      Underfunded by{" "}
                      <span data-money="true" className="tabular-nums">
                        {formatMoney(BigInt(cc.paymentShortfall), plan)}
                      </span>
                    </span>
                  </>
                )}
              </div>
            </div>
            <p className="mt-1.5 text-xs text-slate-700">
              {cc.isPaidInFull ? (
                <>
                  You have{" "}
                  <strong data-money="true" className="tabular-nums">
                    {formatMoney(available, plan)}
                  </strong>{" "}
                  set aside to cover your{" "}
                  <strong data-money="true" className="tabular-nums">
                    {formatMoney(BigInt(cc.debtBalance), plan)}
                  </strong>{" "}
                  card balance.
                </>
              ) : (
                <>
                  Assign{" "}
                  <strong data-money="true" className="tabular-nums">
                    {formatMoney(BigInt(cc.paymentShortfall), plan)}
                  </strong>{" "}
                  more to cover your full card balance of{" "}
                  <strong data-money="true" className="tabular-nums">
                    {formatMoney(BigInt(cc.debtBalance), plan)}
                  </strong>
                  .
                </>
              )}
            </p>
            {linkedCcAccount && (
              <button
                type="button"
                onClick={() => {
                  setRecordPayAccount(linkedCcAccount);
                  setRecordPaySuggested(
                    available > 0n ? available : BigInt(cc.debtBalance),
                  );
                  setRecordPayLoanCatId(null);
                }}
                className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-600 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-700"
              >
                <CreditCard className="h-3.5 w-3.5" />
                Record Payment
              </button>
            )}
          </div>

          {/* Collapsible Current Balance Breakdown */}
          <div className="mt-3 rounded-xl border border-slate-200 bg-white shadow-xs">
            <button
              type="button"
              onClick={() => setCcBalanceExpanded((v) => !v)}
              className="flex w-full items-center justify-between px-4 py-3 text-xs"
            >
              <span className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-slate-600">
                {ccBalanceExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
                Current Balance
              </span>
              <span
                data-money="true"
                className={`font-bold tabular-nums ${
                  BigInt(cc.currentBalance) < 0n
                    ? "text-rose-700"
                    : "text-slate-900"
                }`}
              >
                {formatMoney(BigInt(cc.currentBalance), plan)}
              </span>
            </button>
            {ccBalanceExpanded && (
              <dl className="space-y-1.5 border-t border-slate-100 px-4 py-3 text-xs">
                <div className="flex justify-between">
                  <dt className="text-slate-600">Prior Balance</dt>
                  <dd data-money="true" className="font-medium tabular-nums">
                    {formatMoney(BigInt(cc.priorBalance), plan)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-600">Spending &amp; Outflows</dt>
                  <dd data-money="true" className="font-medium tabular-nums">
                    {formatMoney(BigInt(cc.spendingOutflows), plan)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-600">Interest Charges</dt>
                  <dd data-money="true" className="font-medium tabular-nums">
                    {formatMoney(BigInt(cc.interestCharges), plan)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-600">Payments &amp; Inflows</dt>
                  <dd
                    data-money="true"
                    className="font-medium tabular-nums text-emerald-700"
                  >
                    {formatMoney(BigInt(cc.paymentsInflows), plan)}
                  </dd>
                </div>
              </dl>
            )}
          </div>

          {/* Collapsible Available for Payment Breakdown */}
          <div className="mt-3 rounded-xl border border-slate-200 bg-white shadow-xs">
            <button
              type="button"
              onClick={() => setCcAvailExpanded((v) => !v)}
              className="flex w-full items-center justify-between px-4 py-3 text-xs"
            >
              <span className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-slate-600">
                {ccAvailExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
                Available for Payment
              </span>
              <span
                data-money="true"
                className={`rounded-full px-2 py-0.5 font-bold tabular-nums ${
                  available > 0n
                    ? "bg-emerald-100 text-emerald-800"
                    : available < 0n
                      ? "bg-rose-100 text-rose-700"
                      : "bg-slate-100 text-slate-600"
                }`}
              >
                {formatMoney(available, plan)}
              </span>
            </button>
            {ccAvailExpanded && (
              <dl className="space-y-1.5 border-t border-slate-100 px-4 py-3 text-xs">
                <div className="flex justify-between">
                  <dt className="text-slate-600">Left Over from Last Month</dt>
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
                  <dt className="text-slate-600">Budgeted Credit Spending</dt>
                  <dd data-money="true" className="font-medium tabular-nums">
                    {formatMoney(BigInt(singleCategory.creditActivity), plan)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-600">Card Payments</dt>
                  <dd data-money="true" className="font-medium tabular-nums">
                    {formatMoney(BigInt(singleCategory.cashActivity), plan)}
                  </dd>
                </div>
              </dl>
            )}
          </div>
        </>
      ) : (
        /* Regular Category Available Balance Card */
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
              <dt className="text-slate-600">Cash Spending</dt>
              <dd data-money="true" className="font-medium tabular-nums">
                {formatMoney(BigInt(singleCategory.cashActivity), plan)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-600">Credit Spending</dt>
              <dd data-money="true" className="font-medium tabular-nums">
                {formatMoney(BigInt(singleCategory.creditActivity), plan)}
              </dd>
            </div>
            {onOpenActivity && (
              <div className="border-t border-slate-100 pt-2">
                <button
                  type="button"
                  onClick={() => onOpenActivity(singleCategory)}
                  className="flex w-full items-center justify-between rounded-lg bg-slate-50 px-2.5 py-2 text-xs font-semibold text-teal-700 transition hover:bg-teal-50"
                >
                  <span>Activity in {formatMonthShort(budget.monthKey)}</span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <span data-money="true">
                      {formatMoney(BigInt(singleCategory.activity), plan)}
                    </span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </button>
              </div>
            )}
            {BigInt(singleCategory.scheduledOutflows) > 0n && (
              <div className="flex justify-between border-t border-slate-100 pt-1.5 text-amber-700">
                <dt>
                  Upcoming Scheduled ({singleCategory.scheduledCount ?? 1})
                </dt>
                <dd data-money="true" className="font-semibold tabular-nums">
                  -{formatMoney(BigInt(singleCategory.scheduledOutflows), plan)}
                </dd>
              </div>
            )}
          </dl>

          {/* FR-134: Overspending Explanation & One-Click Cover Overspending CTA */}
          {(BigInt(singleCategory.cashOverspent) < 0n ||
            BigInt(singleCategory.creditOverspent) < 0n) && (
            <div
              className={`mt-3 rounded-lg border p-3 text-xs ${
                BigInt(singleCategory.cashOverspent) < 0n
                  ? "border-rose-200 bg-rose-50/80 text-rose-900"
                  : "border-amber-200 bg-amber-50/80 text-amber-900"
              }`}
            >
              <div className="mb-1 flex items-center gap-1.5 font-semibold">
                {BigInt(singleCategory.cashOverspent) < 0n ? (
                  <>
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                    <span>Cash Overspending</span>
                  </>
                ) : (
                  <>
                    <CreditCard className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                    <span>Credit Overspending</span>
                  </>
                )}
              </div>
              <p className="leading-relaxed opacity-90">
                {BigInt(singleCategory.cashOverspent) < 0n ? (
                  <>
                    You overspent this category by{" "}
                    <strong data-money="true" className="tabular-nums">
                      {formatMoney(
                        absBigInt(BigInt(singleCategory.cashOverspent)),
                        plan,
                      )}
                    </strong>{" "}
                    in cash. Cover it from another category or it will be
                    deducted from next month&apos;s Ready to Assign.
                  </>
                ) : (
                  <>
                    You overspent this category by{" "}
                    <strong data-money="true" className="tabular-nums">
                      {formatMoney(
                        absBigInt(BigInt(singleCategory.creditOverspent)),
                        plan,
                      )}
                    </strong>{" "}
                    on credit. Cover it now or the unpaid portion will become
                    new credit card debt.
                  </>
                )}
              </p>
              <div className="mt-2.5">
                <MoveMoneyPopover
                  category={singleCategory}
                  groups={budget.groups}
                  readyToAssign={readyToAssign}
                  plan={plan}
                  onMove={onMoveMoney}
                >
                  <button
                    type="button"
                    className={`w-full rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition ${
                      BigInt(singleCategory.cashOverspent) < 0n
                        ? "bg-rose-600 hover:bg-rose-700"
                        : "bg-amber-600 hover:bg-amber-700"
                    }`}
                  >
                    Cover Overspending
                  </button>
                </MoveMoneyPopover>
              </div>
            </div>
          )}
        </div>
      )}

      {/* FR-096: Paired Loan Card for Loan-paired budget categories */}
      {pairedLoan && (
        <div className="mt-4 rounded-xl border border-teal-200 bg-teal-50/50 p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-teal-800">
              <Landmark className="h-3.5 w-3.5" />
              Paired Loan
            </span>
            <Link
              href={`/plans/${plan.id}/accounts/${pairedLoan.accountId}`}
              className="text-xs font-semibold text-teal-700 hover:underline"
            >
              Paired with {pairedLoan.accountName}
            </Link>
          </div>
          <dl className="mt-2.5 space-y-1.5 text-xs">
            <div className="flex justify-between">
              <dt className="text-slate-600">Available for Payment</dt>
              <dd
                data-money="true"
                className="font-bold tabular-nums text-emerald-700"
              >
                {formatMoney(available, plan)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-600">Remaining Loan Balance</dt>
              <dd data-money="true" className="font-semibold tabular-nums">
                {formatMoney(
                  absBigInt(BigInt(pairedLoan.workingBalance)),
                  plan,
                )}
              </dd>
            </div>
          </dl>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {pairedLoanAccount && (
              <button
                type="button"
                onClick={() => {
                  setRecordPayAccount(pairedLoanAccount);
                  setRecordPaySuggested(
                    available > 0n
                      ? available
                      : BigInt(pairedLoan.minimumPaymentMilliunits ?? "0") +
                          BigInt(pairedLoan.escrowMilliunits ?? "0"),
                  );
                  setRecordPayLoanCatId(singleCategory.id);
                }}
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-teal-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-700"
              >
                <CreditCard className="h-3.5 w-3.5" />
                Record Payment
              </button>
            )}
            <Link
              href={`/plans/${plan.id}/accounts/${pairedLoan.accountId}`}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-teal-600 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-teal-700 hover:bg-teal-50"
            >
              <Calculator className="h-3.5 w-3.5" />
              Payoff Simulator
            </Link>
          </div>
        </div>
      )}

      {/* Target Card — Regular Targets OR FR-092 Credit Card Payment Targets */}
      <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="mb-3 flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
            <TargetIcon className="h-3.5 w-3.5 text-teal-600" />
            {isDebtTargetCategory ? "Payment Target" : "Target"}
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
              {isDebtTargetCategory
                ? "Set a debt paydown target to pay off your balance by a date or pay a fixed amount each month."
                : "Set a Weekly, Monthly, Yearly, or Custom Target to keep true expenses on track."}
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
            {isDebtTargetCategory ? (
              <>
                <div className="space-y-1.5">
                  <span className="block font-medium text-slate-700">
                    Paydown Strategy
                  </span>
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 p-2 hover:bg-slate-50">
                    <input
                      type="radio"
                      name="cc-target-behavior"
                      checked={behavior === "debt_payoff_by_date"}
                      onChange={() => setBehavior("debt_payoff_by_date")}
                    />
                    <span>Pay Off Balance by Date</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 p-2 hover:bg-slate-50">
                    <input
                      type="radio"
                      name="cc-target-behavior"
                      checked={behavior === "debt_pay_monthly"}
                      onChange={() => setBehavior("debt_pay_monthly")}
                    />
                    <span>Pay Specific Amount Monthly</span>
                  </label>
                </div>

                {behavior === "debt_payoff_by_date" ? (
                  <div>
                    <label className="mb-1 block font-medium text-slate-700">
                      Target Payoff Date
                    </label>
                    <input
                      type="date"
                      required
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="mb-1 block font-medium text-slate-700">
                      Monthly Payment Amount
                    </label>
                    <MoneyInput
                      valueMilliunits={targetAmount}
                      formatSettings={plan}
                      onCommit={setTargetAmount}
                      onLiveChange={setTargetAmount}
                      autoFocus
                      ariaLabel="Monthly Payment Amount"
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm focus:border-teal-600"
                    />
                  </div>
                )}
              </>
            ) : (
              <>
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
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 disabled:opacity-50"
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
                                setRepeatEveryN(
                                  Math.max(1, Number(e.target.value)),
                                )
                              }
                              className="w-14 rounded border border-slate-300 px-1.5 py-1 text-center"
                            />
                            <select
                              value={repeatUnit}
                              onChange={(e) =>
                                setRepeatUnit(
                                  e.target.value as "month" | "year",
                                )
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
                  <label
                    className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 transition ${
                      behavior === "set_aside"
                        ? "border-teal-500 bg-teal-50/40"
                        : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="radio"
                      name="target-behavior"
                      checked={behavior === "set_aside"}
                      onChange={() => setBehavior("set_aside")}
                      className="mt-0.5 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900">
                        Set aside another {formatMoney(targetAmount, plan)}
                      </div>
                      <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                        Adds new money regardless of current balance or
                        spending. Best for bills &amp; sinking funds.
                      </p>
                    </div>
                  </label>
                  <label
                    className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 transition ${
                      behavior === "refill"
                        ? "border-teal-500 bg-teal-50/40"
                        : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="radio"
                      name="target-behavior"
                      checked={behavior === "refill"}
                      onChange={() => setBehavior("refill")}
                      className="mt-0.5 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900">
                        Refill up to {formatMoney(targetAmount, plan)}
                      </div>
                      <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                        Counts leftover balance and tops up to the cap; spending
                        won&apos;t increase it. Best for groceries &amp; spending
                        caps.
                      </p>
                    </div>
                  </label>
                  {cadence === "custom" && (
                    <label
                      className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 transition ${
                        behavior === "balance"
                          ? "border-teal-500 bg-teal-50/40"
                          : "border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      <input
                        type="radio"
                        name="target-behavior"
                        checked={behavior === "balance"}
                        onChange={() => setBehavior("balance")}
                        className="mt-0.5 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900">
                          Have a balance of {formatMoney(targetAmount, plan)}
                        </div>
                        <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                          Keeps this balance untouched; any spending must be
                          replaced. Best for emergency funds &amp; lump-sum
                          goals.
                        </p>
                      </div>
                    </label>
                  )}
                </div>
              </>
            )}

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
                  disabled={
                    savingTarget ||
                    (behavior !== "debt_payoff_by_date" && targetAmount <= 0n)
                  }
                  className="rounded-lg bg-teal-600 px-3 py-1.5 font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
                >
                  Save Target
                </button>
              </div>
            </div>
          </form>
        ) : (
          (() => {
            const isCycleTarget = tEval.cycleTarget !== undefined;
            const ringPct = isCycleTarget
              ? (tEval.cycleProgressPct ?? 0)
              : tEval.progressPct;
            const underfundedAmt = BigInt(tEval.underfunded);

            let bannerClass =
              "bg-emerald-50 text-emerald-900 border border-emerald-200/70";
            let bannerText: React.ReactNode = "You've met your target!";
            if (singleCategory.targetSnoozed) {
              bannerClass =
                "bg-slate-100 text-slate-700 border border-slate-200";
              bannerText = `Snoozed for ${formatMonthShort(budget.monthKey)}`;
            } else if (tEval.status === "overspent_cash") {
              bannerClass =
                "bg-rose-50 text-rose-900 border border-rose-200";
              bannerText = (
                <>
                  Overspent by{" "}
                  <strong data-money="true" className="tabular-nums">
                    {formatMoney(absBigInt(BigInt(singleCategory.cashOverspent)), plan)}
                  </strong>
                </>
              );
            } else if (tEval.status === "overspent_credit") {
              bannerClass =
                "bg-amber-50 text-amber-900 border border-amber-200";
              bannerText = (
                <>
                  Credit overspent by{" "}
                  <strong data-money="true" className="tabular-nums">
                    {formatMoney(absBigInt(BigInt(singleCategory.creditOverspent)), plan)}
                  </strong>
                </>
              );
            } else if (tEval.status === "underfunded") {
              bannerClass =
                "bg-amber-50 text-amber-900 border border-amber-200";
              bannerText = (
                <>
                  Assign{" "}
                  <strong data-money="true" className="tabular-nums">
                    {formatMoney(underfundedAmt, plan)}
                  </strong>{" "}
                  more{isCycleTarget ? " this month to stay on track" : " to meet your target"}
                </>
              );
            } else if (tEval.status === "on_track" && !tEval.isEventually) {
              bannerClass =
                "bg-emerald-50 text-emerald-900 border border-emerald-200/70";
              bannerText = "You're on track to meet your target!";
            } else if (tEval.status === "on_track" && tEval.isEventually) {
              bannerClass =
                "bg-teal-50 text-teal-900 border border-teal-200/70";
              bannerText = (
                <>
                  <strong data-money="true" className="tabular-nums">
                    {formatMoney(underfundedAmt, plan)}
                  </strong>{" "}
                  more to reach your goal
                </>
              );
            }

            return (
              <div>
                <div className="text-xs">
                  <div className="font-semibold text-slate-900">
                    {targetSummaryText}
                  </div>
                  <div className="mt-0.5 text-slate-500">
                    {targetCadenceSubtitle}
                  </div>
                </div>

                <div className="my-4 flex justify-center">
                  <ProgressRing
                    pct={ringPct}
                    status={tEval.status}
                    size="lg"
                  />
                </div>

                <div
                  className={`mb-4 rounded-xl px-3 py-2 text-center text-xs font-medium ${bannerClass}`}
                >
                  {bannerText}
                </div>

                {isCycleTarget ? (
                  <dl className="space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <dt className="text-slate-600">
                        {formattedDueDate
                          ? `Needed by ${formattedDueDate}`
                          : "Target Total"}
                      </dt>
                      <dd
                        data-money="true"
                        className="font-medium tabular-nums text-slate-900"
                      >
                        {formatMoney(BigInt(tEval.cycleTarget!), plan)}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-600">Funded</dt>
                      <dd
                        data-money="true"
                        className="font-medium tabular-nums text-slate-900"
                      >
                        {formatMoney(BigInt(tEval.cycleFunded ?? "0"), plan)}
                      </dd>
                    </div>
                    <div className="flex justify-between border-t border-slate-100 pt-2">
                      <dt className="font-semibold text-slate-800">To Go</dt>
                      <dd
                        data-money="true"
                        className="font-bold tabular-nums text-slate-900"
                      >
                        {formatMoney(BigInt(tEval.cycleToGo ?? "0"), plan)}
                      </dd>
                    </div>
                    {underfundedAmt > 0n && !singleCategory.targetSnoozed && (
                      <div className="flex justify-between pt-1 text-[11px] text-amber-700">
                        <dt>Needed This Month</dt>
                        <dd data-money="true" className="font-semibold tabular-nums">
                          {formatMoney(underfundedAmt, plan)}
                        </dd>
                      </div>
                    )}
                  </dl>
                ) : (
                  <dl className="space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <dt className="text-slate-600">Total to Assign</dt>
                      <dd
                        data-money="true"
                        className="font-medium tabular-nums text-slate-900"
                      >
                        {formatMoney(BigInt(tEval.totalToAssign), plan)}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-600">Assigned So Far</dt>
                      <dd
                        data-money="true"
                        className="font-medium tabular-nums text-slate-900"
                      >
                        {formatMoney(BigInt(tEval.assignedSoFar), plan)}
                      </dd>
                    </div>
                    <div className="flex justify-between border-t border-slate-100 pt-2">
                      <dt className="font-semibold text-slate-800">To Go</dt>
                      <dd
                        data-money="true"
                        className="font-bold tabular-nums text-slate-900"
                      >
                        {formatMoney(BigInt(tEval.toGo), plan)}
                      </dd>
                    </div>
                  </dl>
                )}

                <button
                  type="button"
                  onClick={() => setEditingTarget(true)}
                  className="mt-3 flex w-full items-center justify-center rounded-lg bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-700 transition hover:bg-teal-100"
                >
                  Edit Target
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onToggleSnooze(
                      singleCategory.id,
                      !singleCategory.targetSnoozed,
                    )
                  }
                  className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <BellOff className="h-3.5 w-3.5" />
                  {singleCategory.targetSnoozed
                    ? "Unsnooze target"
                    : "Snooze target for this month (⇧Z)"}
                </button>
              </div>
            );
          })()
        )}
      </div>

      {/* Scoped Auto-Assign for this single category (regular or CC-specific) */}
      <AutoAssignPanel
        plan={plan}
        scopeCategories={[singleCategory]}
        readyToAssign={readyToAssign}
        isCreditCard={singleCategory.isCreditCardPayment}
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

      {/* Category Actions in Mobile/Tablet Sheet (mirrors IMG_1362) */}
      {mode === "drawer" &&
        !singleCategory.isCreditCardPayment &&
        (onHideCategory || onDeleteCategory) && (
          <div className="mt-4 space-y-2">
            {onHideCategory && (
              <button
                type="button"
                onClick={() => {
                  onClose?.();
                  onHideCategory(singleCategory);
                }}
                className="flex w-full items-center justify-center gap-2 rounded-full border border-slate-200 bg-white py-2.5 text-xs font-bold text-slate-700 shadow-2xs transition hover:bg-slate-50"
              >
                <EyeOff className="h-3.5 w-3.5 text-slate-500" />
                Hide Category
              </button>
            )}
            {onDeleteCategory && (
              <button
                type="button"
                onClick={() => {
                  onClose?.();
                  onDeleteCategory(singleCategory);
                }}
                className="flex w-full items-center justify-center gap-2 rounded-full border border-rose-200 bg-rose-50/70 py-2.5 text-xs font-bold text-rose-700 transition hover:bg-rose-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Category
              </button>
            )}
          </div>
        )}
    </>,
  );
});
