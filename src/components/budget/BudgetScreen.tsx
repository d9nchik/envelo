"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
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
  AlertTriangle,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  GripVertical,
  History,
  Info,
  PanelRight,
  Pencil,
  Plus,
  Redo2,
  Search,
  SlidersHorizontal,
  StickyNote,
  Trash2,
  Undo2,
  X,
  XCircle,
} from "lucide-react";
import type {
  AutoAssignStrategy,
  BudgetMonthViewDTO,
  CategoryBudgetRowDTO,
  CategoryGroupBudgetDTO,
  PlanDTO,
} from "@/lib/types";
import { usePlan } from "@/components/shell/PlanProvider";
import {
  useConfirm,
  usePrompt,
  useToast,
} from "@/components/ui/UiFeedbackProvider";
import {
  addMonths,
  formatMoney,
  formatMonthLong,
  formatMonthShort,
  parseMonthKey,
  toMonthKey,
} from "@/domain/formatting";
import { maxBigInt } from "@/domain/milliunits";
import { apiFetch, ApiError } from "@/lib/client-api";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { BudgetInspector } from "./BudgetInspector";
import { MoveMoneyPopover } from "./MoveMoneyPopover";
import { ActivityModal } from "./ActivityModal";
import { RecentMovesModal } from "./RecentMovesModal";
import { FocusedViewsModal } from "./FocusedViewsModal";
import { DeleteCategoryModal } from "./DeleteCategoryModal";

type ActiveViewFilter =
  | "all"
  | "overspent"
  | "snoozed"
  | "underfunded"
  | "overfunded"
  | "money_available"
  | `custom:${string}`;

function SortableGroupWrapper({
  group,
  disabled,
  children,
}: {
  group: CategoryGroupBudgetDTO;
  disabled: boolean;
  children: (dragHandleProps: {
    attributes: ReturnType<typeof useSortable>["attributes"];
    listeners: ReturnType<typeof useSortable>["listeners"];
  }) => React.ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: `grp:${group.id}`,
    disabled: group.isSystem || disabled,
    data: { type: "group", group },
  });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.55 : 1,
      }}
    >
      {children({ attributes, listeners })}
    </div>
  );
}

