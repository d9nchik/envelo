"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  MoreHorizontal,
  Plus,
  StickyNote,
  XCircle,
  Zap,
} from "lucide-react";
import type {
  AutoAssignStrategy,
  BudgetMonthViewDTO,
  CategoryBudgetRowDTO,
  CategoryGroupBudgetDTO,
  CategoryOptionDTO,
  PlanDTO,
} from "@/lib/types";
import { formatMoney, formatMonthLong } from "@/domain/formatting";
import { absBigInt, maxBigInt } from "@/domain/milliunits";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { MoveMoneyPopover } from "./MoveMoneyPopover";
import { PerfProfiler } from "@/lib/perf/PerfProfiler";

function computeBarSegments(cat: CategoryBudgetRowDTO) {
  const available = BigInt(cat.available);
  const cashOver = BigInt(cat.cashOverspent);
  const creditOver = BigInt(cat.creditOverspent);
  const tEval = cat.targetEval;
  const underfundedAmt = BigInt(tEval.underfunded);
  const spent = BigInt(tEval.spentMilliunits);
  const isFutureRefill =
    tEval.hasTarget &&
    cat.target?.behavior === "refill" &&
    tEval.status === "underfunded" &&
    BigInt(tEval.totalToAssign) === 0n &&
    underfundedAmt > 0n;

  const cycleTargetAmt = tEval.cycleTarget ? BigInt(tEval.cycleTarget) : 0n;
  const totalGoal = maxBigInt(
    BigInt(tEval.totalToAssign),
    BigInt(cat.scheduledOutflows),
  );
  const fundedAvail = maxBigInt(0n, available);
  const denom = maxBigInt(totalGoal, fundedAvail + spent);

  let spentPct = 0;
  let remainingPct = tEval.progressPct;
  if (cashOver < 0n || creditOver < 0n) {
    spentPct = 100;
    remainingPct = 0;
  } else if (
    cycleTargetAmt > 0n &&
    tEval.cycleProgressPct !== undefined &&
    !cat.targetSnoozed
  ) {
    const cycleFundedAmt = BigInt(tEval.cycleFunded ?? "0");
    const effDenom = maxBigInt(cycleTargetAmt, cycleFundedAmt);
    spentPct =
      effDenom > 0n ? Math.min(100, Number((spent * 100n) / effDenom)) : 0;
    const totalFundedPct = Math.min(100, tEval.cycleProgressPct);
    remainingPct = Math.max(0, totalFundedPct - spentPct);
  } else if (
    tEval.status === "underfunded" &&
    (isFutureRefill || !tEval.hasTarget)
  ) {
    const effGoal = maxBigInt(totalGoal, underfundedAmt);
    if (effGoal > 0n) {
      spentPct = Math.min(100, Number((spent * 100n) / effGoal));
      const effFunded = maxBigInt(0n, effGoal - underfundedAmt);
      const totalFundedPct = Math.min(
        100,
        Number((effFunded * 100n) / effGoal),
      );
      remainingPct = Math.max(0, totalFundedPct - spentPct);
    }
  } else if (tEval.status === "underfunded" && underfundedAmt > 0n) {
    const effDenom = maxBigInt(totalGoal, fundedAvail + spent + underfundedAmt);
    if (effDenom > 0n) {
      spentPct = Math.min(100, Number((spent * 100n) / effDenom));
      const totalFundedPct = Math.min(
        100,
        Number(((spent + fundedAvail) * 100n) / effDenom),
      );
      remainingPct = Math.max(0, totalFundedPct - spentPct);
    }
  } else if (denom > 0n) {
    spentPct = Math.min(100, Number((spent * 100n) / denom));
    const totalFundedPct = Math.min(
      100,
      Number(((spent + fundedAvail) * 100n) / denom),
    );
    remainingPct = Math.max(0, totalFundedPct - spentPct);
  }

  const solidColor =
    cashOver < 0n
      ? "bg-rose-500"
      : cat.targetSnoozed
        ? "bg-slate-400"
        : creditOver < 0n || tEval.status === "underfunded"
          ? "bg-amber-400"
          : "bg-emerald-500";

  const stripedClass =
    cashOver < 0n
      ? "progress-striped-rose"
      : cat.targetSnoozed
        ? "progress-striped-slate"
        : creditOver < 0n || tEval.status === "underfunded"
          ? "progress-striped-amber"
          : "progress-striped-emerald";

  return { spentPct, remainingPct, solidColor, stripedClass };
}

