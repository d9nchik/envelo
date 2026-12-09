"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import * as Popover from "@radix-ui/react-popover";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  GripVertical,
  Info,
  Pencil,
  Plus,
  StickyNote,
  Trash2,
} from "lucide-react";
import type {
  BudgetMonthViewDTO,
  CategoryBudgetRowDTO,
  CategoryGroupBudgetDTO,
  PlanDTO,
} from "@/lib/types";
import { usePlan } from "@/components/shell/PlanProvider";
import {
  addMonths,
  formatMoney,
  formatMonthLong,
  formatMonthShort,
  parseMonthKey,
  toMonthKey,
} from "@/domain/formatting";
import { apiFetch, ApiError } from "@/lib/client-api";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { BudgetInspector } from "./BudgetInspector";
import { MoveMoneyPopover } from "./MoveMoneyPopover";
import { ActivityModal } from "./ActivityModal";

function SortableCategoryRow({
  cat,
  plan,
  budget,
  selected,
  progressBarsOn,
  onSelect,
  onAssign,
  onMoveMoney,
  onOpenActivity,
  onRename,
  onDelete,
}: {
  cat: CategoryBudgetRowDTO;
  plan: PlanDTO;
  budget: BudgetMonthViewDTO;
  selected: boolean;
  progressBarsOn: boolean;
  onSelect: () => void;
  onAssign: (categoryId: string, nextVal: bigint) => Promise<void>;
  onMoveMoney: (params: {
    sourceCategoryId: string | null;
    targetCategoryId: string | null;
    amountMilliunits: bigint;
  }) => Promise<void>;
  onOpenActivity: () => void;
  onRename: (cat: CategoryBudgetRowDTO) => void;
  onDelete: (cat: CategoryBudgetRowDTO) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({
      id: `cat:${cat.id}`,
      disabled: cat.isCreditCardPayment,
      data: { type: "category", category: cat },
    });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const [editingAssigned, setEditingAssigned] = useState(false);

  const assigned = BigInt(cat.assigned);
  const activity = BigInt(cat.activity);
  const available = BigInt(cat.available);
  const cashOver = BigInt(cat.cashOverspent);
  const creditOver = BigInt(cat.creditOverspent);
  const tEval = cat.targetEval;

  let pillClass = "bg-slate-100 text-slate-600 hover:bg-slate-200";
  if (cashOver < 0n) {
    pillClass = "bg-red-600 text-white hover:bg-red-700";
  } else if (creditOver < 0n || tEval.status === "underfunded") {
    pillClass = "bg-amber-200 text-amber-950 hover:bg-amber-300";
  } else if (available > 0n) {
    pillClass = "bg-emerald-100 text-emerald-900 hover:bg-emerald-200";
  }

  let progressBarColor = "bg-teal-500";
  let statusSubtitle = "";
  if (cashOver < 0n) {
    progressBarColor = "bg-red-500";
    statusSubtitle = `Overspent (${formatMoney(cashOver, plan)})`;
  } else if (creditOver < 0n) {
    progressBarColor = "bg-amber-500";
    statusSubtitle = `Credit overspent (${formatMoney(creditOver, plan)})`;
  } else if (tEval.hasTarget) {
    if (tEval.status === "funded") {
      progressBarColor = "bg-emerald-500";
      statusSubtitle =
        BigInt(tEval.spentMilliunits) > 0n
          ? `Spent ${formatMoney(BigInt(tEval.spentMilliunits), plan)} of ${formatMoney(BigInt(cat.target!.targetAmountMilliunits), plan)}`
          : "Funded";
    } else {
      progressBarColor = "bg-amber-400";
      statusSubtitle = `${formatMoney(BigInt(tEval.underfunded), plan)} more needed`;
    }
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      className={`group grid grid-cols-[minmax(200px,1fr)_130px_120px_130px] items-center border-b border-slate-100 px-3 py-2 text-sm transition ${
        selected ? "bg-teal-50/80" : "bg-white hover:bg-slate-50/80"
      }`}
    >
      {/* Category Name + Progress Bar */}
      <div className="flex min-w-0 items-center gap-2 pr-3">
        {!cat.isCreditCardPayment ? (
          <button
            type="button"
            {...attributes}
            {...listeners}
            onClick={(e) => e.stopPropagation()}
            aria-label={`Drag ${cat.name}`}
            className="cursor-grab text-slate-300 opacity-0 transition group-hover:opacity-100 hover:text-slate-500"
          >
            <GripVertical className="h-3.5 w-3.5" />
          </button>
        ) : (
          <span className="w-3.5" />
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate font-medium text-slate-900">
              {cat.name}
            </span>
            {cat.note && (
              <span title={cat.note} className="text-slate-400">
                <StickyNote className="h-3.5 w-3.5" />
              </span>
            )}
            {!cat.isCreditCardPayment && (
              <span className="ml-auto flex items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRename(cat);
                  }}
                  title="Rename category"
                  className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                >
                  <Pencil className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDelete(cat);
                  }}
                  title="Delete category"
                  className="rounded p-1 text-slate-400 hover:bg-red-100 hover:text-red-600"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </span>
            )}
          </div>

          {progressBarsOn && (tEval.hasTarget || cashOver < 0n || creditOver < 0n) && (
            <div className="mt-1">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full transition-all ${progressBarColor}`}
                  style={{ width: `${tEval.progressPct}%` }}
                />
              </div>
              {statusSubtitle && (
                <div className="mt-0.5 text-[11px] text-slate-500">
                  {statusSubtitle}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ASSIGNED cell (FR-027 + FR-016) */}
      <div
        className="flex justify-end"
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
          setEditingAssigned(true);
        }}
      >
        {editingAssigned ? (
          <MoneyInput
            valueMilliunits={assigned}
            formatSettings={plan}
            autoFocus
            ariaLabel={`Assigned for ${cat.name}`}
            onCommit={async (nextVal) => {
              setEditingAssigned(false);
              if (nextVal !== assigned) {
                await onAssign(cat.id, nextVal);
              }
            }}
            onCancel={() => setEditingAssigned(false)}
            className="w-28 rounded-md border border-teal-500 bg-white px-2 py-1 text-sm font-medium text-slate-900 ring-2 ring-teal-500/20"
          />
        ) : (
          <button
            type="button"
            className="w-28 rounded-md px-2 py-1 text-right font-medium tabular-nums text-slate-800 transition hover:bg-slate-100"
          >
            {formatMoney(assigned, plan)}
          </button>
        )}
      </div>

      {/* ACTIVITY cell (FR-028) */}
      <div className="flex justify-end">
        {activity !== 0n ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenActivity();
            }}
            className="rounded-md px-2 py-1 text-right tabular-nums text-slate-700 underline decoration-slate-300 underline-offset-2 transition hover:bg-slate-100 hover:text-teal-700"
          >
            {formatMoney(activity, plan)}
          </button>
        ) : (
          <span className="px-2 py-1 text-right tabular-nums text-slate-400">
            {formatMoney(0n, plan)}
          </span>
        )}
      </div>

      {/* AVAILABLE pill (FR-029, FR-030) */}
      <div
        className="flex justify-end"
        onClick={(e) => e.stopPropagation()}
      >
        <MoveMoneyPopover
          category={cat}
          groups={budget.groups}
          readyToAssign={BigInt(budget.readyToAssign)}
          plan={plan}
          onMove={onMoveMoney}
        >
          <button
            type="button"
            className={`min-w-[84px] rounded-full px-2.5 py-0.5 text-right text-xs font-bold tabular-nums transition ${pillClass}`}
          >
            {formatMoney(available, plan)}
          </button>
        </MoveMoneyPopover>
      </div>
    </div>
  );
}

export function BudgetScreen({
  initialBudget,
}: {
  initialBudget: BudgetMonthViewDTO;
}) {
  const { plan, dataVersion, bumpDataVersion } = usePlan();
  const router = useRouter();

  const [budget, setBudget] = useState<BudgetMonthViewDTO>(initialBudget);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(
    null,
  );
  const [progressBarsOn, setProgressBarsOn] = useState(true);
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState(
    () => parseMonthKey(initialBudget.monthKey).year,
  );

  // Activity modal state
  const [activityTarget, setActivityTarget] = useState<{
    title: string;
    categoryId?: string;
    groupId?: string;
  } | null>(null);

  // Inline create group / category modals
  const [addingGroup, setAddingGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [addingCatGroupId, setAddingCatGroupId] = useState<string | null>(null);
  const [newCatName, setNewCatName] = useState("");
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const reloadBudget = useCallback(async () => {
    const res = await apiFetch<{ budget: BudgetMonthViewDTO }>(
      `/api/plans/${plan.id}/budget/${budget.monthKey}`,
    );
    setBudget(res.budget);
  }, [plan.id, budget.monthKey]);

  useEffect(() => {
    setBudget(initialBudget);
    setPickerYear(parseMonthKey(initialBudget.monthKey).year);
  }, [initialBudget]);

  useEffect(() => {
    if (dataVersion > 0) {
      reloadBudget();
    }
  }, [dataVersion, reloadBudget]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );

  const selectedCategory = useMemo(() => {
    if (!selectedCategoryId) return null;
    for (const g of budget.groups) {
      const found = g.categories.find((c) => c.id === selectedCategoryId);
      if (found) return found;
    }
    return null;
  }, [budget.groups, selectedCategoryId]);

  const allCollapsed = useMemo(
    () => budget.groups.length > 0 && budget.groups.every((g) => g.collapsed),
    [budget.groups],
  );

  const handleAssign = async (categoryId: string, assignedMilliunits: bigint) => {
    setErrorBanner(null);
    const res = await apiFetch<{ budget: BudgetMonthViewDTO }>(
      `/api/plans/${plan.id}/budget/${budget.monthKey}`,
      {
        method: "PATCH",
        body: JSON.stringify({
          action: "assign",
          categoryId,
          assignedMilliunits: assignedMilliunits.toString(),
        }),
      },
    );
    setBudget(res.budget);
  };

  const handleMoveMoney = async (params: {
    sourceCategoryId: string | null;
    targetCategoryId: string | null;
    amountMilliunits: bigint;
  }) => {
    setErrorBanner(null);
    const res = await apiFetch<{ budget: BudgetMonthViewDTO }>(
      `/api/plans/${plan.id}/budget/${budget.monthKey}`,
      {
        method: "PATCH",
        body: JSON.stringify({
          action: "move",
          sourceCategoryId: params.sourceCategoryId,
          targetCategoryId: params.targetCategoryId,
          amountMilliunits: params.amountMilliunits.toString(),
        }),
      },
    );
    setBudget(res.budget);
  };

  const handleToggleCollapseAll = async () => {
    const next = !allCollapsed;
    setBudget((prev) => ({
      ...prev,
      groups: prev.groups.map((g) => ({ ...g, collapsed: next })),
    }));
    await apiFetch(`/api/plans/${plan.id}/category-groups`, {
      method: "PATCH",
      body: JSON.stringify({ collapseAll: next }),
    });
  };

  const handleToggleGroupCollapse = async (grp: CategoryGroupBudgetDTO) => {
    const next = !grp.collapsed;
    setBudget((prev) => ({
      ...prev,
      groups: prev.groups.map((g) =>
        g.id === grp.id ? { ...g, collapsed: next } : g,
      ),
    }));
    await apiFetch(`/api/plans/${plan.id}/category-groups/${grp.id}`, {
      method: "PATCH",
      body: JSON.stringify({ collapsed: next }),
    });
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;
    await apiFetch(`/api/plans/${plan.id}/category-groups`, {
      method: "POST",
      body: JSON.stringify({ name: newGroupName.trim() }),
    });
    setNewGroupName("");
    setAddingGroup(false);
    await reloadBudget();
  };

  const handleRenameGroup = async (grp: CategoryGroupBudgetDTO) => {
    if (grp.isSystem) return;
    const nextName = window.prompt("Rename Category Group", grp.name);
    if (!nextName || !nextName.trim() || nextName.trim() === grp.name) return;
    await apiFetch(`/api/plans/${plan.id}/category-groups/${grp.id}`, {
      method: "PATCH",
      body: JSON.stringify({ name: nextName.trim() }),
    });
    await reloadBudget();
  };

  const handleDeleteGroup = async (grp: CategoryGroupBudgetDTO) => {
    if (grp.isSystem) return;
    if (
      !window.confirm(
        `Delete category group "${grp.name}" and its categories?`,
      )
    ) {
      return;
    }
    await apiFetch(`/api/plans/${plan.id}/category-groups/${grp.id}`, {
      method: "DELETE",
    });
    await reloadBudget();
  };

  const handleCreateCategory = async (e: React.FormEvent, groupId: string) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    await apiFetch(`/api/plans/${plan.id}/categories`, {
      method: "POST",
      body: JSON.stringify({ groupId, name: newCatName.trim() }),
    });
    setNewCatName("");
    setAddingCatGroupId(null);
    await reloadBudget();
  };

  const handleRenameCategory = async (cat: CategoryBudgetRowDTO) => {
    const nextName = window.prompt("Rename Category", cat.name);
    if (!nextName || !nextName.trim() || nextName.trim() === cat.name) return;
    await apiFetch(`/api/plans/${plan.id}/categories/${cat.id}`, {
      method: "PATCH",
      body: JSON.stringify({ name: nextName.trim() }),
    });
    await reloadBudget();
  };

  const handleDeleteCategory = async (cat: CategoryBudgetRowDTO) => {
    if (!window.confirm(`Delete category "${cat.name}"?`)) return;
    try {
      await apiFetch(`/api/plans/${plan.id}/categories/${cat.id}`, {
        method: "DELETE",
      });
      if (selectedCategoryId === cat.id) setSelectedCategoryId(null);
      await reloadBudget();
    } catch (err) {
      if (err instanceof ApiError && err.code === "REASSIGN_REQUIRED") {
        // Offer first other non-CC category for reassignment
        const fallback = budget.groups
          .flatMap((g) => g.categories)
          .find((c) => c.id !== cat.id && !c.isCreditCardPayment);
        if (
          fallback &&
          window.confirm(
            `"${cat.name}" has existing transactions. Reassign them to "${fallback.name}" and delete "${cat.name}"?`,
          )
        ) {
          await apiFetch(
            `/api/plans/${plan.id}/categories/${cat.id}?reassignCategoryId=${fallback.id}`,
            { method: "DELETE" },
          );
          if (selectedCategoryId === cat.id) setSelectedCategoryId(null);
          await reloadBudget();
          bumpDataVersion();
        }
      } else {
        setErrorBanner(
          err instanceof ApiError ? err.message : "Failed to delete category",
        );
      }
    }
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const activeStr = String(active.id);
    const overStr = String(over.id);
    if (!activeStr.startsWith("cat:") || !overStr.startsWith("cat:")) return;

    const activeCatId = activeStr.slice(4);
    const overCatId = overStr.slice(4);

    let sourceGroup: CategoryGroupBudgetDTO | undefined;
    let targetGroup: CategoryGroupBudgetDTO | undefined;
    for (const g of budget.groups) {
      if (g.categories.some((c) => c.id === activeCatId)) sourceGroup = g;
      if (g.categories.some((c) => c.id === overCatId)) targetGroup = g;
    }
    if (!sourceGroup || !targetGroup || sourceGroup.isSystem || targetGroup.isSystem) {
      return;
    }

    const moves: Array<{ categoryId: string; groupId: string; sortOrder: number }> = [];

    if (sourceGroup.id === targetGroup.id) {
      const oldIdx = sourceGroup.categories.findIndex((c) => c.id === activeCatId);
      const newIdx = sourceGroup.categories.findIndex((c) => c.id === overCatId);
      const reordered = arrayMove(sourceGroup.categories, oldIdx, newIdx);
      reordered.forEach((c, i) =>
        moves.push({ categoryId: c.id, groupId: sourceGroup!.id, sortOrder: (i + 1) * 10 }),
      );
    } else {
      const movedCat = sourceGroup.categories.find((c) => c.id === activeCatId)!;
      const nextSrc = sourceGroup.categories.filter((c) => c.id !== activeCatId);
      const targetIdx = targetGroup.categories.findIndex((c) => c.id === overCatId);
      const nextDst = [...targetGroup.categories];
      nextDst.splice(targetIdx, 0, movedCat);

      nextSrc.forEach((c, i) =>
        moves.push({ categoryId: c.id, groupId: sourceGroup!.id, sortOrder: (i + 1) * 10 }),
      );
      nextDst.forEach((c, i) =>
        moves.push({ categoryId: c.id, groupId: targetGroup!.id, sortOrder: (i + 1) * 10 }),
      );
    }

    await apiFetch(`/api/plans/${plan.id}/category-groups`, {
      method: "PATCH",
      body: JSON.stringify({ categoryMoves: moves }),
    });
    await reloadBudget();
  };

  const rta = BigInt(budget.readyToAssign);
  const rtaStyle =
    rta > 0n
      ? "border-emerald-200 bg-emerald-50 text-emerald-900"
      : rta < 0n
        ? "border-red-200 bg-red-50 text-red-900"
        : "border-slate-200 bg-slate-100 text-slate-800";
  const rtaSublabel =
    rta > 0n
      ? "Ready to Assign"
      : rta < 0n
        ? "You assigned more than you have"
        : "All Money Assigned";

  const prevMonth = addMonths(budget.monthKey, -1);
  const nextMonth = addMonths(budget.monthKey, 1);
  const canGoNext = nextMonth <= budget.maxAccessibleMonth;

  const allCategorySortableIds = budget.groups.flatMap((g) =>
    g.categories.map((c) => `cat:${c.id}`),
  );

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Top Header Banner */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-3">
        {/* Month Selector (FR-018) */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => router.push(`/plans/${plan.id}/budget/${prevMonth}`)}
            aria-label="Previous Month"
            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 transition hover:bg-slate-100"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <Popover.Root open={monthPickerOpen} onOpenChange={setMonthPickerOpen}>
            <Popover.Trigger asChild>
              <button
                type="button"
                className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-lg font-bold tracking-tight text-slate-900 transition hover:bg-slate-100"
              >
                {formatMonthShort(budget.monthKey)}
                <ChevronDown className="h-4 w-4 text-slate-400" />
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                sideOffset={6}
                align="start"
                className="z-50 w-64 rounded-xl border border-slate-200 bg-white p-3 shadow-xl"
              >
                <div className="mb-2 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setPickerYear((y) => y - 1)}
                    className="rounded p-1 hover:bg-slate-100"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="text-sm font-bold text-slate-900">
                    {pickerYear}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPickerYear((y) => y + 1)}
                    className="rounded p-1 hover:bg-slate-100"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {Array.from({ length: 12 }, (_, idx) => {
                    const mk = toMonthKey(pickerYear, idx + 1);
                    const disabled = mk > budget.maxAccessibleMonth;
                    const active = mk === budget.monthKey;
                    return (
                      <button
                        key={mk}
                        type="button"
                        disabled={disabled}
                        onClick={() => {
                          setMonthPickerOpen(false);
                          router.push(`/plans/${plan.id}/budget/${mk}`);
                        }}
                        className={`rounded-lg py-1.5 text-xs font-medium transition ${
                          active
                            ? "bg-teal-600 text-white"
                            : disabled
                              ? "cursor-not-allowed text-slate-300"
                              : "text-slate-700 hover:bg-slate-100"
                        }`}
                      >
                        {formatMonthShort(mk).split(" ")[0]}
                      </button>
                    );
                  })}
                </div>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>

          <button
            type="button"
            disabled={!canGoNext}
            onClick={() => router.push(`/plans/${plan.id}/budget/${nextMonth}`)}
            aria-label="Next Month"
            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        {/* Ready to Assign Banner + Breakdown Popover (FR-020, FR-021) */}
        <div
          className={`flex items-center gap-3 rounded-xl border px-4 py-2 ${rtaStyle}`}
        >
          <div>
            <div
              data-testid="rta-amount"
              className="text-xl font-extrabold leading-tight tabular-nums"
            >
              {formatMoney(rta, plan)}
            </div>
            <div className="text-[11px] font-semibold opacity-80">
              {rtaSublabel}
            </div>
          </div>

          <Popover.Root>
            <Popover.Trigger asChild>
              <button
                type="button"
                aria-label="View Ready to Assign Breakdown"
                className="rounded-full p-1.5 transition hover:bg-black/5"
              >
                <Info className="h-4 w-4" />
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                sideOffset={8}
                align="end"
                className="z-50 w-80 rounded-xl border border-slate-200 bg-white p-4 text-slate-900 shadow-xl"
              >
                <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Ready to Assign Breakdown — {formatMonthLong(budget.monthKey)}
                </h4>
                <dl className="space-y-2 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-slate-600">
                      Left Over from Previous Month
                    </dt>
                    <dd className="font-medium tabular-nums">
                      {formatMoney(
                        BigInt(budget.rtaBreakdown.leftOverFromPreviousMonth),
                        plan,
                      )}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-600">
                      + Inflows in {formatMonthShort(budget.monthKey)}
                    </dt>
                    <dd className="font-medium tabular-nums text-emerald-700">
                      {formatMoney(
                        BigInt(budget.rtaBreakdown.inflowsInCurrentMonth),
                        plan,
                      )}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-600">
                      Cash Overspending in Previous Month
                    </dt>
                    <dd className="font-medium tabular-nums text-red-600">
                      {formatMoney(
                        BigInt(
                          budget.rtaBreakdown.cashOverspendingInPreviousMonth,
                        ),
                        plan,
                      )}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-600">
                      − Assigned in {formatMonthShort(budget.monthKey)}
                    </dt>
                    <dd className="font-medium tabular-nums">
                      {formatMoney(
                        -BigInt(budget.rtaBreakdown.assignedInCurrentMonth),
                        plan,
                      )}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-600">− Assigned in Future</dt>
                    <dd className="font-medium tabular-nums">
                      {formatMoney(
                        -BigInt(budget.rtaBreakdown.assignedInFuture),
                        plan,
                      )}
                    </dd>
                  </div>
                  <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold">
                    <dt>Total Ready to Assign</dt>
                    <dd className="tabular-nums">
                      {formatMoney(
                        BigInt(budget.rtaBreakdown.totalReadyToAssign),
                        plan,
                      )}
                    </dd>
                  </div>
                </dl>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        </div>
      </header>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-2">
        <div className="flex items-center gap-2">
          {addingGroup ? (
            <form onSubmit={handleCreateGroup} className="flex items-center gap-1.5">
              <input
                type="text"
                autoFocus
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder="Category group name..."
                className="rounded-lg border border-teal-500 bg-white px-2.5 py-1 text-xs focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-teal-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-700"
              >
                Add
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddingGroup(false);
                  setNewGroupName("");
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-600"
              >
                Cancel
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setAddingGroup(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-teal-700 shadow-2xs transition hover:bg-teal-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Category Group
            </button>
          )}

          <button
            type="button"
            onClick={handleToggleCollapseAll}
            className="rounded-lg px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-200/70"
          >
            {allCollapsed ? "Expand all" : "Collapse all"}
          </button>
        </div>

        {/* Progress Bars Toggle (FR-012) */}
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setProgressBarsOn(true)}
            className={`rounded-md px-2.5 py-1 font-medium transition ${
              progressBarsOn
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Progress Bars On
          </button>
          <button
            type="button"
            onClick={() => setProgressBarsOn(false)}
            className={`rounded-md px-2.5 py-1 font-medium transition ${
              !progressBarsOn
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Progress Bars Off
          </button>
        </div>
      </div>

      {errorBanner && (
        <div className="border-b border-red-200 bg-red-50 px-5 py-2 text-xs text-red-700">
          {errorBanner}
        </div>
      )}

      {/* Main Split: Budget Grid + Right Inspector */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div
          className="flex-1 overflow-y-auto bg-white"
          onClick={() => setSelectedCategoryId(null)}
        >
          {/* Table Header */}
          <div className="sticky top-0 z-10 grid grid-cols-[minmax(200px,1fr)_130px_120px_130px] border-b border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            <div className="pl-5">Category</div>
            <div className="text-right">Assigned</div>
            <div className="text-right">Activity</div>
            <div className="text-right">Available</div>
          </div>

          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={allCategorySortableIds}
              strategy={verticalListSortingStrategy}
            >
              {budget.groups.map((grp) => {
                const grpActivity = BigInt(grp.activity);
                return (
                  <div key={grp.id}>
                    {/* Category Group Header Row */}
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="group grid grid-cols-[minmax(200px,1fr)_130px_120px_130px] items-center border-b border-slate-200 bg-slate-100/80 px-3 py-2 text-xs font-bold text-slate-800"
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleToggleGroupCollapse(grp)}
                          className="rounded p-0.5 text-slate-500 hover:bg-slate-200"
                        >
                          {grp.collapsed ? (
                            <ChevronRight className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <span className="truncate">{grp.name}</span>

                        {!grp.isSystem && (
                          <span className="ml-1 flex items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
                            <button
                              type="button"
                              onClick={() => {
                                setAddingCatGroupId(grp.id);
                                setNewCatName("");
                              }}
                              title="Add Category"
                              className="rounded p-1 text-teal-700 hover:bg-teal-100"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRenameGroup(grp)}
                              title="Rename group"
                              className="rounded p-1 text-slate-500 hover:bg-slate-200"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteGroup(grp)}
                              title="Delete group"
                              className="rounded p-1 text-slate-500 hover:bg-red-100 hover:text-red-600"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </span>
                        )}
                      </div>

                      <div className="pr-2 text-right tabular-nums text-slate-700">
                        {formatMoney(BigInt(grp.assigned), plan)}
                      </div>

                      <div className="text-right">
                        {grpActivity !== 0n ? (
                          <button
                            type="button"
                            onClick={() =>
                              setActivityTarget({
                                title: grp.name,
                                groupId: grp.id,
                              })
                            }
                            className="rounded px-2 py-0.5 tabular-nums text-slate-700 underline decoration-slate-300 hover:bg-slate-200"
                          >
                            {formatMoney(grpActivity, plan)}
                          </button>
                        ) : (
                          <span className="px-2 tabular-nums text-slate-400">
                            {formatMoney(0n, plan)}
                          </span>
                        )}
                      </div>

                      <div className="pr-2 text-right tabular-nums text-slate-900">
                        {formatMoney(BigInt(grp.available), plan)}
                      </div>
                    </div>

                    {/* Inline Add Category Row */}
                    {addingCatGroupId === grp.id && (
                      <form
                        onClick={(e) => e.stopPropagation()}
                        onSubmit={(e) => handleCreateCategory(e, grp.id)}
                        className="flex items-center gap-2 border-b border-teal-100 bg-teal-50/50 px-8 py-2"
                      >
                        <input
                          type="text"
                          autoFocus
                          value={newCatName}
                          onChange={(e) => setNewCatName(e.target.value)}
                          placeholder="New category name..."
                          className="w-64 rounded-lg border border-teal-500 bg-white px-2.5 py-1 text-xs focus:outline-none"
                        />
                        <button
                          type="submit"
                          className="rounded-lg bg-teal-600 px-3 py-1 text-xs font-semibold text-white hover:bg-teal-700"
                        >
                          Add Category
                        </button>
                        <button
                          type="button"
                          onClick={() => setAddingCatGroupId(null)}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-600"
                        >
                          Cancel
                        </button>
                      </form>
                    )}

                    {/* Category Rows */}
                    {!grp.collapsed &&
                      grp.categories.map((cat) => (
                        <SortableCategoryRow
                          key={cat.id}
                          cat={cat}
                          plan={plan}
                          budget={budget}
                          selected={selectedCategoryId === cat.id}
                          progressBarsOn={progressBarsOn}
                          onSelect={() => setSelectedCategoryId(cat.id)}
                          onAssign={handleAssign}
                          onMoveMoney={handleMoveMoney}
                          onOpenActivity={() =>
                            setActivityTarget({
                              title: cat.name,
                              categoryId: cat.id,
                            })
                          }
                          onRename={handleRenameCategory}
                          onDelete={handleDeleteCategory}
                        />
                      ))}
                  </div>
                );
              })}
            </SortableContext>
          </DndContext>
        </div>

        {/* Right Inspector Panel */}
        <BudgetInspector
          plan={plan}
          budget={budget}
          selectedCategory={selectedCategory}
          onReload={reloadBudget}
        />
      </div>

      {/* Activity Drill-Down Modal */}
      {activityTarget && (
        <ActivityModal
          open={Boolean(activityTarget)}
          onOpenChange={(open) => {
            if (!open) setActivityTarget(null);
          }}
          plan={plan}
          monthKey={budget.monthKey}
          title={activityTarget.title}
          categoryId={activityTarget.categoryId}
          groupId={activityTarget.groupId}
        />
      )}
    </div>
  );
}