function SortableCategoryRow({
  cat,
  plan,
  budget,
  checked,
  progressBarsOn,
  differentiateWithoutColor,
  onRowClick,
  onToggleCheck,
  onAssign,
  onMoveMoney,
  onOpenActivity,
  onRename,
  onHide,
  onDelete,
}: {
  cat: CategoryBudgetRowDTO;
  plan: PlanDTO;
  budget: BudgetMonthViewDTO;
  checked: boolean;
  progressBarsOn: boolean;
  differentiateWithoutColor: boolean;
  onRowClick: (e: React.MouseEvent) => void;
  onToggleCheck: () => void;
  onAssign: (categoryId: string, prevVal: bigint, nextVal: bigint) => Promise<void>;
  onMoveMoney: (params: {
    sourceCategoryId: string | null;
    targetCategoryId: string | null;
    amountMilliunits: bigint;
  }) => Promise<void>;
  onOpenActivity: () => void;
  onRename: (cat: CategoryBudgetRowDTO) => void;
  onHide: (cat: CategoryBudgetRowDTO) => void;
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
  let a11yIcon: React.ReactNode = null;

  if (cashOver < 0n) {
    pillClass = differentiateWithoutColor
      ? "border-2 border-red-900 bg-red-600 text-white hover:bg-red-700"
      : "bg-red-600 text-white hover:bg-red-700";
    a11yIcon = <XCircle className="h-3 w-3 shrink-0" />;
  } else if (creditOver < 0n || tEval.status === "underfunded") {
    pillClass = differentiateWithoutColor
      ? "border-2 border-dashed border-amber-700 bg-amber-200 text-amber-950 hover:bg-amber-300"
      : "bg-amber-200 text-amber-950 hover:bg-amber-300";
    a11yIcon = <AlertTriangle className="h-3 w-3 shrink-0" />;
  } else if (available > 0n) {
    pillClass = differentiateWithoutColor
      ? "border border-emerald-700 bg-emerald-100 text-emerald-900 hover:bg-emerald-200"
      : "bg-emerald-100 text-emerald-900 hover:bg-emerald-200";
    a11yIcon = <Check className="h-3 w-3 shrink-0" />;
  }

  let progressBarColor = "bg-teal-500";
  let statusSubtitle = "";
  if (cashOver < 0n) {
    progressBarColor = "bg-red-500";
    statusSubtitle = `Overspent (${formatMoney(cashOver, plan)})`;
  } else if (creditOver < 0n) {
    progressBarColor = "bg-amber-500";
    statusSubtitle = `Credit overspent (${formatMoney(creditOver, plan)})`;
  } else if (cat.targetSnoozed) {
    progressBarColor = "bg-slate-300";
    statusSubtitle = "Snoozed";
  } else if (tEval.hasTarget) {
    if (tEval.status === "funded") {
      progressBarColor = "bg-emerald-500";
      statusSubtitle =
        BigInt(tEval.spentMilliunits) > 0n
          ? `Spent ${formatMoney(BigInt(tEval.spentMilliunits), plan)} of ${formatMoney(BigInt(tEval.totalToAssign), plan)}`
          : "Funded";
    } else if (tEval.isEventually) {
      progressBarColor = "bg-teal-400";
      statusSubtitle = `${formatMoney(BigInt(tEval.underfunded), plan)} more needed eventually`;
    } else {
      progressBarColor = "bg-amber-400";
      statusSubtitle = `${formatMoney(BigInt(tEval.underfunded), plan)} more needed`;
    }
  } else if (BigInt(cat.scheduledOutflows) > 0n) {
    progressBarColor =
      BigInt(tEval.scheduledNeed) > 0n ? "bg-amber-400" : "bg-emerald-500";
    statusSubtitle =
      BigInt(tEval.scheduledNeed) > 0n
        ? `${formatMoney(BigInt(tEval.scheduledNeed), plan)} needed for upcoming scheduled`
        : "Upcoming scheduled funded";
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      onClick={(e) => {
        e.stopPropagation();
        onRowClick(e);
      }}
      className={`group grid grid-cols-[minmax(220px,1fr)_130px_120px_140px] items-center border-b border-slate-100 px-3 py-2 text-sm transition ${
        checked ? "bg-teal-50/80" : "bg-white hover:bg-slate-50/80"
      }`}
    >
      {/* Checkbox + Drag + Category Name + Progress Bar */}
      <div className="flex min-w-0 items-center gap-2 pr-3">
        <input
          type="checkbox"
          checked={checked}
          aria-label={`Select ${cat.name}`}
          onClick={(e) => e.stopPropagation()}
          onChange={onToggleCheck}
          className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600"
        />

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
            {(cat.scheduledCount ?? 0) > 0 && (
              <span
                title={
                  cat.scheduledItems
                    ?.map(
                      (si) =>
                        `${si.date}: ${si.payeeName ?? "Scheduled"} (${formatMoney(BigInt(si.amountMilliunits), plan)})`,
                    )
                    .join("\n") ?? `${cat.scheduledCount} upcoming scheduled`
                }
                className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700"
              >
                <CalendarClock className="h-2.5 w-2.5" />
                {cat.scheduledCount} upcoming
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
                    onHide(cat);
                  }}
                  title="Hide category"
                  className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                >
                  <EyeOff className="h-3 w-3" />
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

          {progressBarsOn &&
            (tEval.hasTarget ||
              BigInt(cat.scheduledOutflows) > 0n ||
              cashOver < 0n ||
              creditOver < 0n) &&
            (() => {
              // FR-094: YNAB-style dual-segment bar (hatched spent + solid remaining)
              const spent = BigInt(tEval.spentMilliunits);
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
              } else if (denom > 0n) {
                spentPct = Math.min(100, Number((spent * 100n) / denom));
                const totalFundedPct = Math.min(
                  100,
                  Number(((spent + fundedAvail) * 100n) / denom),
                );
                remainingPct = Math.max(0, totalFundedPct - spentPct);
              }

              const stripedClass =
                cashOver < 0n
                  ? "progress-striped-rose"
                  : creditOver < 0n || tEval.status === "underfunded"
                    ? "progress-striped-amber"
                    : "progress-striped-emerald";

              return (
                <div className="mt-1">
                  <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    {spentPct > 0 && (
                      <div
                        className={`h-full transition-all ${stripedClass}`}
                        style={{ width: `${spentPct}%` }}
                      />
                    )}
                    {remainingPct > 0 && (
                      <div
                        className={`h-full transition-all ${progressBarColor}`}
                        style={{ width: `${remainingPct}%` }}
                      />
                    )}
                  </div>
                  {statusSubtitle && (
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {statusSubtitle}
                    </div>
                  )}
                </div>
              );
            })()}
        </div>
      </div>

      {/* ASSIGNED cell */}
      <div
        className="flex justify-end"
        onClick={(e) => {
          e.stopPropagation();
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
                await onAssign(cat.id, assigned, nextVal);
              }
            }}
            onCancel={() => setEditingAssigned(false)}
            className="w-28 rounded-md border border-teal-500 bg-white px-2 py-1 text-sm font-medium text-slate-900 ring-2 ring-teal-500/20"
          />
        ) : (
          <button
            type="button"
            data-money="true"
            className="w-28 rounded-md px-2 py-1 text-right font-medium tabular-nums text-slate-800 transition hover:bg-slate-100"
          >
            {formatMoney(assigned, plan)}
          </button>
        )}
      </div>

      {/* ACTIVITY cell */}
      <div className="flex justify-end">
        {activity !== 0n ? (
          <button
            type="button"
            data-money="true"
            onClick={(e) => {
              e.stopPropagation();
              onOpenActivity();
            }}
            className="rounded-md px-2 py-1 text-right tabular-nums text-slate-700 underline decoration-slate-300 underline-offset-2 transition hover:bg-slate-100 hover:text-teal-700"
          >
            {formatMoney(activity, plan)}
          </button>
        ) : (
          <span
            data-money="true"
            className="px-2 py-1 text-right tabular-nums text-slate-400"
          >
            {formatMoney(0n, plan)}
          </span>
        )}
      </div>

      {/* AVAILABLE pill */}
      <div className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        <MoveMoneyPopover
          category={cat}
          groups={budget.groups}
          readyToAssign={BigInt(budget.readyToAssign)}
          plan={plan}
          onMove={onMoveMoney}
        >
          <button
            type="button"
            data-money="true"
            className={`inline-flex min-w-[92px] items-center justify-end gap-1 rounded-full px-2.5 py-0.5 text-right text-xs font-bold tabular-nums transition ${pillClass}`}
          >
            {differentiateWithoutColor && a11yIcon}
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
  const {
    plan,
    accounts,
    dataVersion,
    progressBarsOn,
    setProgressBarsOn,
    differentiateWithoutColor,
    canUndo,
    canRedo,
    undoBusy,
    pushCommand,
    undo,
    redo,
    bumpDataVersion,
    refreshPlan,
  } = usePlan();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { confirm, confirmChoice } = useConfirm();
  const prompt = usePrompt();
  const { toast } = useToast();

  const [budget, setBudget] = useState<BudgetMonthViewDTO>(initialBudget);
  const [selectedIds, setSelectedIds] = useState<string[]>(() => {
    const cid = searchParams.get("categoryId");
    return cid ? [cid] : [];
  });
  const [activeView, setActiveView] = useState<ActiveViewFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [hiddenOpen, setHiddenOpen] = useState(false);

  // FR-085: Responsive Inspector panel (collapsible on lg/xl, drawer/sheet on <lg)
  const [inspectorDockedOpen, setInspectorDockedOpen] = useState(true);
  const [inspectorDrawerOpen, setInspectorDrawerOpen] = useState(false);
  const [deletingCategory, setDeletingCategory] =
    useState<CategoryBudgetRowDTO | null>(null);

  // Month note inline editor (FR-019)
  const [editingMonthNote, setEditingMonthNote] = useState(false);
  const [monthNoteDraft, setMonthNoteDraft] = useState(initialBudget.monthNote);

  // Month picker
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState(
    () => parseMonthKey(initialBudget.monthKey).year,
  );

  // Quick Assign popover (FR-022)
  const [quickAssignOpen, setQuickAssignOpen] = useState(false);
  const [quickAssignTab, setQuickAssignTab] = useState<"auto" | "manual">("auto");
  const [manualTargetCat, setManualTargetCat] = useState("");
  const [manualAmount, setManualAmount] = useState<bigint>(0n);

  // Modals
  const [recentMovesOpen, setRecentMovesOpen] = useState(false);
  const [viewsModalOpen, setViewsModalOpen] = useState(false);
  const [activityTarget, setActivityTarget] = useState<{
    title: string;
    categoryId?: string;
    groupId?: string;
  } | null>(null);

  // Inline create group/category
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
    setMonthNoteDraft(initialBudget.monthNote);
    setPickerYear(parseMonthKey(initialBudget.monthKey).year);
    const cid = searchParams.get("categoryId");
    setSelectedIds(cid ? [cid] : []);
  }, [initialBudget, searchParams]);

  useEffect(() => {
    if (dataVersion > 0) {
      reloadBudget();
    }
  }, [dataVersion, reloadBudget]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );

  // Filter groups/categories by active Focused View + inline search (FR-032, FR-033, FR-093)
  const overspentCount = useMemo(
    () =>
      budget.groups
        .flatMap((g) => g.categories)
        .filter(
          (c) =>
            BigInt(c.cashOverspent) < 0n ||
            BigInt(c.creditOverspent) < 0n ||
            BigInt(c.available) < 0n,
        ).length,
    [budget.groups],
  );

  const visibleGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matchesCategory = (
      c: CategoryBudgetRowDTO,
      groupName: string,
    ): boolean => {
      if (q) {
        const hit =
          c.name.toLowerCase().includes(q) ||
          groupName.toLowerCase().includes(q);
        if (!hit) return false;
      }
      if (activeView === "all") return true;
      if (activeView === "overspent") {
        return (
          BigInt(c.cashOverspent) < 0n ||
          BigInt(c.creditOverspent) < 0n ||
          BigInt(c.available) < 0n
        );
      }
      if (activeView === "snoozed") return c.targetSnoozed;
      if (activeView === "underfunded")
        return BigInt(c.autoAssign.underfunded) > 0n;
      if (activeView === "overfunded") {
        if (!c.target) return false;
        return (
          BigInt(c.assigned) > BigInt(c.targetEval.totalToAssign) &&
          BigInt(c.available) > 0n
        );
      }
      if (activeView === "money_available") return BigInt(c.available) > 0n;
      if (activeView.startsWith("custom:")) {
        const vid = activeView.slice(7);
        const view = budget.focusedViews.find((v) => v.id === vid);
        return view ? view.categoryIds.includes(c.id) : true;
      }
      return true;
    };

    if (activeView === "all" && !q) return budget.groups;

    return budget.groups
      .map((g) => ({
        ...g,
        categories: g.categories.filter((c) => matchesCategory(c, g.name)),
      }))
      .filter((g) => g.categories.length > 0);
  }, [budget.groups, budget.focusedViews, activeView, searchQuery]);

  const allVisibleCategories = useMemo(
    () => visibleGroups.flatMap((g) => g.categories),
    [visibleGroups],
  );

  const selectedCategories = useMemo(
    () => allVisibleCategories.filter((c) => selectedIds.includes(c.id)),
    [allVisibleCategories, selectedIds],
  );

  const allCollapsed = useMemo(
    () => visibleGroups.length > 0 && visibleGroups.every((g) => g.collapsed),
    [visibleGroups],
  );

  const allChecked =
    allVisibleCategories.length > 0 &&
    allVisibleCategories.every((c) => selectedIds.includes(c.id));

  const handleToggleCollapseAll = useCallback(async () => {
    const next = !allCollapsed;
    setBudget((prev) => ({
      ...prev,
      groups: prev.groups.map((g) => ({ ...g, collapsed: next })),
    }));
    await apiFetch(`/api/plans/${plan.id}/category-groups`, {
      method: "PATCH",
      body: JSON.stringify({ collapseAll: next }),
    });
  }, [allCollapsed, plan.id]);

  const handleToggleSnooze = useCallback(
    async (categoryId: string, snoozed: boolean) => {
      const res = await apiFetch<{ budget: BudgetMonthViewDTO }>(
        `/api/plans/${plan.id}/budget/${budget.monthKey}`,
        {
          method: "PATCH",
          body: JSON.stringify({ action: "snooze", categoryId, snoozed }),
        },
      );
      setBudget(res.budget);
    },
    [plan.id, budget.monthKey],
  );

  // Plan Keyboard Shortcuts: Cmd+A, Escape, Shift+Z (Snooze), Cmd+Up/Down (Collapse/Expand), Up/Down & Shift+Up/Down
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (inInput) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setSelectedIds(allVisibleCategories.map((c) => c.id));
        return;
      }
      if (e.key === "Escape") {
        setSelectedIds([]);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        e.preventDefault();
        const collapse = e.key === "ArrowUp";
        setBudget((prev) => ({
          ...prev,
          groups: prev.groups.map((g) => ({ ...g, collapsed: collapse })),
        }));
        void apiFetch(`/api/plans/${plan.id}/category-groups`, {
          method: "PATCH",
          body: JSON.stringify({ collapseAll: collapse }),
        });
        return;
      }
      if (e.shiftKey && e.key.toLowerCase() === "z" && selectedCategories.length === 1) {
        e.preventDefault();
        const cat = selectedCategories[0]!;
        if (cat.target) {
          void handleToggleSnooze(cat.id, !cat.targetSnoozed);
        }
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (allVisibleCategories.length === 0) return;
        e.preventDefault();
        const lastId = selectedIds[selectedIds.length - 1];
        const curIdx = lastId
          ? allVisibleCategories.findIndex((c) => c.id === lastId)
          : -1;
        const nextIdx =
          e.key === "ArrowDown"
            ? Math.min(allVisibleCategories.length - 1, curIdx + 1)
            : Math.max(0, curIdx <= 0 ? 0 : curIdx - 1);
        const nextId = allVisibleCategories[nextIdx]!.id;
        if (e.shiftKey) {
          setSelectedIds((prev) =>
            prev.includes(nextId) ? prev : [...prev, nextId],
          );
        } else {
          setSelectedIds([nextId]);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    allVisibleCategories,
    selectedIds,
    selectedCategories,
    plan.id,
    handleToggleSnooze,
  ]);

  const handleAssign = async (
    categoryId: string,
    prevVal: bigint,
    nextVal: bigint,
  ) => {
    setErrorBanner(null);
    const ym = budget.monthKey;
    const res = await apiFetch<{ budget: BudgetMonthViewDTO }>(
      `/api/plans/${plan.id}/budget/${ym}`,
      {
        method: "PATCH",
        body: JSON.stringify({
          action: "assign",
          categoryId,
          assignedMilliunits: nextVal.toString(),
        }),
      },
    );
    setBudget(res.budget);

    pushCommand({
      label: "Assign budget",
      undo: async () => {
        await apiFetch(`/api/plans/${plan.id}/budget/${ym}`, {
          method: "PATCH",
          body: JSON.stringify({
            action: "assign",
            categoryId,
            assignedMilliunits: prevVal.toString(),
          }),
        });
      },
      redo: async () => {
        await apiFetch(`/api/plans/${plan.id}/budget/${ym}`, {
          method: "PATCH",
          body: JSON.stringify({
            action: "assign",
            categoryId,
            assignedMilliunits: nextVal.toString(),
          }),
        });
      },
    });
  };

  const handleMoveMoney = async (params: {
    sourceCategoryId: string | null;
    targetCategoryId: string | null;
    amountMilliunits: bigint;
  }) => {
    setErrorBanner(null);
    const ym = budget.monthKey;
    const res = await apiFetch<{ budget: BudgetMonthViewDTO }>(
      `/api/plans/${plan.id}/budget/${ym}`,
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

    pushCommand({
      label: "Move money",
      undo: async () => {
        await apiFetch(`/api/plans/${plan.id}/budget/${ym}`, {
          method: "PATCH",
          body: JSON.stringify({
            action: "move",
            sourceCategoryId: params.targetCategoryId,
            targetCategoryId: params.sourceCategoryId,
            amountMilliunits: params.amountMilliunits.toString(),
          }),
        });
      },
      redo: async () => {
        await apiFetch(`/api/plans/${plan.id}/budget/${ym}`, {
          method: "PATCH",
          body: JSON.stringify({
            action: "move",
            sourceCategoryId: params.sourceCategoryId,
            targetCategoryId: params.targetCategoryId,
            amountMilliunits: params.amountMilliunits.toString(),
          }),
        });
      },
    });
  };

  const handleRunAutoAssign = async (
    strategy: AutoAssignStrategy,
    categoryIds?: string[],
  ) => {
    const ym = budget.monthKey;
    let capToRta = false;

    // FR-091: When Ready to Assign is positive but smaller than total Underfunded,
    // offer priority-capped funding (default) vs full uncapped override.
    if (strategy === "underfunded") {
      const rtaNow = BigInt(budget.readyToAssign);
      const scopeCats = budget.groups
        .flatMap((g) => g.categories)
        .filter((c) =>
          categoryIds && categoryIds.length > 0
            ? categoryIds.includes(c.id)
            : !c.isCreditCardPayment,
        );
      const totalUnderfunded = scopeCats.reduce(
        (acc, c) => acc + BigInt(c.autoAssign.underfunded),
        0n,
      );
      if (rtaNow > 0n && totalUnderfunded > rtaNow) {
        const choice = await confirmChoice({
          title: "Ready to Assign is Less Than Underfunded",
          description: (
            <>
              You have{" "}
              <strong data-money="true">{formatMoney(rtaNow, plan)}</strong>{" "}
              Ready to Assign, while total underfunded is{" "}
              <strong data-money="true">
                {formatMoney(totalUnderfunded, plan)}
              </strong>
              . Priority funding covers overspending first, then upcoming
              scheduled transactions, then targets by due date.
            </>
          ),
          confirmLabel: `Fund Up to ${formatMoney(rtaNow, plan)}`,
          secondaryAction: {
            label: `Fund Full ${formatMoney(totalUnderfunded, plan)}`,
            tone: "danger",
          },
          cancelLabel: "Cancel",
        });
        if (choice === "cancel") return;
        capToRta = choice === "confirm";
      }
    }

    const res = await apiFetch<{
      budget: BudgetMonthViewDTO;
      previousAssignments: Array<{
        categoryId: string;
        assignedMilliunits: string;
      }>;
      cappedByRta?: boolean;
    }>(`/api/plans/${plan.id}/budget/${ym}`, {
      method: "PATCH",
      body: JSON.stringify({
        action: "auto_assign",
        strategy,
        categoryIds,
        ...(capToRta ? { capToRta: true } : {}),
      }),
    });
    setBudget(res.budget);

    if (res.previousAssignments && res.previousAssignments.length > 0) {
      const nextAssignments = res.previousAssignments.map((p) => {
        const updated = res.budget.groups
          .flatMap((g) => g.categories)
          .find((c) => c.id === p.categoryId);
        return {
          categoryId: p.categoryId,
          assignedMilliunits: updated?.assigned ?? "0",
        };
      });
      pushCommand({
        label: `Auto-Assign (${strategy})`,
        undo: async () => {
          await apiFetch(`/api/plans/${plan.id}/budget/${ym}`, {
            method: "PATCH",
            body: JSON.stringify({
              action: "restore_batch",
              entries: res.previousAssignments,
            }),
          });
        },
        redo: async () => {
          await apiFetch(`/api/plans/${plan.id}/budget/${ym}`, {
            method: "PATCH",
            body: JSON.stringify({
              action: "restore_batch",
              entries: nextAssignments,
            }),
          });
        },
      });
      if (res.cappedByRta) {
        toast({
          title: "Funded highest-priority categories up to Ready to Assign",
          tone: "success",
          onUndo: () => undo(),
        });
      }
    }
  };

  const handleSaveMonthNote = async () => {
    setEditingMonthNote(false);
    if (monthNoteDraft === budget.monthNote) return;
    const res = await apiFetch<{ budget: BudgetMonthViewDTO }>(
      `/api/plans/${plan.id}/budget/${budget.monthKey}`,
      {
        method: "PATCH",
        body: JSON.stringify({ action: "note", note: monthNoteDraft }),
      },
    );
    setBudget(res.budget);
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
    const nextName = await prompt({
      title: "Rename Category Group",
      defaultValue: grp.name,
      confirmLabel: "Rename",
    });
    if (!nextName || !nextName.trim() || nextName.trim() === grp.name) return;
    await apiFetch(`/api/plans/${plan.id}/category-groups/${grp.id}`, {
      method: "PATCH",
      body: JSON.stringify({ name: nextName.trim() }),
    });
    await reloadBudget();
  };

  const handleDeleteGroup = async (grp: CategoryGroupBudgetDTO) => {
    if (grp.isSystem) return;
    const ok = await confirm({
      title: `Delete "${grp.name}"?`,
      description: `Delete category group "${grp.name}" and its categories?`,
      confirmLabel: "Delete Group",
      tone: "danger",
    });
    if (!ok) return;
    await apiFetch(`/api/plans/${plan.id}/category-groups/${grp.id}`, {
      method: "DELETE",
    });
    toast({ title: `Deleted group "${grp.name}"`, tone: "info" });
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
    const nextName = await prompt({
      title: "Rename Category",
      defaultValue: cat.name,
      confirmLabel: "Rename",
    });
    if (!nextName || !nextName.trim() || nextName.trim() === cat.name) return;
    await apiFetch(`/api/plans/${plan.id}/categories/${cat.id}`, {
      method: "PATCH",
      body: JSON.stringify({ name: nextName.trim() }),
    });
    await reloadBudget();
  };

  const handleHideCategory = async (cat: CategoryBudgetRowDTO, hidden: boolean) => {
    await apiFetch(`/api/plans/${plan.id}/categories/${cat.id}`, {
      method: "PATCH",
      body: JSON.stringify({ hidden }),
    });
    setSelectedIds((prev) => prev.filter((id) => id !== cat.id));
    await reloadBudget();
  };

  const handleDeleteCategory = async (cat: CategoryBudgetRowDTO) => {
    // If category already has non-zero balance/assigned/activity/scheduled, open target picker directly (FR-090)
    const hasLocalBalance =
      BigInt(cat.available) !== 0n ||
      BigInt(cat.assigned) !== 0n ||
      BigInt(cat.activity) !== 0n ||
      (cat.scheduledCount ?? 0) > 0;
    if (hasLocalBalance) {
      setDeletingCategory(cat);
      return;
    }

    const ok = await confirm({
      title: `Delete "${cat.name}"?`,
      description: `Permanently delete category "${cat.name}"?`,
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!ok) return;

    try {
      await apiFetch(`/api/plans/${plan.id}/categories/${cat.id}`, {
        method: "DELETE",
      });
      setSelectedIds((prev) => prev.filter((id) => id !== cat.id));
      toast({ title: `Deleted category "${cat.name}"`, tone: "info" });
      await reloadBudget();
    } catch (err) {
      if (err instanceof ApiError && err.code === "REASSIGN_REQUIRED") {
        setDeletingCategory(cat);
      } else {
        setErrorBanner(
          err instanceof ApiError ? err.message : "Failed to delete category",
        );
      }
    }
  };

  const handleConfirmReassignDelete = async (reassignCategoryId: string) => {
    if (!deletingCategory) return;
    await apiFetch(
      `/api/plans/${plan.id}/categories/${deletingCategory.id}?reassignCategoryId=${encodeURIComponent(reassignCategoryId)}`,
      { method: "DELETE" },
    );
    setSelectedIds((prev) => prev.filter((id) => id !== deletingCategory.id));
    toast({
      title: `Deleted "${deletingCategory.name}" and reassigned history`,
      tone: "success",
    });
    setDeletingCategory(null);
    await reloadBudget();
    bumpDataVersion();
  };

  const canReorderGroups = activeView === "all" && !searchQuery.trim();

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const activeStr = String(active.id);
    const overStr = String(over.id);

    // FR-089: Category Group Drag-and-Drop Reordering
    if (activeStr.startsWith("grp:") && overStr.startsWith("grp:")) {
      if (!canReorderGroups) return;
      const activeGrpId = activeStr.slice(4);
      const overGrpId = overStr.slice(4);
      const nonSystem = budget.groups.filter((g) => !g.isSystem);
      const oldIdx = nonSystem.findIndex((g) => g.id === activeGrpId);
      const newIdx = nonSystem.findIndex((g) => g.id === overGrpId);
      if (oldIdx < 0 || newIdx < 0) return;

      const reordered = arrayMove(nonSystem, oldIdx, newIdx);
      const systemGroups = budget.groups.filter((g) => g.isSystem);
      setBudget((prev) => ({
        ...prev,
        groups: [...systemGroups, ...reordered],
      }));

      await apiFetch(`/api/plans/${plan.id}/category-groups`, {
        method: "PATCH",
        body: JSON.stringify({ groupOrder: reordered.map((g) => g.id) }),
      });
      await reloadBudget();
      return;
    }

    if (!activeStr.startsWith("cat:") || !overStr.startsWith("cat:")) return;

    const activeCatId = activeStr.slice(4);
    const overCatId = overStr.slice(4);

    let sourceGroup: CategoryGroupBudgetDTO | undefined;
    let targetGroup: CategoryGroupBudgetDTO | undefined;
    for (const g of budget.groups) {
      if (g.categories.some((c) => c.id === activeCatId)) sourceGroup = g;
      if (g.categories.some((c) => c.id === overCatId)) targetGroup = g;
    }
    if (
      !sourceGroup ||
      !targetGroup ||
      sourceGroup.isSystem ||
      targetGroup.isSystem
    ) {
      return;
    }

    const moves: Array<{
      categoryId: string;
      groupId: string;
      sortOrder: number;
    }> = [];

    if (sourceGroup.id === targetGroup.id) {
      const oldIdx = sourceGroup.categories.findIndex((c) => c.id === activeCatId);
      const newIdx = sourceGroup.categories.findIndex((c) => c.id === overCatId);
      const reordered = arrayMove(sourceGroup.categories, oldIdx, newIdx);
      reordered.forEach((c, i) =>
        moves.push({
          categoryId: c.id,
          groupId: sourceGroup!.id,
          sortOrder: (i + 1) * 10,
        }),
      );
    } else {
      const movedCat = sourceGroup.categories.find((c) => c.id === activeCatId)!;
      const nextSrc = sourceGroup.categories.filter((c) => c.id !== activeCatId);
      const targetIdx = targetGroup.categories.findIndex(
        (c) => c.id === overCatId,
      );
      const nextDst = [...targetGroup.categories];
      nextDst.splice(targetIdx, 0, movedCat);

      nextSrc.forEach((c, i) =>
        moves.push({
          categoryId: c.id,
          groupId: sourceGroup!.id,
          sortOrder: (i + 1) * 10,
        }),
      );
      nextDst.forEach((c, i) =>
        moves.push({
          categoryId: c.id,
          groupId: targetGroup!.id,
          sortOrder: (i + 1) * 10,
        }),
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

  const allGroupSortableIds = visibleGroups
    .filter((g) => !g.isSystem)
    .map((g) => `grp:${g.id}`);

  const allCategorySortableIds = visibleGroups.flatMap((g) =>
    g.categories.map((c) => `cat:${c.id}`),
  );

  // FR-091: Live preview totals for Header Assign -> Auto popover
  const nonCcCategories = useMemo(
    () =>
      budget.groups
        .flatMap((g) => g.categories)
        .filter((c) => !c.isCreditCardPayment),
    [budget.groups],
  );
  const autoAssignHeaderPreviews = useMemo(() => {
    const sum = (fn: (c: CategoryBudgetRowDTO) => bigint) =>
      nonCcCategories.reduce((acc, c) => acc + fn(c), 0n);
    return [
      {
        id: "underfunded" as AutoAssignStrategy,
        label: "Underfunded",
        amount: sum((c) => BigInt(c.autoAssign.underfunded)),
      },
      {
        id: "assigned_last_month" as AutoAssignStrategy,
        label: "Assigned Last Month",
        amount: sum((c) => BigInt(c.autoAssign.assignedLastMonth)),
      },
      {
        id: "spent_last_month" as AutoAssignStrategy,
        label: "Spent Last Month",
        amount: sum((c) => BigInt(c.autoAssign.spentLastMonth)),
      },
      {
        id: "average_assigned" as AutoAssignStrategy,
        label: "Average Assigned",
        amount: sum((c) => BigInt(c.autoAssign.averageAssigned)),
      },
      {
        id: "average_spent" as AutoAssignStrategy,
        label: "Average Spent",
        amount: sum((c) => BigInt(c.autoAssign.averageSpent)),
      },
    ];
  }, [nonCcCategories]);

  const builtInViews: Array<{ id: ActiveViewFilter; label: string; count?: number }> = [
    { id: "all", label: "All" },
    { id: "overspent", label: "Overspent", count: overspentCount },
    { id: "snoozed", label: "Snoozed" },
    { id: "underfunded", label: "Underfunded" },
    { id: "overfunded", label: "Overfunded" },
    { id: "money_available", label: "Money Available" },
  ];

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Top Header Banner */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-3">
        {/* Month Selector + Inline Month Note (FR-018, FR-019) */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                router.push(`/plans/${plan.id}/budget/${prevMonth}`)
              }
              aria-label="Previous Month"
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 transition hover:bg-slate-100"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <Popover.Root
              open={monthPickerOpen}
              onOpenChange={setMonthPickerOpen}
            >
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
              onClick={() =>
                router.push(`/plans/${plan.id}/budget/${nextMonth}`)
              }
              aria-label="Next Month"
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {/* Monthly Budget Note (FR-019) */}
          {editingMonthNote ? (
            <input
              type="text"
              autoFocus
              value={monthNoteDraft}
              onChange={(e) => setMonthNoteDraft(e.target.value)}
              onBlur={handleSaveMonthNote}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleSaveMonthNote();
                if (e.key === "Escape") {
                  setMonthNoteDraft(budget.monthNote);
                  setEditingMonthNote(false);
                }
              }}
              placeholder="Enter a note..."
              className="w-52 rounded-lg border border-teal-500 px-2.5 py-1 text-xs focus:outline-none"
            />
          ) : (
            <button
              type="button"
              onClick={() => setEditingMonthNote(true)}
              className="max-w-[220px] truncate rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              {budget.monthNote || "Enter a note..."}
            </button>
          )}
        </div>

        {/* Ready to Assign Banner + Breakdown + Quick Assign (FR-020–FR-022) */}
        <div
          className={`flex items-center gap-3 rounded-xl border px-4 py-2 ${rtaStyle}`}
        >
          <div>
            <div
              data-testid="rta-amount"
              data-money="true"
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
                    <dd data-money="true" className="font-medium tabular-nums">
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
                    <dd
                      data-money="true"
                      className="font-medium tabular-nums text-emerald-700"
                    >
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
                    <dd
                      data-money="true"
                      className="font-medium tabular-nums text-red-600"
                    >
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
                    <dd data-money="true" className="font-medium tabular-nums">
                      {formatMoney(
                        -BigInt(budget.rtaBreakdown.assignedInCurrentMonth),
                        plan,
                      )}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-600">− Assigned in Future</dt>
                    <dd data-money="true" className="font-medium tabular-nums">
                      {formatMoney(
                        -BigInt(budget.rtaBreakdown.assignedInFuture),
                        plan,
                      )}
                    </dd>
                  </div>
                  <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold">
                    <dt>Total Ready to Assign</dt>
                    <dd data-money="true" className="tabular-nums">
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

          {/* Quick Assign Popover (FR-022) */}
          <Popover.Root
            open={quickAssignOpen}
            onOpenChange={(next) => {
              setQuickAssignOpen(next);
              if (next) {
                setManualAmount(rta > 0n ? rta : 0n);
                const firstCat = budget.groups.flatMap((g) => g.categories)[0];
                setManualTargetCat(firstCat?.id ?? "");
              }
            }}
          >
            <Popover.Trigger asChild>
              <button
                type="button"
                className="rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-teal-700"
              >
                Assign
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                sideOffset={8}
                align="end"
                className="z-50 w-72 rounded-xl border border-slate-200 bg-white p-4 text-slate-900 shadow-xl"
              >
                <div className="mb-3 grid grid-cols-2 rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setQuickAssignTab("auto")}
                    className={`rounded-md py-1 ${
                      quickAssignTab === "auto"
                        ? "bg-white text-teal-700 shadow-2xs"
                        : "text-slate-600"
                    }`}
                  >
                    Auto
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickAssignTab("manual")}
                    className={`rounded-md py-1 ${
                      quickAssignTab === "manual"
                        ? "bg-white text-teal-700 shadow-2xs"
                        : "text-slate-600"
                    }`}
                  >
                    Manually
                  </button>
                </div>

                {quickAssignTab === "auto" ? (
                  <div className="space-y-1.5 text-xs">
                    {autoAssignHeaderPreviews.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={async () => {
                          setQuickAssignOpen(false);
                          await handleRunAutoAssign(p.id);
                        }}
                        className="flex w-full items-center justify-between rounded-lg border border-slate-200 px-3 py-2 font-medium hover:border-teal-500 hover:bg-teal-50"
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
                ) : (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!manualTargetCat || manualAmount <= 0n) return;
                      await handleMoveMoney({
                        sourceCategoryId: null,
                        targetCategoryId: manualTargetCat,
                        amountMilliunits: manualAmount,
                      });
                      setQuickAssignOpen(false);
                    }}
                    className="space-y-3 text-xs"
                  >
                    <div>
                      <label className="mb-1 block font-medium text-slate-700">
                        Amount
                      </label>
                      <MoneyInput
                        valueMilliunits={manualAmount}
                        formatSettings={plan}
                        onCommit={setManualAmount}
                        onLiveChange={setManualAmount}
                        ariaLabel="Quick Assign Amount"
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-medium text-slate-700">
                        To Category
                      </label>
                      <select
                        value={manualTargetCat}
                        onChange={(e) => setManualTargetCat(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                      >
                        {budget.groups.map((g) => (
                          <optgroup key={g.id} label={g.name}>
                            {g.categories.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </div>
                    <button
                      type="submit"
                      disabled={manualAmount <= 0n || !manualTargetCat}
                      className="w-full rounded-lg bg-teal-600 py-1.5 font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                    >
                      Assign Money
                    </button>
                  </form>
                )}
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        </div>

        {/* FR-085: Responsive Inspector Toggle Button (all viewports) */}
        <button
          type="button"
          onClick={() => {
            if (typeof window !== "undefined" && window.innerWidth < 1024) {
              setInspectorDrawerOpen((v) => !v);
            } else {
              setInspectorDockedOpen((v) => !v);
            }
          }}
          title="Toggle Budget Inspector"
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-teal-500 hover:text-teal-700"
        >
          <PanelRight className="h-4 w-4 text-teal-600" />
          <span>Inspector</span>
        </button>
      </header>

      {/* Row 1: Focused Views Bar (FR-032, FR-033, FR-093) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-5 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {builtInViews.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setActiveView(v.id)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-semibold transition ${
                activeView === v.id
                  ? v.id === "overspent"
                    ? "bg-rose-600 text-white shadow-2xs"
                    : "bg-teal-600 text-white shadow-2xs"
                  : v.id === "overspent" && (v.count ?? 0) > 0
                    ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              <span>{v.label}</span>
              {v.count !== undefined && v.count > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
                    activeView === v.id
                      ? "bg-white/25 text-white"
                      : "bg-rose-600 text-white"
                  }`}
                >
                  {v.count}
                </span>
              )}
            </button>
          ))}

          {budget.focusedViews.map((v) => {
            const fid: ActiveViewFilter = `custom:${v.id}`;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => setActiveView(fid)}
                className={`rounded-full px-3 py-1 font-semibold transition ${
                  activeView === fid
                    ? "bg-teal-600 text-white shadow-2xs"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                {v.icon ? `${v.icon} ` : ""}
                {v.name}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setViewsModalOpen(true)}
            className="ml-1 inline-flex items-center gap-1 rounded-full border border-slate-200 px-2.5 py-1 font-medium text-slate-600 hover:bg-slate-100"
          >
            <SlidersHorizontal className="h-3 w-3" />
            Views Menu
          </button>
        </div>

        {/* FR-093: Inline Category Search Box */}
        <div className="relative w-full sm:w-56">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter categories..."
            aria-label="Filter categories"
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1 pr-7 pl-8 text-xs text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              aria-label="Clear category filter"
              onClick={() => setSearchQuery("")}
              className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Row 2: Action Toolbar (+ Category Group, Undo/Redo, Recent Moves, Progress Bars) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-2">
        <div className="flex flex-wrap items-center gap-2">
          {addingGroup ? (
            <form
              onSubmit={handleCreateGroup}
              className="flex items-center gap-1.5"
            >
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

          {/* Global Undo / Redo (FR-015) */}
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white">
            <button
              type="button"
              disabled={!canUndo || undoBusy}
              onClick={undo}
              title="Undo (⌘Z)"
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <Undo2 className="h-3.5 w-3.5" />
              Undo
            </button>
            <span className="h-4 w-px bg-slate-200" />
            <button
              type="button"
              disabled={!canRedo || undoBusy}
              onClick={redo}
              title="Redo (⌘⇧Z)"
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <Redo2 className="h-3.5 w-3.5" />
              Redo
            </button>
          </div>

          {/* Recent Moves (FR-034) */}
          <button
            type="button"
            onClick={() => setRecentMovesOpen(true)}
            title="Previous 34 days of assigning and moving money"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <History className="h-3.5 w-3.5 text-slate-500" />
            Recent Moves
          </button>

          <button
            type="button"
            onClick={handleToggleCollapseAll}
            className="rounded-lg px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-200/70"
          >
            {allCollapsed ? "Expand all" : "Collapse all"}
          </button>
        </div>

        {/* Progress Bars Toggle */}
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
          className="flex-1 overflow-auto bg-white"
          onClick={() => setSelectedIds([])}
        >
          <div className="min-w-[610px]">
          {/* Table Header */}
          <div className="sticky top-0 z-10 grid grid-cols-[minmax(220px,1fr)_130px_120px_140px] items-center border-b border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={allChecked}
                aria-label="Check all categories"
                onClick={(e) => e.stopPropagation()}
                onChange={() =>
                  setSelectedIds(
                    allChecked ? [] : allVisibleCategories.map((c) => c.id),
                  )
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600"
              />
              <span className="pl-3">Category</span>
            </div>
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
              items={[...allGroupSortableIds, ...allCategorySortableIds]}
              strategy={verticalListSortingStrategy}
            >
              {visibleGroups.length === 0 ? (
                <div className="py-16 text-center text-sm text-slate-400">
                  {searchQuery.trim()
                    ? `No categories match "${searchQuery.trim()}".`
                    : "No categories match this Focused View."}
                </div>
              ) : (
                visibleGroups.map((grp) => {
                  const grpActivity = BigInt(grp.activity);
                  const grpIds = grp.categories.map((c) => c.id);
                  const grpChecked =
                    grpIds.length > 0 &&
                    grpIds.every((id) => selectedIds.includes(id));

                  return (
                    <SortableGroupWrapper
                      key={grp.id}
                      group={grp}
                      disabled={!canReorderGroups}
                    >
                      {({ attributes: grpDragAttrs, listeners: grpDragListeners }) => (
                        <>
                      {/* Category Group Header Row */}
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="group grid grid-cols-[minmax(220px,1fr)_130px_120px_140px] items-center border-b border-slate-200 bg-slate-100/80 px-3 py-2 text-xs font-bold text-slate-800"
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={grpChecked}
                            aria-label={`Select all in ${grp.name}`}
                            onChange={() => {
                              if (grpChecked) {
                                setSelectedIds((prev) =>
                                  prev.filter((id) => !grpIds.includes(id)),
                                );
                              } else {
                                setSelectedIds((prev) =>
                                  Array.from(new Set([...prev, ...grpIds])),
                                );
                              }
                            }}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600"
                          />
                          {!grp.isSystem && canReorderGroups && (
                            <button
                              type="button"
                              {...grpDragAttrs}
                              {...grpDragListeners}
                              aria-label={`Reorder group ${grp.name}`}
                              title="Drag to reorder group"
                              className="cursor-grab text-slate-300 opacity-0 transition group-hover:opacity-100 hover:text-slate-600 active:cursor-grabbing"
                            >
                              <GripVertical className="h-3.5 w-3.5" />
                            </button>
                          )}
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

                        <div
                          data-money="true"
                          className="pr-2 text-right tabular-nums text-slate-700"
                        >
                          {formatMoney(BigInt(grp.assigned), plan)}
                        </div>

                        <div className="text-right">
                          {grpActivity !== 0n ? (
                            <button
                              type="button"
                              data-money="true"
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
                            <span
                              data-money="true"
                              className="px-2 tabular-nums text-slate-400"
                            >
                              {formatMoney(0n, plan)}
                            </span>
                          )}
                        </div>

                        <div
                          data-money="true"
                          className="pr-2 text-right tabular-nums text-slate-900"
                        >
                          {formatMoney(BigInt(grp.available), plan)}
                        </div>
                      </div>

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

                      {!grp.collapsed &&
                        grp.categories.map((cat) => (
                          <SortableCategoryRow
                            key={cat.id}
                            cat={cat}
                            plan={plan}
                            budget={budget}
                            checked={selectedIds.includes(cat.id)}
                            progressBarsOn={progressBarsOn}
                            differentiateWithoutColor={
                              differentiateWithoutColor
                            }
                            onRowClick={(e) => {
                              if (e.metaKey || e.ctrlKey) {
                                setSelectedIds((prev) =>
                                  prev.includes(cat.id)
                                    ? prev.filter((x) => x !== cat.id)
                                    : [...prev, cat.id],
                                );
                              } else {
                                setSelectedIds([cat.id]);
                                // FR-085: On <1024px viewports, tapping a row opens the Inspector drawer/sheet
                                if (
                                  typeof window !== "undefined" &&
                                  window.innerWidth < 1024
                                ) {
                                  setInspectorDrawerOpen(true);
                                }
                              }
                            }}
                            onToggleCheck={() =>
                              setSelectedIds((prev) =>
                                prev.includes(cat.id)
                                  ? prev.filter((x) => x !== cat.id)
                                  : [...prev, cat.id],
                              )
                            }
                            onAssign={handleAssign}
                            onMoveMoney={handleMoveMoney}
                            onOpenActivity={() =>
                              setActivityTarget({
                                title: cat.name,
                                categoryId: cat.id,
                              })
                            }
                            onRename={handleRenameCategory}
                            onHide={(c) => handleHideCategory(c, true)}
                            onDelete={handleDeleteCategory}
                          />
                        ))}
                        </>
                      )}
                    </SortableGroupWrapper>
                  );
                })
              )}
            </SortableContext>
          </DndContext>

          {/* Hidden Categories Drawer (FR-025) */}
          {budget.hiddenCategories.categories.length > 0 && (
            <div onClick={(e) => e.stopPropagation()} className="mt-4">
              <div className="grid grid-cols-[minmax(220px,1fr)_130px_120px_140px] items-center border-y border-slate-200 bg-slate-100 px-3 py-2 text-xs font-bold text-slate-600">
                <button
                  type="button"
                  onClick={() => setHiddenOpen((v) => !v)}
                  className="flex items-center gap-1.5 text-left"
                >
                  {hiddenOpen ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                  Hidden Categories ({budget.hiddenCategories.categories.length})
                </button>
                <div data-money="true" className="pr-2 text-right tabular-nums">
                  {formatMoney(BigInt(budget.hiddenCategories.assigned), plan)}
                </div>
                <div data-money="true" className="pr-2 text-right tabular-nums">
                  {formatMoney(BigInt(budget.hiddenCategories.activity), plan)}
                </div>
                <div data-money="true" className="pr-2 text-right tabular-nums">
                  {formatMoney(BigInt(budget.hiddenCategories.available), plan)}
                </div>
              </div>

              {hiddenOpen &&
                budget.hiddenCategories.categories.map((hc) => (
                  <div
                    key={hc.id}
                    className="grid grid-cols-[minmax(220px,1fr)_130px_120px_140px] items-center border-b border-slate-100 bg-slate-50/70 px-3 py-2 text-xs text-slate-500"
                  >
                    <div className="flex items-center justify-between pl-6 pr-3">
                      <span className="truncate">{hc.name}</span>
                      <button
                        type="button"
                        onClick={() => handleHideCategory(hc, false)}
                        className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-teal-700 hover:bg-teal-50"
                      >
                        Unhide
                      </button>
                    </div>
                    <div data-money="true" className="pr-2 text-right tabular-nums">
                      {formatMoney(BigInt(hc.assigned), plan)}
                    </div>
                    <div data-money="true" className="pr-2 text-right tabular-nums">
                      {formatMoney(BigInt(hc.activity), plan)}
                    </div>
                    <div data-money="true" className="pr-2 text-right tabular-nums">
                      {formatMoney(BigInt(hc.available), plan)}
                    </div>
                  </div>
                ))}
            </div>
          )}
          </div>
        </div>

        {/* FR-085: Right Inspector Panel — collapsible docked on >=1024px (lg+), drawer/sheet on <1024px */}
        {inspectorDockedOpen && (
          <div className="hidden lg:flex">
            <BudgetInspector
              plan={plan}
              accounts={accounts}
              budget={budget}
              selectedCategories={selectedCategories}
              allVisibleCategories={allVisibleCategories}
              mode="docked"
              onClose={() => setInspectorDockedOpen(false)}
              onReload={reloadBudget}
              onRunAutoAssign={handleRunAutoAssign}
              onToggleSnooze={handleToggleSnooze}
              onPlanUpdated={refreshPlan}
            />
          </div>
        )}

        {inspectorDrawerOpen && (
          <div className="lg:hidden">
            <BudgetInspector
              plan={plan}
              accounts={accounts}
              budget={budget}
              selectedCategories={selectedCategories}
              allVisibleCategories={allVisibleCategories}
              mode="drawer"
              onClose={() => setInspectorDrawerOpen(false)}
              onReload={reloadBudget}
              onRunAutoAssign={handleRunAutoAssign}
              onToggleSnooze={handleToggleSnooze}
              onPlanUpdated={refreshPlan}
            />
          </div>
        )}
      </div>

      {/* Modals */}
      <DeleteCategoryModal
        open={Boolean(deletingCategory)}
        onOpenChange={(open) => {
          if (!open) setDeletingCategory(null);
        }}
        plan={plan}
        category={deletingCategory}
        groups={budget.groups}
        onConfirm={handleConfirmReassignDelete}
      />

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

      <RecentMovesModal
        open={recentMovesOpen}
        onOpenChange={setRecentMovesOpen}
        plan={plan}
      />

      <FocusedViewsModal
        open={viewsModalOpen}
        onOpenChange={setViewsModalOpen}
        plan={plan}
        groups={budget.groups}
        views={budget.focusedViews}
        onSaved={reloadBudget}
      />
    </div>
  );
}