function getMobileStatusSubtitle(cat: CategoryBudgetRowDTO, plan: PlanDTO): string {
  const cashOver = BigInt(cat.cashOverspent);
  const creditOver = BigInt(cat.creditOverspent);
  const avail = BigInt(cat.available);
  const tEval = cat.targetEval;
  const underfunded = BigInt(tEval.underfunded);

  if (cashOver < 0n) {
    return `${formatMoney(absBigInt(cashOver), plan)} overspent`;
  }
  if (creditOver < 0n) {
    return `${formatMoney(absBigInt(creditOver), plan)} credit overspent`;
  }
  if (cat.targetSnoozed) return "Snoozed";
  if (underfunded > 0n) {
    return `${formatMoney(underfunded, plan)} needed`;
  }
  if (tEval.hasTarget) return "Funded";
  if (avail > 0n) return "Available";
  return "";
}

export const MobileBudgetList = React.memo(function MobileBudgetList({
  plan,
  budget,
  allCategories,
  visibleGroups,
  showUncategorizedRow,
  activeView,
  overspentCount,
  searchQuery,
  progressBarsOn,
  differentiateWithoutColor,
  addingCatGroupId,
  newCatName,
  hiddenOpen,
  onSetActiveViewAll,
  onSelectUncategorized,
  onToggleGroupCollapse,
  onStartAddCat,
  onChangeNewCatName,
  onSubmitAddCat,
  onCancelAddCat,
  onOpenDetails,
  onAssign,
  onMoveMoney,
  onQuickAutoAssignCategory,
  onToggleHiddenOpen,
  onUnhideCategory,
}: {
  plan: PlanDTO;
  budget: BudgetMonthViewDTO;
  allCategories?: CategoryOptionDTO[];
  visibleGroups: CategoryGroupBudgetDTO[];
  showUncategorizedRow: boolean;
  activeView: string;
  overspentCount: number;
  searchQuery: string;
  progressBarsOn: boolean;
  differentiateWithoutColor: boolean;
  addingCatGroupId: string | null;
  newCatName: string;
  hiddenOpen: boolean;
  onSetActiveViewAll: () => void;
  onSelectUncategorized: () => void;
  onToggleGroupCollapse: (grp: CategoryGroupBudgetDTO) => void;
  onStartAddCat: (groupId: string) => void;
  onChangeNewCatName: (v: string) => void;
  onSubmitAddCat: (e: React.FormEvent, groupId: string) => void;
  onCancelAddCat: () => void;
  onOpenDetails: (cat: CategoryBudgetRowDTO) => void;
  onAssign: (
    categoryId: string,
    prevAssigned: bigint,
    nextAssigned: bigint,
  ) => Promise<void>;
  onMoveMoney: (payload: {
    sourceCategoryId: string | null;
    targetCategoryId: string | null;
    amountMilliunits: bigint;
  }) => Promise<void>;
  onQuickAutoAssignCategory: (
    cat: CategoryBudgetRowDTO,
    strategy: AutoAssignStrategy,
  ) => Promise<void>;
  onToggleHiddenOpen: () => void;
  onUnhideCategory: (cat: CategoryBudgetRowDTO) => void;
}) {
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [moveOpenCatId, setMoveOpenCatId] = useState<string | null>(null);

  return (
    <PerfProfiler id="MobileBudgetList">
    <div className="safe-pb-nav flex-1 overflow-y-auto bg-slate-50 md:hidden">
      {/* Uncategorized Transactions Banner Row */}
      {showUncategorizedRow && (
        <div className="px-3 pt-2.5">
          <button
            type="button"
            onClick={onSelectUncategorized}
            className="flex w-full items-center justify-between gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-left shadow-2xs transition active:scale-[0.99]"
          >
            <div className="flex min-w-0 items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
              <span className="truncate text-sm font-bold text-rose-900">
                Uncategorized ({budget.uncategorized.count})
              </span>
            </div>
            <span
              data-money="true"
              className="shrink-0 rounded-full bg-rose-600 px-2.5 py-0.5 text-xs font-bold tabular-nums text-white"
            >
              {formatMoney(BigInt(budget.uncategorized.available), plan)}
            </span>
          </button>
        </div>
      )}

      {visibleGroups.length === 0 && !showUncategorizedRow ? (
        activeView === "overspent" && overspentCount === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
            <CheckCircle2 className="h-10 w-10 text-emerald-500" />
            <div>
              <div className="text-sm font-bold text-slate-900">
                All overspending covered!
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                No overspent categories in {formatMonthLong(budget.monthKey)}.
              </p>
            </div>
            <button
              type="button"
              onClick={onSetActiveViewAll}
              className="rounded-full bg-teal-600 px-4 py-2 text-xs font-bold text-white"
            >
              View All Categories
            </button>
          </div>
        ) : (
          <div className="px-6 py-16 text-center text-sm text-slate-400">
            {searchQuery.trim()
              ? `No categories match "${searchQuery.trim()}".`
              : "No categories match this Focused View."}
          </div>
        )
      ) : (
        <div className="space-y-3 px-3 pt-2.5">
          {visibleGroups.map((grp) => (
            <section
              key={grp.id}
              className="overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-2xs"
            >
              {/* Group Header Row (mirrors IMG_1358: Group Name | Assigned | Available) */}
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/90 px-3.5 py-2.5">
                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onToggleGroupCollapse(grp)}
                    aria-label={grp.collapsed ? `Expand ${grp.name}` : `Collapse ${grp.name}`}
                    className="flex min-w-0 items-center gap-1.5 text-left"
                  >
                    {grp.collapsed ? (
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
                    ) : (
                      <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
                    )}
                    <span className="truncate text-sm font-bold text-slate-900">
                      {grp.name}
                    </span>
                  </button>
                  {!grp.isSystem && (
                    <button
                      type="button"
                      onClick={() => onStartAddCat(grp.id)}
                      aria-label={`Add category to ${grp.name}`}
                      className="shrink-0 rounded-full p-1 text-teal-700 hover:bg-teal-100"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-3 text-right">
                  <div className="w-[84px]">
                    <div className="text-[10px] font-medium text-slate-400">
                      Assigned
                    </div>
                    <div
                      data-money="true"
                      className="truncate text-xs font-bold tabular-nums text-slate-700"
                    >
                      {formatMoney(BigInt(grp.assigned), plan)}
                    </div>
                  </div>
                  <div className="w-[88px]">
                    <div className="text-[10px] font-medium text-slate-400">
                      Available
                    </div>
                    <div
                      data-money="true"
                      className="truncate text-xs font-bold tabular-nums text-slate-900"
                    >
                      {formatMoney(BigInt(grp.available), plan)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Inline Add Category Form */}
              {addingCatGroupId === grp.id && (
                <form
                  onSubmit={(e) => onSubmitAddCat(e, grp.id)}
                  className="flex items-center gap-2 border-b border-teal-100 bg-teal-50/50 px-3.5 py-2.5"
                >
                  <input
                    type="text"
                    autoFocus
                    value={newCatName}
                    onChange={(e) => onChangeNewCatName(e.target.value)}
                    placeholder="New category name..."
                    className="min-w-0 flex-1 rounded-xl border border-teal-500 bg-white px-3 py-1.5 text-sm focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="shrink-0 rounded-xl bg-teal-600 px-3 py-1.5 text-xs font-bold text-white"
                  >
                    Add
                  </button>
                  <button
                    type="button"
                    onClick={onCancelAddCat}
                    className="shrink-0 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-600"
                  >
                    Cancel
                  </button>
                </form>
              )}

              {/* Category Rows */}
              {!grp.collapsed && (
                <div className="divide-y divide-slate-100">
                  {grp.categories.map((cat) => {
                    const assigned = BigInt(cat.assigned);
                    const available = BigInt(cat.available);
                    const cashOver = BigInt(cat.cashOverspent);
                    const creditOver = BigInt(cat.creditOverspent);
                    const isEditing = editingCatId === cat.id;
                    const underfundedAmt = BigInt(cat.targetEval.underfunded);

                    const pillStyle =
                      cashOver < 0n
                        ? "bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-200"
                        : creditOver < 0n ||
                            (cat.targetEval.status === "underfunded" &&
                              !cat.targetSnoozed)
                          ? "bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200"
                          : available > 0n
                            ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-200"
                            : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-300";

                    const bar = progressBarsOn
                      ? computeBarSegments(cat)
                      : null;
                    const subtitle = progressBarsOn
                      ? getMobileStatusSubtitle(cat, plan)
                      : "";

                    return (
                      <div
                        key={cat.id}
                        className={`px-3.5 py-3 transition ${
                          isEditing ? "bg-teal-50/60 dark:bg-teal-950/20" : ""
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          {/* Category Name (taps open Details sheet) */}
                          <button
                            type="button"
                            onClick={() => onOpenDetails(cat)}
                            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                          >
                            <span className="truncate text-[15px] font-medium text-slate-900">
                              {cat.name}
                            </span>
                            {cat.targetSnoozed && (
                              <span
                                title="Target snoozed"
                                className="shrink-0 text-[10px] font-bold text-slate-400"
                              >
                                zZ
                              </span>
                            )}
                            {cat.note && (
                              <StickyNote className="h-3 w-3 shrink-0 text-slate-400" />
                            )}
                            {(cat.scheduledCount ?? 0) > 0 && (
                              <CalendarClock className="h-3 w-3 shrink-0 text-blue-500" />
                            )}
                          </button>

                          {/* Right columns: Assigned + Available pill */}
                          <div className="flex shrink-0 items-center gap-2">
                            {isEditing ? (
                              <MoneyInput
                                valueMilliunits={assigned}
                                formatSettings={plan}
                                autoFocus
                                ariaLabel={`Assigned for ${cat.name}`}
                                onCommit={async (nextVal) => {
                                  if (nextVal !== assigned) {
                                    await onAssign(cat.id, assigned, nextVal);
                                  }
                                }}
                                onCancel={() => setEditingCatId(null)}
                                className="w-[86px] rounded-lg border border-teal-500 bg-white px-2 py-1 text-right text-sm font-bold text-slate-900 ring-2 ring-teal-500/20"
                              />
                            ) : (
                              <button
                                type="button"
                                data-money="true"
                                onClick={() => setEditingCatId(cat.id)}
                                className="w-[82px] truncate rounded-lg px-1.5 py-1 text-right text-sm font-semibold tabular-nums text-slate-700 active:bg-slate-100"
                              >
                                {formatMoney(assigned, plan)}
                              </button>
                            )}

                            {moveOpenCatId === cat.id ? (
                              <MoveMoneyPopover
                                plan={plan}
                                groups={budget.groups}
                                allCategories={allCategories}
                                readyToAssign={BigInt(budget.readyToAssign)}
                                category={cat}
                                open={true}
                                onOpenChange={(next) => {
                                  if (!next) setMoveOpenCatId(null);
                                }}
                                onMove={onMoveMoney}
                              >
                                <button
                                  type="button"
                                  data-money="true"
                                  className={`inline-flex min-w-[82px] max-w-[104px] items-center justify-end gap-1 truncate rounded-full px-2.5 py-1 text-right text-xs font-extrabold tabular-nums transition active:scale-95 ${pillStyle}`}
                                >
                                  {differentiateWithoutColor && cashOver < 0n && (
                                    <XCircle className="h-3 w-3 shrink-0" />
                                  )}
                                  {formatMoney(available, plan)}
                                </button>
                              </MoveMoneyPopover>
                            ) : (
                              <button
                                type="button"
                                data-money="true"
                                onClick={() => setMoveOpenCatId(cat.id)}
                                className={`inline-flex min-w-[82px] max-w-[104px] items-center justify-end gap-1 truncate rounded-full px-2.5 py-1 text-right text-xs font-extrabold tabular-nums transition active:scale-95 ${pillStyle}`}
                              >
                                {differentiateWithoutColor && cashOver < 0n && (
                                  <XCircle className="h-3 w-3 shrink-0" />
                                )}
                                {formatMoney(available, plan)}
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Progress Bar + Status Subtitle (mirrors IMG_1352 / IMG_1353) */}
                        {bar && (
                          <div
                            onClick={() => onOpenDetails(cat)}
                            className="mt-2 cursor-pointer"
                          >
                            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                              {bar.spentPct > 0 && (
                                <div
                                  className={`h-full transition-all ${bar.stripedClass}`}
                                  style={{ width: `${bar.spentPct}%` }}
                                />
                              )}
                              {bar.remainingPct > 0 && (
                                <div
                                  className={`h-full transition-all ${bar.solidColor}`}
                                  style={{ width: `${bar.remainingPct}%` }}
                                />
                              )}
                            </div>
                            {subtitle && (
                              <div
                                className={`mt-1 text-[11px] font-medium ${
                                  cashOver < 0n
                                    ? "text-rose-600"
                                    : underfundedAmt > 0n
                                      ? "text-amber-700"
                                      : "text-slate-500"
                                }`}
                              >
                                {subtitle}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Inline Quick Action Strip when editing Assigned (mirrors IMG_1360) */}
                        {isEditing && (
                          <div className="mt-2.5 grid grid-cols-3 gap-2 pt-1">
                            <button
                              type="button"
                              onClick={async () => {
                                await onQuickAutoAssignCategory(
                                  cat,
                                  underfundedAmt > 0n
                                    ? "underfunded"
                                    : "assigned_last_month",
                                );
                                setEditingCatId(null);
                              }}
                              className="inline-flex items-center justify-center gap-1 rounded-full bg-slate-100 py-2 text-xs font-bold text-slate-800 active:scale-95"
                            >
                              <Zap className="h-3.5 w-3.5 text-teal-600" />
                              Auto-Assign
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCatId(null);
                                setMoveOpenCatId(cat.id);
                              }}
                              className="inline-flex items-center justify-center gap-1 rounded-full bg-slate-100 py-2 text-xs font-bold text-slate-800 active:scale-95"
                            >
                              <ArrowRightLeft className="h-3.5 w-3.5 text-teal-600" />
                              Move
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCatId(null);
                                onOpenDetails(cat);
                              }}
                              className="inline-flex items-center justify-center gap-1 rounded-full bg-slate-100 py-2 text-xs font-bold text-slate-800 active:scale-95"
                            >
                              <MoreHorizontal className="h-3.5 w-3.5 text-slate-600" />
                              Details
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          ))}

          {/* Hidden Categories Card */}
          {activeView === "all" &&
            !searchQuery.trim() &&
            budget.hiddenCategories.categories.length > 0 && (
              <section className="overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-2xs">
                <button
                  type="button"
                  onClick={onToggleHiddenOpen}
                  className="flex w-full items-center justify-between px-4 py-3 text-xs font-bold text-slate-600"
                >
                  <span className="flex items-center gap-1.5">
                    {hiddenOpen ? (
                      <ChevronDown className="h-4 w-4" />
                    ) : (
                      <ChevronRight className="h-4 w-4" />
                    )}
                    Hidden Categories ({budget.hiddenCategories.categories.length})
                  </span>
                  <span data-money="true" className="tabular-nums">
                    {formatMoney(BigInt(budget.hiddenCategories.available), plan)}
                  </span>
                </button>
                {hiddenOpen && (
                  <div className="divide-y divide-slate-100 border-t border-slate-100">
                    {budget.hiddenCategories.categories.map((hc) => (
                      <div
                        key={hc.id}
                        className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs text-slate-500"
                      >
                        <span className="truncate font-medium">{hc.name}</span>
                        <div className="flex items-center gap-2">
                          <span data-money="true" className="tabular-nums">
                            {formatMoney(BigInt(hc.available), plan)}
                          </span>
                          <button
                            type="button"
                            onClick={() => onUnhideCategory(hc)}
                            className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-teal-700"
                          >
                            Unhide
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
        </div>
      )}
    </div>
    </PerfProfiler>
  );
});
