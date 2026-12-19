"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import * as Dialog from "@radix-ui/react-dialog";
import {
  AlertTriangle,
  Banknote,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  LayoutGrid,
  PieChart,
  Pin,
  ShieldCheck,
  Target,
  Wallet,
  X,
} from "lucide-react";
import type { BudgetMonthViewDTO, CategoryBudgetRowDTO } from "@/lib/types";
import { usePlan } from "@/components/shell/PlanProvider";
import { MobileMoreMenu } from "@/components/shell/MobileNavShell";
import { PwaInstallCard } from "@/components/shell/PwaInstallPrompt";
import { NotificationPromptCard } from "@/components/shell/NotificationPromptCard";
import {
  currentMonthKey,
  formatMoney,
  formatMonthLong,
} from "@/domain/formatting";
import { absBigInt } from "@/domain/milliunits";
import { apiFetch } from "@/lib/client-api";
import { PerfProfiler } from "@/lib/perf/PerfProfiler";

export function HomeScreen({
  initialBudget,
}: {
  initialBudget?: BudgetMonthViewDTO;
} = {}) {
  const {
    plan,
    accounts,
    dataVersion,
    showDaysOfBuffering,
    setPlanSwitcherOpen,
  } = usePlan();

  const curMonth = initialBudget?.monthKey ?? currentMonthKey();
  const [budget, setBudget] = useState<BudgetMonthViewDTO | null>(
    initialBudget ?? null,
  );
  const [loading, setLoading] = useState(!initialBudget);

  const [pinnedOpen, setPinnedOpen] = useState(true);
  const [summaryOpen, setSummaryOpen] = useState(true);
  const [futureOpen, setFutureOpen] = useState(true);
  const [editPinnedOpen, setEditPinnedOpen] = useState(false);

  const pinnedStorageKey = `envelo_pinned_categories_v1_${plan.id}`;
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(pinnedStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setPinnedIds(parsed.filter((x): x is string => typeof x === "string"));
        }
      } else {
        setPinnedIds([]);
      }
    } catch {
      setPinnedIds([]);
    }
  }, [pinnedStorageKey]);

  const updatePinnedIds = useCallback(
    (next: string[]) => {
      setPinnedIds(next);
      try {
        window.localStorage.setItem(pinnedStorageKey, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
    },
    [pinnedStorageKey],
  );

  useEffect(() => {
    // Skip redundant client fetch on initial mount when server provided initialBudget
    if (initialBudget && dataVersion === 0) {
      setBudget(initialBudget);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading((prev) => prev && !budget);
    apiFetch<{ budget: BudgetMonthViewDTO }>(
      `/api/plans/${plan.id}/budget/${curMonth}`,
    )
      .then((res) => {
        if (active && res?.budget) setBudget(res.budget);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan.id, curMonth, dataVersion, initialBudget]);

  const allCategories = useMemo<CategoryBudgetRowDTO[]>(() => {
    if (!budget?.groups) return [];
    return budget.groups.flatMap((g) => g.categories);
  }, [budget]);

  const pinnedCategories = useMemo(() => {
    const map = new Map(allCategories.map((c) => [c.id, c]));
    return pinnedIds
      .map((id) => map.get(id))
      .filter((c): c is CategoryBudgetRowDTO => Boolean(c));
  }, [allCategories, pinnedIds]);

  const attentionCount = useMemo(
    () =>
      accounts.reduce(
        (sum, a) => sum + (a.closed ? 0 : (a.attentionCount ?? 0)),
        0,
      ),
    [accounts],
  );

  const { overspentCount, underfundedTotal } = useMemo(() => {
    let overspent = 0;
    let underfunded = 0n;
    for (const c of allCategories) {
      if (BigInt(c.cashOverspent) < 0n || BigInt(c.creditOverspent) < 0n) {
        overspent += 1;
      }
      if (!c.targetSnoozed) {
        underfunded += BigInt(c.targetEval.underfunded);
      }
    }
    return { overspentCount: overspent, underfundedTotal: underfunded };
  }, [allCategories]);

  const rta = budget ? BigInt(budget.readyToAssign) : 0n;
  const totalTargets = budget ? BigInt(budget.costToBeMe.targetsThisMonth) : 0n;
  const assignedInMonth = budget
    ? BigInt(budget.monthSummary.assignedInMonth)
    : 0n;
  const spentInMonth = budget
    ? absBigInt(BigInt(budget.monthSummary.activityInMonth))
    : 0n;
  const uncategorizedCount = budget?.uncategorized.count ?? 0;
  const totalReviewCount = Math.max(attentionCount, uncategorizedCount);

  const monthNameOnly = formatMonthLong(curMonth).split(" ")[0] ?? "Month";

  const hasActions =
    totalReviewCount > 0 || overspentCount > 0 || rta !== 0n;

  const availPillClass = (cat: CategoryBudgetRowDTO) => {
    const avail = BigInt(cat.available);
    const cashOver = BigInt(cat.cashOverspent);
    const creditOver = BigInt(cat.creditOverspent);
    if (cashOver < 0n) {
      return "bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-200";
    }
    if (creditOver < 0n || (cat.targetEval.status === "underfunded" && !cat.targetSnoozed)) {
      return "bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200";
    }
    if (avail > 0n) {
      return "bg-emerald-100 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-200";
    }
    return "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300";
  };

  return (
    <PerfProfiler id="HomeScreen">
    <div className="flex h-full flex-col overflow-hidden bg-slate-50">
      {/* Opaque Top Safe-Area Cap (prevents iPadOS PWA status bar blur bleed when scrolling) */}
      <div
        aria-hidden="true"
        className="shrink-0 bg-teal-700"
        style={{ height: "env(safe-area-inset-top)" }}
      />
      <div className="flex-1 overflow-y-auto">
      {/* iOS-inspired Hero Header */}
      <div className="bg-gradient-to-br from-teal-700 via-teal-600 to-emerald-600 px-4 pt-3 pb-6 text-white shadow-sm md:px-8 md:pt-5">
        <div className="mx-auto max-w-5xl">
          {/* Top Bar */}
          <div className="flex items-center justify-between gap-2 pb-4">
            <button
              type="button"
              onClick={() => setPlanSwitcherOpen(true)}
              aria-label="Switch plan"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/20 text-white backdrop-blur-md transition hover:bg-white/30 active:scale-95 lg:hidden"
            >
              <Wallet className="h-5 w-5" />
            </button>

            <div className="hidden items-center gap-2 text-xs font-semibold text-teal-100 lg:flex">
              <Wallet className="h-4 w-4" />
              <span>Overview</span>
            </div>

            <div className="flex items-center gap-2">
              {showDaysOfBuffering && budget && (
                <Link
                  href={`/plans/${plan.id}/reflect/age-of-money`}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-md transition hover:bg-white/30"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span className="tabular-nums">
                    {budget.daysOfBuffering !== null
                      ? `${budget.daysOfBuffering}d Buffer`
                      : "— Buffer"}
                  </span>
                </Link>
              )}

              <div className="lg:hidden">
                <MobileMoreMenu buttonClassName="flex h-10 w-10 items-center justify-center rounded-full bg-white/20 text-white backdrop-blur-md transition hover:bg-white/30 active:scale-95" />
              </div>
            </div>
          </div>

          {/* Plan Title */}
          <h1 className="truncate text-3xl font-extrabold tracking-tight text-white md:text-4xl">
            {plan.name}
          </h1>

          {/* Action / Status Frosted Card */}
          <div className="mt-4 rounded-3xl bg-white/15 p-4 backdrop-blur-md ring-1 ring-white/20">
            <div className="mb-3">
              <div className="text-lg font-bold text-white">
                {loading
                  ? "Checking your plan..."
                  : overspentCount > 0 || rta < 0n
                    ? "Needs a quick look"
                    : hasActions
                      ? "Lookin' good"
                      : "All caught up"}
              </div>
              <p className="text-xs text-teal-50/90">
                {loading
                  ? "Loading latest balances and targets"
                  : hasActions
                    ? "Just a few things to do"
                    : "Every unit of money has a job right now."}
              </p>
            </div>

            {!loading && !hasActions ? (
              <div className="flex items-center gap-3 rounded-2xl bg-white px-4 py-3 text-slate-900 shadow-xs">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                <span className="text-sm font-semibold">
                  No overspending or unassigned money in {monthNameOnly}.
                </span>
              </div>
            ) : (
              <div className="space-y-2.5">
                {totalReviewCount > 0 && (
                  <div className="flex items-center justify-between gap-2 rounded-2xl bg-white px-3.5 py-2.5 text-slate-900 shadow-xs">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-teal-100 px-1.5 text-xs font-bold tabular-nums text-teal-800">
                        {totalReviewCount}
                      </span>
                      <span className="truncate text-sm font-medium">
                        {totalReviewCount === 1
                          ? "New transaction"
                          : "New transactions"}
                      </span>
                    </div>
                    <Link
                      href={`/plans/${plan.id}/accounts?search=is%3Atriage`}
                      className="shrink-0 rounded-full bg-teal-50 px-3.5 py-1.5 text-xs font-bold text-teal-700 transition hover:bg-teal-100"
                    >
                      Review
                    </Link>
                  </div>
                )}

                {overspentCount > 0 && (
                  <div className="flex items-center justify-between gap-2 rounded-2xl bg-white px-3.5 py-2.5 text-slate-900 shadow-xs">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-rose-100 px-1.5 text-xs font-bold tabular-nums text-rose-700">
                        {overspentCount}
                      </span>
                      <span className="truncate text-sm font-medium">
                        {overspentCount === 1
                          ? "Overspent category"
                          : "Overspent categories"}
                      </span>
                    </div>
                    <Link
                      href={`/plans/${plan.id}/budget/${curMonth}?view=overspent`}
                      className="shrink-0 rounded-full bg-rose-50 px-3.5 py-1.5 text-xs font-bold text-rose-700 transition hover:bg-rose-100"
                    >
                      Cover
                    </Link>
                  </div>
                )}

                {rta !== 0n && (
                  <div className="flex items-center justify-between gap-2 rounded-2xl bg-white px-3.5 py-2.5 text-slate-900 shadow-xs">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        data-money="true"
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-extrabold tabular-nums ${
                          rta > 0n
                            ? "bg-emerald-100 text-emerald-900"
                            : "bg-rose-100 text-rose-800"
                        }`}
                      >
                        {formatMoney(rta, plan)}
                      </span>
                      <span className="truncate text-sm font-medium">
                        {rta > 0n ? "Ready to assign" : "Overassigned"}
                      </span>
                    </div>
                    <Link
                      href={`/plans/${plan.id}/budget/${curMonth}`}
                      className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                        rta > 0n
                          ? "bg-teal-50 text-teal-700 hover:bg-teal-100"
                          : "bg-rose-600 text-white hover:bg-rose-700"
                      }`}
                    >
                      {rta > 0n ? "Assign" : "Fix"}
                    </Link>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Content Cards */}
      <div className="safe-pb-nav mx-auto w-full max-w-5xl flex-1 space-y-4 px-4 pt-4 md:grid md:grid-cols-2 md:items-start md:gap-5 md:space-y-0 md:px-8 md:pt-6 lg:pb-10">
        {/* Dismissible Install App Card (auto-hides once installed as PWA) */}
        <PwaInstallCard />

        {/* One-tap Notification & Home Screen Badge prompt (appears once installed as PWA) */}
        <NotificationPromptCard />

        {/* Pinned Categories Card */}
        <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setPinnedOpen((v) => !v)}
              className="flex items-center gap-2 text-base font-bold text-slate-900"
            >
              {pinnedOpen ? (
                <ChevronDown className="h-4 w-4 text-slate-500" />
              ) : (
                <ChevronRight className="h-4 w-4 text-slate-500" />
              )}
              <span>Pinned</span>
            </button>
            <button
              type="button"
              onClick={() => setEditPinnedOpen(true)}
              className="rounded-full bg-slate-100 px-3.5 py-1 text-xs font-bold text-teal-700 transition hover:bg-teal-50"
            >
              Edit
            </button>
          </div>

          {pinnedOpen && (
            <div className="mt-3">
              {pinnedCategories.length === 0 ? (
                <button
                  type="button"
                  onClick={() => setEditPinnedOpen(true)}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-5 text-xs font-semibold text-slate-500 transition hover:border-teal-400 hover:text-teal-700"
                >
                  <Pin className="h-4 w-4" />
                  Pin favorite categories for quick balance checks
                </button>
              ) : (
                <div className="divide-y divide-slate-100">
                  {pinnedCategories.map((cat) => (
                    <Link
                      key={cat.id}
                      href={`/plans/${plan.id}/budget/${curMonth}?categoryId=${cat.id}`}
                      className="flex items-center justify-between gap-3 py-3 transition hover:opacity-80"
                    >
                      <span className="truncate text-sm font-medium text-slate-900">
                        {cat.name}
                      </span>
                      <span
                        data-money="true"
                        className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold tabular-nums ${availPillClass(cat)}`}
                      >
                        {formatMoney(BigInt(cat.available), plan)}
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Month Summary Card (2x2 KPI Grid) */}
        <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-2xs">
          <button
            type="button"
            onClick={() => setSummaryOpen((v) => !v)}
            className="flex w-full items-center gap-2 text-base font-bold text-slate-900"
          >
            {summaryOpen ? (
              <ChevronDown className="h-4 w-4 text-slate-500" />
            ) : (
              <ChevronRight className="h-4 w-4 text-slate-500" />
            )}
            <span>{monthNameOnly} Summary</span>
          </button>

          {summaryOpen && (
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              <Link
                href={`/plans/${plan.id}/budget/${curMonth}`}
                className="flex flex-col justify-between rounded-2xl bg-slate-50 p-3.5 transition hover:bg-slate-100"
              >
                <div className="flex items-center justify-between">
                  <Target className="h-5 w-5 text-teal-600" />
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                </div>
                <div className="mt-3">
                  <div className="text-xs font-medium text-slate-500">
                    Total Targets
                  </div>
                  <div
                    data-money="true"
                    className="mt-0.5 truncate text-base font-extrabold tabular-nums text-slate-900"
                  >
                    {formatMoney(totalTargets, plan)}
                  </div>
                </div>
              </Link>

              <Link
                href={`/plans/${plan.id}/budget/${curMonth}?view=underfunded`}
                className="flex flex-col justify-between rounded-2xl bg-slate-50 p-3.5 transition hover:bg-slate-100"
              >
                <div className="flex items-center justify-between">
                  <PieChart
                    className={`h-5 w-5 ${
                      underfundedTotal > 0n ? "text-amber-600" : "text-teal-600"
                    }`}
                  />
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                </div>
                <div className="mt-3">
                  <div className="text-xs font-medium text-slate-500">
                    Underfunded
                  </div>
                  <div
                    data-money="true"
                    className="mt-0.5 truncate text-base font-extrabold tabular-nums text-slate-900"
                  >
                    {formatMoney(underfundedTotal, plan)}
                  </div>
                </div>
              </Link>

              <Link
                href={`/plans/${plan.id}/budget/${curMonth}`}
                className="flex flex-col justify-between rounded-2xl bg-slate-50 p-3.5 transition hover:bg-slate-100"
              >
                <div className="flex items-center justify-between">
                  <LayoutGrid className="h-5 w-5 text-teal-600" />
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                </div>
                <div className="mt-3">
                  <div className="text-xs font-medium text-slate-500">
                    Assigned
                  </div>
                  <div
                    data-money="true"
                    className="mt-0.5 truncate text-base font-extrabold tabular-nums text-slate-900"
                  >
                    {formatMoney(assignedInMonth, plan)}
                  </div>
                </div>
              </Link>

              <Link
                href={`/plans/${plan.id}/reflect/spending-breakdown`}
                className="flex flex-col justify-between rounded-2xl bg-slate-50 p-3.5 transition hover:bg-slate-100"
              >
                <div className="flex items-center justify-between">
                  <Banknote className="h-5 w-5 text-teal-600" />
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                </div>
                <div className="mt-3">
                  <div className="text-xs font-medium text-slate-500">Spent</div>
                  <div
                    data-money="true"
                    className="mt-0.5 truncate text-base font-extrabold tabular-nums text-slate-900"
                  >
                    {formatMoney(spentInMonth, plan)}
                  </div>
                </div>
              </Link>
            </div>
          )}
        </section>

        {/* Assigned in Future Months */}
        <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-2xs md:col-span-2">
          <button
            type="button"
            onClick={() => setFutureOpen((v) => !v)}
            className="flex w-full items-center gap-2 text-base font-bold text-slate-900"
          >
            {futureOpen ? (
              <ChevronDown className="h-4 w-4 text-slate-500" />
            ) : (
              <ChevronRight className="h-4 w-4 text-slate-500" />
            )}
            <span>Assigned in Future Months</span>
          </button>

          {futureOpen && (
            <div className="mt-3 space-y-2">
              {budget && budget.futureAssignedByMonth.length > 0 ? (
                budget.futureAssignedByMonth.map((f) => (
                  <Link
                    key={f.monthKey}
                    href={`/plans/${plan.id}/budget/${f.monthKey}`}
                    className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50 px-4 py-3 transition hover:bg-slate-100"
                  >
                    <div className="flex items-center gap-2.5">
                      <CalendarClock className="h-4 w-4 text-teal-600" />
                      <span className="text-sm font-semibold text-slate-900">
                        {formatMonthLong(f.monthKey)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span
                        data-money="true"
                        className="text-sm font-bold tabular-nums text-slate-800"
                      >
                        {formatMoney(BigInt(f.assigned), plan)}
                      </span>
                      <ChevronRight className="h-4 w-4 text-slate-400" />
                    </div>
                  </Link>
                ))
              ) : (
                <div className="rounded-2xl bg-slate-50 px-4 py-4 text-center text-xs text-slate-500">
                  No money assigned in future months yet. Getting a month ahead
                  creates calm and flexibility.
                </div>
              )}
            </div>
          )}
        </section>

        {budget?.stealingFromFuture && (
          <div className="flex items-center justify-between gap-3 rounded-3xl border border-rose-200 bg-rose-50 p-4 text-rose-900 md:col-span-2">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="h-5 w-5 shrink-0 text-rose-600" />
              <div className="text-xs leading-snug">
                <strong className="font-bold">Stealing from the future:</strong>{" "}
                <span data-money="true" className="font-bold tabular-nums">
                  {formatMoney(
                    BigInt(budget.stealingFromFuture.stealingAmount),
                    plan,
                  )}
                </span>{" "}
                overassigned in{" "}
                {formatMonthLong(budget.stealingFromFuture.firstNegativeMonth)}.
              </div>
            </div>
            <Link
              href={`/plans/${plan.id}/budget/${budget.stealingFromFuture.firstNegativeMonth}`}
              className="shrink-0 rounded-full bg-rose-600 px-3 py-1.5 text-xs font-bold text-white"
            >
              Fix
            </Link>
          </div>
        )}
      </div>
      </div>

      {/* Edit Pinned Categories Sheet / Modal */}
      {editPinnedOpen && (
      <Dialog.Root open={editPinnedOpen} onOpenChange={setEditPinnedOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px]" />
          <Dialog.Content className="fixed right-0 bottom-0 left-0 z-50 mx-auto flex max-h-[85dvh] w-full max-w-lg flex-col rounded-t-3xl border-t border-slate-200 bg-white shadow-2xl md:top-1/2 md:bottom-auto md:-translate-y-1/2 md:rounded-3xl md:border">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <Dialog.Title className="text-base font-bold text-slate-900">
                Pin Categories
              </Dialog.Title>
              <Dialog.Close className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200">
                <X className="h-4 w-4" />
              </Dialog.Close>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-3">
              {budget?.groups.map((grp) => (
                <div key={grp.id} className="mb-4">
                  <div className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
                    {grp.name}
                  </div>
                  <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
                    {grp.categories.map((cat) => {
                      const isPinned = pinnedIds.includes(cat.id);
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() =>
                            updatePinnedIds(
                              isPinned
                                ? pinnedIds.filter((id) => id !== cat.id)
                                : [...pinnedIds, cat.id],
                            )
                          }
                          className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-sm transition hover:bg-slate-50"
                        >
                          <span className="truncate font-medium text-slate-800">
                            {cat.name}
                          </span>
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${
                              isPinned
                                ? "border-teal-600 bg-teal-600 text-white"
                                : "border-slate-300 bg-white"
                            }`}
                          >
                            {isPinned && <Check className="h-3 w-3" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
            <div
              className="border-t border-slate-100 px-5 pt-3"
              style={{
                paddingBottom: "max(1rem, env(safe-area-inset-bottom))",
              }}
            >
              <button
                type="button"
                onClick={() => setEditPinnedOpen(false)}
                className="w-full rounded-full bg-teal-600 py-3 text-sm font-bold text-white shadow-xs transition hover:bg-teal-700"
              >
                Done
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      )}
    </div>
    </PerfProfiler>
  );
}
