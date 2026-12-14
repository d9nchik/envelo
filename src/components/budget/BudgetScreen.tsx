"use client";

import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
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
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  EyeOff,
  Filter,
  FolderInput,
  GripVertical,
  History,
  Info,
  PanelRight,
  Plus,
  Redo2,
  Search,
  ShieldCheck,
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
  CategoryOptionDTO,
  PlanDTO,
} from "@/lib/types";
import { usePlan } from "@/components/shell/PlanProvider";
import {
  useConfirm,
  useToast,
} from "@/components/ui/UiFeedbackProvider";
import {
  addMonths,
  currentMonthKey,
  formatMoney,
  formatMonthLong,
  formatMonthShort,
  parseMonthKey,
  toMonthKey,
} from "@/domain/formatting";
import { absBigInt, maxBigInt, minBigInt } from "@/domain/milliunits";
import { apiFetch, ApiError } from "@/lib/client-api";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { CategoryCombobox } from "@/components/register/CategoryCombobox";
import { BudgetInspector } from "./BudgetInspector";
import { MobileBudgetList } from "./MobileBudgetList";
import { MoveMoneyPopover } from "./MoveMoneyPopover";
import { MobileMoreMenu } from "@/components/shell/MobileNavShell";
import { useMediaQuery } from "@/lib/use-media-query";
import { PerfProfiler } from "@/lib/perf/PerfProfiler";

const ActivityModal = dynamic(
  () => import("./ActivityModal").then((m) => m.ActivityModal),
  { ssr: false },
);
const RecentMovesModal = dynamic(
  () => import("./RecentMovesModal").then((m) => m.RecentMovesModal),
  { ssr: false },
);
const FocusedViewsModal = dynamic(
  () => import("./FocusedViewsModal").then((m) => m.FocusedViewsModal),
  { ssr: false },
);
const DeleteCategoryModal = dynamic(
  () => import("./DeleteCategoryModal").then((m) => m.DeleteCategoryModal),
  { ssr: false },
);

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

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

function GroupEditPopover({
  group,
  onRename,
  onHideGroup,
  onDelete,
  children,
}: {
  group: CategoryGroupBudgetDTO;
  onRename: (group: CategoryGroupBudgetDTO, newName: string) => Promise<void>;
  onHideGroup: (group: CategoryGroupBudgetDTO) => Promise<void>;
  onDelete: (group: CategoryGroupBudgetDTO) => void;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(group.name);
  const [busy, setBusy] = useState(false);

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setName(group.name);
      }}
    >
      <Popover.Trigger asChild>{children}</Popover.Trigger>
      {open && (
      <Popover.Portal>
        <Popover.Content
          sideOffset={6}
          align="start"
          onClick={(e) => e.stopPropagation()}
          className="z-50 w-64 rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-xl"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const trimmed = name.trim();
              if (!trimmed || trimmed === group.name) {
                setOpen(false);
                return;
              }
              setBusy(true);
              try {
                await onRename(group, trimmed);
                setOpen(false);
              } finally {
                setBusy(false);
              }
            }}
            className="space-y-2.5"
          >
            <div>
              <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Group Name
              </label>
              <input
                type="text"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div className="flex items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onHideGroup(group);
                      setOpen(false);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 font-medium text-slate-600 hover:bg-slate-100"
                >
                  <EyeOff className="h-3 w-3" />
                  Hide
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setOpen(false);
                    onDelete(group);
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2 py-1 font-medium text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="h-3 w-3" />
                  Delete
                </button>
              </div>
              <button
                type="submit"
                disabled={busy || !name.trim()}
                className="rounded-md bg-teal-600 px-3 py-1 font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                OK
              </button>
            </div>
          </form>
        </Popover.Content>
      </Popover.Portal>
      )}
    </Popover.Root>
  );
}

function CategoryEditPopover({
  cat,
  userGroups,
  open,
  onOpenChange,
  onRename,
  onMoveToGroup,
  onHide,
  onDelete,
  children,
}: {
  cat: CategoryBudgetRowDTO;
  userGroups: CategoryGroupBudgetDTO[];
  open: boolean;
  onOpenChange: (next: boolean) => void;
  onRename: (cat: CategoryBudgetRowDTO, newName: string) => Promise<void>;
  onMoveToGroup: (cat: CategoryBudgetRowDTO, targetGroupId: string) => Promise<void>;
  onHide: (cat: CategoryBudgetRowDTO) => void;
  onDelete: (cat: CategoryBudgetRowDTO) => void;
  children: React.ReactNode;
}) {
  const [name, setName] = useState(cat.name);
  const [groupId, setGroupId] = useState(cat.groupId);
  const [busy, setBusy] = useState(false);

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (next) {
          setName(cat.name);
          setGroupId(cat.groupId);
        }
      }}
    >
      <Popover.Trigger asChild>{children}</Popover.Trigger>
      {open && (
      <Popover.Portal>
        <Popover.Content
          sideOffset={6}
          align="start"
          onClick={(e) => e.stopPropagation()}
          className="z-50 w-68 rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-xl"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const trimmed = name.trim();
              if (!trimmed) return;
              setBusy(true);
              try {
                if (trimmed !== cat.name) {
                  await onRename(cat, trimmed);
                }
                if (groupId && groupId !== cat.groupId) {
                  await onMoveToGroup(cat, groupId);
                }
                onOpenChange(false);
              } finally {
                setBusy(false);
              }
            }}
            className="space-y-2.5"
          >
            <div>
              <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Category Name
              </label>
              <input
                type="text"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            {userGroups.length > 1 && (
              <div>
                <label className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  <FolderInput className="h-3 w-3" />
                  Move to Group
                </label>
                <select
                  value={groupId}
                  onChange={(e) => setGroupId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                >
                  {userGroups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    onOpenChange(false);
                    onHide(cat);
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 font-medium text-slate-600 hover:bg-slate-100"
                >
                  <EyeOff className="h-3 w-3" />
                  Hide
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    onOpenChange(false);
                    onDelete(cat);
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2 py-1 font-medium text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="h-3 w-3" />
                  Delete
                </button>
              </div>
              <button
                type="submit"
                disabled={busy || !name.trim()}
                className="rounded-md bg-teal-600 px-3 py-1 font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                OK
              </button>
            </div>
          </form>
        </Popover.Content>
      </Popover.Portal>
      )}
    </Popover.Root>
  );
}

function formatOrdinalDay(day: number): string {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${day}th`;
  switch (day % 10) {
    case 1:
      return `${day}st`;
    case 2:
      return `${day}nd`;
    case 3:
      return `${day}rd`;
    default:
      return `${day}th`;
  }
}

function formatTargetDueSuffix(target: CategoryBudgetRowDTO["target"]): string {
  if (!target) return "";
  if (target.cadence === "monthly") {
    if (target.isLastDayOfMonth) return "";
    if (target.dayOfMonth && target.dayOfMonth >= 1 && target.dayOfMonth <= 31) {
      return ` by the ${formatOrdinalDay(target.dayOfMonth)}`;
    }
    return "";
  }
  if (
    (target.cadence === "yearly" ||
      target.cadence === "custom" ||
      target.behavior === "debt_payoff_by_date") &&
    target.dueDate &&
    /^\d{4}-\d{2}/.test(target.dueDate)
  ) {
    return ` by ${formatMonthShort(target.dueDate.slice(0, 7))}`;
  }
  return "";
}

const SortableCategoryRow = React.memo(function SortableCategoryRow({
  cat,
  plan,
  monthKey,
  todayMonth,
  readyToAssign,
  budgetGroups,
  allCategories,
  userGroups,
  checked,
  editingAssignedInitialText,
  isEditingAssigned,
  progressBarsOn,
  differentiateWithoutColor,
  onRowClick,
  onToggleCheck,
  onStartEditAssigned,
  onCancelEditAssigned,
  onAssign,
  onAssignAndNavigate,
  onMoveMoney,
  onOpenActivity,
  onRenameDirect,
  onMoveToGroup,
  onHide,
  onDelete,
}: {
  cat: CategoryBudgetRowDTO;
  plan: PlanDTO;
  monthKey: string;
  todayMonth: string;
  readyToAssign: string;
  budgetGroups: CategoryGroupBudgetDTO[];
  allCategories: CategoryOptionDTO[];
  userGroups: CategoryGroupBudgetDTO[];
  checked: boolean;
  isEditingAssigned: boolean;
  editingAssignedInitialText?: string;
  progressBarsOn: boolean;
  differentiateWithoutColor: boolean;
  onRowClick: (catId: string, e: React.MouseEvent) => void;
  onToggleCheck: (catId: string) => void;
  onStartEditAssigned: (catId: string) => void;
  onCancelEditAssigned: (catId: string) => void;
  onAssign: (categoryId: string, prevVal: bigint, nextVal: bigint) => Promise<void>;
  onAssignAndNavigate: (
    categoryId: string,
    prevVal: bigint,
    nextVal: bigint,
    nav: "enter" | "tab" | "shift-tab",
  ) => Promise<void>;
  onMoveMoney: (params: {
    sourceCategoryId: string | null;
    targetCategoryId: string | null;
    amountMilliunits: bigint;
  }) => Promise<void>;
  onOpenActivity: (cat: CategoryBudgetRowDTO) => void;
  onRenameDirect: (cat: CategoryBudgetRowDTO, newName: string) => Promise<void>;
  onMoveToGroup: (cat: CategoryBudgetRowDTO, targetGroupId: string) => Promise<void>;
  onHide: (cat: CategoryBudgetRowDTO) => void;
  onDelete: (cat: CategoryBudgetRowDTO) => void;
}) {
  const [editPopoverOpen, setEditPopoverOpen] = useState(false);
  const [movePopoverOpen, setMovePopoverOpen] = useState(false);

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

  const assigned = BigInt(cat.assigned);
  const activity = BigInt(cat.activity);
  const available = BigInt(cat.available);
  const cashOver = BigInt(cat.cashOverspent);
  const creditOver = BigInt(cat.creditOverspent);
  const tEval = cat.targetEval;

  let pillClass = "bg-slate-100 text-slate-600 hover:bg-slate-200";
  let a11yIcon: React.ReactNode = null;
  let alwaysShowIcon: React.ReactNode = null;

  if (cashOver < 0n) {
    pillClass = differentiateWithoutColor
      ? "border-2 border-red-900 bg-red-600 text-white hover:bg-red-700"
      : "bg-red-600 text-white hover:bg-red-700";
    a11yIcon = <XCircle className="h-3 w-3 shrink-0" />;
  } else if (creditOver < 0n) {
    // FR-134: Credit Overspending always shows amber pill + CreditCard icon
    pillClass = differentiateWithoutColor
      ? "border-2 border-dashed border-amber-700 bg-amber-200 text-amber-950 hover:bg-amber-300"
      : "bg-amber-200 text-amber-950 hover:bg-amber-300";
    alwaysShowIcon = <CreditCard className="h-3 w-3 shrink-0" />;
  } else if (tEval.status === "underfunded") {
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

  const spent = BigInt(tEval.spentMilliunits);
  const underfundedAmt = BigInt(tEval.underfunded);
  const isFutureRefill =
    cat.target?.behavior === "refill" && monthKey > todayMonth;
  const dueSuffix = formatTargetDueSuffix(cat.target);

  let progressBarColor = "bg-emerald-400/75";
  let statusSubtitle: React.ReactNode = null;
  if (cashOver < 0n) {
    progressBarColor = "bg-red-500";
    statusSubtitle = (
      <>
        Overspent{" "}
        <span data-money="true" className="tabular-nums">
          {formatMoney(absBigInt(cashOver), plan)}
        </span>
      </>
    );
  } else if (creditOver < 0n) {
    progressBarColor = "bg-amber-500";
    statusSubtitle = (
      <>
        Credit overspent{" "}
        <span data-money="true" className="tabular-nums">
          {formatMoney(absBigInt(creditOver), plan)}
        </span>
      </>
    );
  } else if (cat.targetSnoozed) {
    progressBarColor = "bg-slate-300";
    statusSubtitle = "Snoozed";
  } else if (tEval.hasTarget) {
    if (tEval.status === "funded") {
      progressBarColor = "bg-emerald-500";
      if (spent > 0n && available <= 0n) {
        statusSubtitle = "Fully Spent";
      } else if (spent > 0n && available > 0n) {
        statusSubtitle = (
          <>
            Spent{" "}
            <span data-money="true" className="tabular-nums">
              {formatMoney(spent, plan)}
            </span>{" "}
            of{" "}
            <span data-money="true" className="tabular-nums">
              {formatMoney(spent + available, plan)}
            </span>
          </>
        );
      } else {
        statusSubtitle = "Funded";
      }
    } else if (tEval.status === "on_track" && !tEval.isEventually) {
      progressBarColor = "bg-emerald-500";
      if (spent > 0n && available <= 0n) {
        statusSubtitle = "On Track · Fully Spent";
      } else if (spent > 0n && available > 0n) {
        statusSubtitle = (
          <>
            On Track · Spent{" "}
            <span data-money="true" className="tabular-nums">
              {formatMoney(spent, plan)}
            </span>{" "}
            of{" "}
            <span data-money="true" className="tabular-nums">
              {formatMoney(spent + available, plan)}
            </span>
          </>
        );
      } else {
        statusSubtitle = "On Track";
      }
    } else if (tEval.isEventually) {
      progressBarColor = "bg-teal-400";
      const hasProgress = available > 0n || spent > 0n || assigned > 0n;
      statusSubtitle = (
        <>
          <span data-money="true" className="tabular-nums">
            {formatMoney(underfundedAmt, plan)}
          </span>{" "}
          {hasProgress ? "more needed eventually" : "needed eventually"}
        </>
      );
    } else {
      progressBarColor = "bg-amber-400";
      const hasProgress = isFutureRefill
        ? assigned > 0n
        : available > 0n || spent > 0n || assigned > 0n;
      statusSubtitle = (
        <>
          <span data-money="true" className="tabular-nums">
            {formatMoney(underfundedAmt, plan)}
          </span>{" "}
          {hasProgress ? "more needed" : "needed"}
          {dueSuffix}
        </>
      );
    }
  } else if (BigInt(cat.scheduledOutflows) > 0n) {
    const schedNeed = BigInt(tEval.scheduledNeed);
    progressBarColor = schedNeed > 0n ? "bg-amber-400" : "bg-emerald-500";
    if (schedNeed > 0n) {
      const hasProgress = BigInt(tEval.assignedSoFar) > 0n;
      statusSubtitle = (
        <>
          <span data-money="true" className="tabular-nums">
            {formatMoney(schedNeed, plan)}
          </span>{" "}
          {hasProgress ? "more needed" : "needed"} for scheduled
        </>
      );
    } else if (spent > 0n && available <= 0n) {
      statusSubtitle = "Fully Spent";
    } else if (spent > 0n && available > 0n) {
      statusSubtitle = (
        <>
          Spent{" "}
          <span data-money="true" className="tabular-nums">
            {formatMoney(spent, plan)}
          </span>{" "}
          of{" "}
          <span data-money="true" className="tabular-nums">
            {formatMoney(spent + available, plan)}
          </span>
        </>
      );
    } else {
      statusSubtitle = "Funded";
    }
  } else if (spent > 0n) {
    if (available <= 0n) {
      statusSubtitle = "Fully Spent";
    } else {
      statusSubtitle = (
        <>
          Spent{" "}
          <span data-money="true" className="tabular-nums">
            {formatMoney(spent, plan)}
          </span>{" "}
          of{" "}
          <span data-money="true" className="tabular-nums">
            {formatMoney(spent + available, plan)}
          </span>
        </>
      );
    }
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      onClick={(e) => {
        e.stopPropagation();
        onRowClick(cat.id, e);
      }}
      className={`group grid grid-cols-[minmax(160px,1fr)_105px_95px_118px] items-center border-b border-slate-100 px-3 py-2 text-sm transition xl:grid-cols-[minmax(220px,1fr)_130px_120px_140px] ${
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
          onChange={() => onToggleCheck(cat.id)}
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
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              {!cat.isCreditCardPayment ? (
                editPopoverOpen ? (
                  <CategoryEditPopover
                    cat={cat}
                    userGroups={userGroups}
                    open={true}
                    onOpenChange={setEditPopoverOpen}
                    onRename={onRenameDirect}
                    onMoveToGroup={onMoveToGroup}
                    onHide={onHide}
                    onDelete={onDelete}
                  >
                    <button
                      type="button"
                      onClick={(e) => e.stopPropagation()}
                      title="Edit category"
                      className="truncate text-left font-medium text-slate-900 underline-offset-2 hover:text-teal-700 hover:underline"
                    >
                      {cat.name}
                    </button>
                  </CategoryEditPopover>
                ) : (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditPopoverOpen(true);
                    }}
                    title="Edit category"
                    className="truncate text-left font-medium text-slate-900 underline-offset-2 hover:text-teal-700 hover:underline"
                  >
                    {cat.name}
                  </button>
                )
              ) : (
                <span className="truncate font-medium text-slate-900">
                  {cat.name}
                </span>
              )}
              {cat.note && (
                <span title={cat.note} className="shrink-0 text-slate-400">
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
            </div>
            {progressBarsOn && statusSubtitle && (
              <span className="shrink-0 text-xs text-slate-500">
                {statusSubtitle}
              </span>
            )}
          </div>

          {progressBarsOn &&
            (() => {
              // FR-094 / FR-136: YNAB-style dual-segment bar (hatched spent + solid remaining)
              const cycleTargetAmt = tEval.cycleTarget
                ? BigInt(tEval.cycleTarget)
                : 0n;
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
                // Multi-month (Yearly / Custom with due date) bar tracks full cycle progress (YNAB parity)
                const cycleFundedAmt = BigInt(tEval.cycleFunded ?? "0");
                const effDenom = maxBigInt(cycleTargetAmt, cycleFundedAmt);
                spentPct =
                  effDenom > 0n
                    ? Math.min(100, Number((spent * 100n) / effDenom))
                    : 0;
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
                const effDenom = maxBigInt(
                  totalGoal,
                  fundedAvail + spent + underfundedAmt,
                );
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

              const stripedClass =
                cashOver < 0n
                  ? "progress-striped-rose"
                  : cat.targetSnoozed
                    ? "progress-striped-slate"
                    : creditOver < 0n || tEval.status === "underfunded"
                      ? "progress-striped-amber"
                      : "progress-striped-emerald";

              const weekSegments =
                cat.target?.cadence === "weekly"
                  ? Math.max(4, Math.min(5, tEval.occurrencesInMonth ?? 4))
                  : 0;

              if (weekSegments > 0) {
                const segSize = 100 / weekSegments;
                const fundedEnd = Math.min(100, spentPct + remainingPct);
                return (
                  <div className="mt-1.5 flex w-full gap-1">
                    {Array.from({ length: weekSegments }, (_, i) => {
                      const segStart = i * segSize;
                      const segEnd = (i + 1) * segSize;
                      const segSpentWidth =
                        spentPct > segStart
                          ? Math.min(
                              100,
                              ((Math.min(spentPct, segEnd) - segStart) /
                                segSize) *
                                100,
                            )
                          : 0;
                      const remStart = Math.max(spentPct, segStart);
                      const remEnd = Math.min(fundedEnd, segEnd);
                      const segRemWidth =
                        remEnd > remStart
                          ? Math.min(
                              100 - segSpentWidth,
                              ((remEnd - remStart) / segSize) * 100,
                            )
                          : 0;

                      return (
                        <div
                          key={i}
                          className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100"
                        >
                          {segSpentWidth > 0 && (
                            <div
                              className={`h-full transition-all ${stripedClass}`}
                              style={{ width: `${segSpentWidth}%` }}
                            />
                          )}
                          {segRemWidth > 0 && (
                            <div
                              className={`h-full transition-all ${progressBarColor}`}
                              style={{ width: `${segRemWidth}%` }}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              }

              return (
                <div className="mt-1.5">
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
                </div>
              );
            })()}
        </div>
      </div>

      {/* ASSIGNED cell (FR-135 spreadsheet flow) */}
      <div
        className="flex justify-end"
        onClick={(e) => {
          e.stopPropagation();
          onStartEditAssigned(cat.id);
        }}
      >
        {isEditingAssigned ? (
          <MoneyInput
            valueMilliunits={assigned}
            initialText={editingAssignedInitialText}
            formatSettings={plan}
            autoFocus
            ariaLabel={`Assigned for ${cat.name}`}
            onCommit={async (nextVal) => {
              onCancelEditAssigned(cat.id);
              if (nextVal !== assigned) {
                await onAssign(cat.id, assigned, nextVal);
              }
            }}
            onCommitAndNavigate={async (nextVal, nav) => {
              await onAssignAndNavigate(cat.id, assigned, nextVal, nav);
            }}
            onCancel={() => onCancelEditAssigned(cat.id)}
            className="w-28 rounded-md border border-teal-500 bg-white px-2 py-1 text-sm font-medium text-slate-900 ring-2 ring-teal-500/20"
          />
        ) : (
          <button
            type="button"
            data-money="true"
            onFocus={() => onStartEditAssigned(cat.id)}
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
              onOpenActivity(cat);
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

      {/* AVAILABLE pill (FR-134, FR-135: $0.00 pill is non-clickable) */}
      <div className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        {available === 0n ? (
          <span
            data-money="true"
            className={`inline-flex min-w-[92px] items-center justify-end gap-1 rounded-full px-2.5 py-0.5 text-right text-xs font-bold tabular-nums ${pillClass.replace(/hover:bg-\S+/g, "")}`}
          >
            {alwaysShowIcon ?? (differentiateWithoutColor ? a11yIcon : null)}
            {formatMoney(0n, plan)}
          </span>
        ) : movePopoverOpen ? (
          <MoveMoneyPopover
            category={cat}
            groups={budgetGroups}
            allCategories={allCategories}
            readyToAssign={BigInt(readyToAssign)}
            plan={plan}
            open={true}
            onOpenChange={setMovePopoverOpen}
            onMove={onMoveMoney}
          >
            <button
              type="button"
              data-money="true"
              className={`inline-flex min-w-[92px] items-center justify-end gap-1 rounded-full px-2.5 py-0.5 text-right text-xs font-bold tabular-nums transition ${pillClass}`}
            >
              {alwaysShowIcon ?? (differentiateWithoutColor ? a11yIcon : null)}
              {formatMoney(available, plan)}
            </button>
          </MoveMoneyPopover>
        ) : (
          <button
            type="button"
            data-money="true"
            onClick={() => setMovePopoverOpen(true)}
            className={`inline-flex min-w-[92px] items-center justify-end gap-1 rounded-full px-2.5 py-0.5 text-right text-xs font-bold tabular-nums transition ${pillClass}`}
          >
            {alwaysShowIcon ?? (differentiateWithoutColor ? a11yIcon : null)}
            {formatMoney(available, plan)}
          </button>
        )}
      </div>
    </div>
  );
});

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
    showDaysOfBuffering,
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
  const { toast } = useToast();

  const [budget, setBudget] = useState<BudgetMonthViewDTO>(initialBudget);
  const [selectedIds, setSelectedIds] = useState<string[]>(() => {
    const cid = searchParams.get("categoryId");
    return cid ? [cid] : [];
  });
  const selectedStorageKey = `envelo_budget_selected_v1_${plan.id}`;
  const [selectedIdsLoaded, setSelectedIdsLoaded] = useState(false);
  const scrollStorageKey = `envelo_budget_scroll_v1_${plan.id}`;
  const listScrollRef = useRef<HTMLDivElement>(null);
  const scrollSaveTimerRef = useRef<number | null>(null);
  const skipNextDataVersionRef = useRef(0);
  const isMdUp = useMediaQuery("(min-width: 768px)", true);
  const isXlUp = useMediaQuery("(min-width: 1280px)", true);
  const budgetViewPrefsKey = `envelo_budget_view_v1_${plan.id}`;
  const [budgetViewPrefsLoaded, setBudgetViewPrefsLoaded] = useState(false);
  const [activeView, setActiveView] = useState<ActiveViewFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [hiddenOpen, setHiddenOpen] = useState(false);

  // FR-085: Responsive Inspector panel (collapsible docked on xl+, drawer/sheet on <xl)
  const [inspectorDockedOpen, setInspectorDockedOpen] = useState(true);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [mobileMonthSheetOpen, setMobileMonthSheetOpen] = useState(false);
  const [mobileRtaSheetOpen, setMobileRtaSheetOpen] = useState(false);

  // Honor ?view= query param (e.g., from Home screen Cover / Underfunded links)
  useEffect(() => {
    const viewParam = searchParams.get("view");
    if (
      viewParam === "all" ||
      viewParam === "overspent" ||
      viewParam === "snoozed" ||
      viewParam === "underfunded" ||
      viewParam === "overfunded" ||
      viewParam === "money_available"
    ) {
      setActiveView(viewParam);
    }
  }, [searchParams]);

  useEffect(() => {
    const cid = searchParams.get("categoryId");
    if (cid) {
      setSelectedIds([cid]);
      setSelectedIdsLoaded(true);
      return;
    }
    try {
      const raw = window.sessionStorage.getItem(selectedStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          const validIds = new Set(
            initialBudget.groups.flatMap((g) => g.categories.map((c) => c.id)),
          );
          const restored = parsed.filter(
            (id): id is string => typeof id === "string" && validIds.has(id),
          );
          if (restored.length > 0) {
            setSelectedIds(restored);
          }
        }
      }
    } catch {
      // ignore storage errors
    } finally {
      setSelectedIdsLoaded(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStorageKey]);

  useEffect(() => {
    if (!selectedIdsLoaded) return;
    try {
      if (selectedIds.length > 0) {
        window.sessionStorage.setItem(
          selectedStorageKey,
          JSON.stringify(selectedIds),
        );
      } else {
        window.sessionStorage.removeItem(selectedStorageKey);
      }
    } catch {
      // ignore storage errors
    }
  }, [selectedStorageKey, selectedIdsLoaded, selectedIds]);

  const flushScrollPosition = useCallback(() => {
    if (scrollSaveTimerRef.current !== null) {
      window.clearTimeout(scrollSaveTimerRef.current);
      scrollSaveTimerRef.current = null;
    }
    if (!listScrollRef.current) return;
    try {
      window.sessionStorage.setItem(
        scrollStorageKey,
        String(listScrollRef.current.scrollTop),
      );
    } catch {
      // ignore storage errors
    }
  }, [scrollStorageKey]);

  const saveListScrollPosition = useCallback(() => {
    if (scrollSaveTimerRef.current !== null) {
      window.clearTimeout(scrollSaveTimerRef.current);
    }
    scrollSaveTimerRef.current = window.setTimeout(() => {
      scrollSaveTimerRef.current = null;
      if (!listScrollRef.current) return;
      try {
        window.sessionStorage.setItem(
          scrollStorageKey,
          String(listScrollRef.current.scrollTop),
        );
      } catch {
        // ignore storage errors
      }
    }, 150);
  }, [scrollStorageKey]);

  useEffect(() => {
    return () => {
      if (scrollSaveTimerRef.current !== null) {
        window.clearTimeout(scrollSaveTimerRef.current);
      }
    };
  }, []);

  const navigateToMonth = useCallback(
    (targetMonthKey: string) => {
      flushScrollPosition();
      router.push(`/plans/${plan.id}/budget/${targetMonthKey}`, {
        scroll: false,
      });
    },
    [plan.id, router, flushScrollPosition],
  );

  useIsomorphicLayoutEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(scrollStorageKey);
      if (saved && listScrollRef.current) {
        const y = Number(saved);
        if (Number.isFinite(y) && y > 0) {
          listScrollRef.current.scrollTop = y;
        }
      }
    } catch {
      // ignore storage errors
    }
  }, [scrollStorageKey, initialBudget.monthKey, budgetViewPrefsLoaded]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(budgetViewPrefsKey);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<{
          activeView: ActiveViewFilter;
          inspectorDockedOpen: boolean;
        }>;
        if (typeof saved.inspectorDockedOpen === "boolean") {
          setInspectorDockedOpen(saved.inspectorDockedOpen);
        }
        if (typeof saved.activeView === "string") {
          const builtIn = new Set<string>([
            "all",
            "overspent",
            "snoozed",
            "underfunded",
            "overfunded",
            "money_available",
          ]);
          const isValidCustom =
            saved.activeView.startsWith("custom:") &&
            initialBudget.focusedViews.some(
              (v) => `custom:${v.id}` === saved.activeView,
            );
          if (builtIn.has(saved.activeView) || isValidCustom) {
            setActiveView(saved.activeView as ActiveViewFilter);
          }
        }
      }
    } catch {
      // ignore storage errors
    } finally {
      setBudgetViewPrefsLoaded(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [budgetViewPrefsKey]);

  useEffect(() => {
    if (!budgetViewPrefsLoaded) return;
    try {
      window.localStorage.setItem(
        budgetViewPrefsKey,
        JSON.stringify({ activeView, inspectorDockedOpen }),
      );
    } catch {
      // ignore storage errors
    }
  }, [budgetViewPrefsKey, budgetViewPrefsLoaded, activeView, inspectorDockedOpen]);
  const [inspectorDrawerOpen, setInspectorDrawerOpen] = useState(false);
  const [deletingCategory, setDeletingCategory] =
    useState<CategoryBudgetRowDTO | null>(null);
  const [deletingGroup, setDeletingGroup] =
    useState<CategoryGroupBudgetDTO | null>(null);

  // FR-132: Uncategorized virtual row selection
  const [uncategorizedSelected, setUncategorizedSelected] = useState(false);

  // FR-135: Lifted spreadsheet Assigned editor state
  const [editingAssigned, setEditingAssigned] = useState<{
    categoryId: string;
    initialText?: string;
  } | null>(null);

  // Month note inline editor (FR-019)
  const [editingMonthNote, setEditingMonthNote] = useState(false);
  const [monthNoteDraft, setMonthNoteDraft] = useState(initialBudget.monthNote);

  // Month picker
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState(
    () => parseMonthKey(initialBudget.monthKey).year,
  );

  // Quick Assign & Fix This popovers (FR-022, FR-133)
  const [quickAssignOpen, setQuickAssignOpen] = useState(false);
  const [quickAssignTab, setQuickAssignTab] = useState<"auto" | "manual">("auto");
  const [manualTargetCat, setManualTargetCat] = useState("");
  const [manualAmount, setManualAmount] = useState<bigint>(0n);
  const [fixThisOpen, setFixThisOpen] = useState(false);
  const [fixSourceCatId, setFixSourceCatId] = useState("");
  const [fixAmount, setFixAmount] = useState<bigint>(0n);

  // Modals
  const [recentMovesOpen, setRecentMovesOpen] = useState(false);
  const [viewsModalOpen, setViewsModalOpen] = useState(false);
  const [activityTarget, setActivityTarget] = useState<{
    title: string;
    categoryId?: string;
    groupId?: string;
    uncategorized?: boolean;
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
    if (cid) {
      setSelectedIds([cid]);
    } else {
      const validIds = new Set(
        initialBudget.groups.flatMap((g) => g.categories.map((c) => c.id)),
      );
      setSelectedIds((prev) => {
        const next = prev.filter((id) => validIds.has(id));
        return next.length === prev.length ? prev : next;
      });
    }
  }, [initialBudget, searchParams]);

  useEffect(() => {
    if (dataVersion === 0) return;
    if (skipNextDataVersionRef.current > 0) {
      skipNextDataVersionRef.current -= 1;
      return;
    }
    reloadBudget();
  }, [dataVersion, reloadBudget]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );

  // Filter groups/categories by active Focused View + inline search (FR-032, FR-033, FR-093, FR-130, FR-132)
  const allBudgetCategories = useMemo(
    () => budget.groups.flatMap((g) => g.categories),
    [budget.groups],
  );
  const userGroups = useMemo(
    () => budget.groups.filter((g) => !g.isSystem),
    [budget.groups],
  );
  const hasUncategorized = (budget.uncategorized?.count ?? 0) > 0;

  const {
    overspentCount,
    underfundedCount,
    overfundedCount,
    moneyAvailableCount,
    snoozedCount,
  } = useMemo(() => {
    let overspent = hasUncategorized ? 1 : 0;
    let underfunded = 0;
    let overfunded = 0;
    let moneyAvailable = 0;
    let snoozed = 0;
    for (const c of allBudgetCategories) {
      if (
        BigInt(c.cashOverspent) < 0n ||
        BigInt(c.creditOverspent) < 0n ||
        BigInt(c.available) < 0n
      ) {
        overspent++;
      }
      if (BigInt(c.autoAssign.underfunded) > 0n) underfunded++;
      if (BigInt(c.autoAssign.reduceOverfundingDelta ?? "0") < 0n) overfunded++;
      if (BigInt(c.available) > 0n) moneyAvailable++;
      if (c.targetSnoozed) snoozed++;
    }
    return {
      overspentCount: overspent,
      underfundedCount: underfunded,
      overfundedCount: overfunded,
      moneyAvailableCount: moneyAvailable,
      snoozedCount: snoozed,
    };
  }, [allBudgetCategories, hasUncategorized]);

  const showUncategorizedRow = useMemo(() => {
    if (!hasUncategorized) return false;
    const q = searchQuery.trim().toLowerCase();
    if (q && !"uncategorized transactions".includes(q)) return false;
    return activeView === "all" || activeView === "overspent";
  }, [hasUncategorized, searchQuery, activeView]);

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
        return BigInt(c.autoAssign.reduceOverfundingDelta ?? "0") < 0n;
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

  const visibleExpandedCategories = useMemo(
    () =>
      visibleGroups.flatMap((g) => (g.collapsed ? [] : g.categories)),
    [visibleGroups],
  );

  const budgetComboboxCategories = useMemo<CategoryOptionDTO[]>(
    () =>
      budget.groups.flatMap((g) =>
        g.categories.map((c) => ({
          id: c.id,
          groupId: g.id,
          groupName: g.name,
          name: c.name,
          isRta: false,
          isCreditCardPayment: c.isCreditCardPayment,
          hidden: c.hidden,
          availableMilliunits: c.available,
          cashOverspentMilliunits: c.cashOverspent,
          creditOverspentMilliunits: c.creditOverspent,
        })),
      ),
    [budget.groups],
  );

  const fundedComboboxCategories = useMemo(
    () =>
      budgetComboboxCategories.filter(
        (c) => BigInt(c.availableMilliunits ?? "0") > 0n,
      ),
    [budgetComboboxCategories],
  );

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const selectedCategories = useMemo(
    () => allVisibleCategories.filter((c) => selectedIdSet.has(c.id)),
    [allVisibleCategories, selectedIdSet],
  );

  const allCollapsed = useMemo(
    () => visibleGroups.length > 0 && visibleGroups.every((g) => g.collapsed),
    [visibleGroups],
  );

  const allChecked =
    allVisibleCategories.length > 0 &&
    allVisibleCategories.every((c) => selectedIdSet.has(c.id));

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
        setUncategorizedSelected(false);
        setEditingAssigned(null);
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
      // FR-135: Enter or digit on a single selected row opens its Assigned editor
      if (
        selectedCategories.length === 1 &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        const cat = selectedCategories[0]!;
        if (e.key === "Enter") {
          e.preventDefault();
          setEditingAssigned({ categoryId: cat.id });
          return;
        }
        if (/^[0-9.\-=]$/.test(e.key)) {
          e.preventDefault();
          setEditingAssigned({ categoryId: cat.id, initialText: e.key });
          return;
        }
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (allVisibleCategories.length === 0) return;
        e.preventDefault();
        setUncategorizedSelected(false);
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

  const handleAssign = useCallback(
    async (categoryId: string, prevVal: bigint, nextVal: bigint) => {
      setErrorBanner(null);
      const ym = budget.monthKey;
      const delta = nextVal - prevVal;

      // Optimistic local update for instant spreadsheet responsiveness
      let rollbackSnapshot: BudgetMonthViewDTO | null = null;
      setBudget((prev) => {
        rollbackSnapshot = prev;
        return {
          ...prev,
          readyToAssign: (BigInt(prev.readyToAssign) - delta).toString(),
          groups: prev.groups.map((g) => {
            const hasCat = g.categories.some((c) => c.id === categoryId);
            if (!hasCat) return g;
            return {
              ...g,
              assigned: (BigInt(g.assigned) + delta).toString(),
              available: (BigInt(g.available) + delta).toString(),
              categories: g.categories.map((c) => {
                if (c.id !== categoryId) return c;
                const nextAvail = BigInt(c.available) + delta;
                return {
                  ...c,
                  assigned: nextVal.toString(),
                  available: nextAvail.toString(),
                };
              }),
            };
          }),
        };
      });

      try {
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
      } catch (err) {
        if (rollbackSnapshot) setBudget(rollbackSnapshot);
        setErrorBanner(
          err instanceof ApiError ? err.message : "Failed to update assignment",
        );
      }
    },
    [plan.id, budget.monthKey, pushCommand],
  );

  // FR-135: Spreadsheet Assigned keyboard navigation (Enter / Tab / Shift+Tab)
  const handleAssignAndNavigate = useCallback(
    async (
      categoryId: string,
      prevVal: bigint,
      nextVal: bigint,
      nav: "enter" | "tab" | "shift-tab",
    ) => {
      const idx = visibleExpandedCategories.findIndex(
        (c) => c.id === categoryId,
      );
      const nextIdx = nav === "shift-tab" ? idx - 1 : idx + 1;
      const nextCat =
        nextIdx >= 0 && nextIdx < visibleExpandedCategories.length
          ? visibleExpandedCategories[nextIdx]!
          : null;

      if (nextCat) {
        setSelectedIds([nextCat.id]);
        setUncategorizedSelected(false);
        setEditingAssigned({ categoryId: nextCat.id });
      } else {
        setEditingAssigned(null);
      }

      if (nextVal !== prevVal) {
        await handleAssign(categoryId, prevVal, nextVal);
      }
    },
    [visibleExpandedCategories, handleAssign],
  );

  const handleMoveMoney = useCallback(
    async (params: {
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
    },
    [plan.id, budget.monthKey, pushCommand],
  );

  const handleRunAutoAssign = async (
    strategy: AutoAssignStrategy,
    categoryIds?: string[],
  ) => {
    const ym = budget.monthKey;
    const reclaimStrategies = new Set<AutoAssignStrategy>([
      "reduce_overfunding",
      "reset_available",
      "reset_assigned",
    ]);
    if (BigInt(budget.readyToAssign) < 0n && !reclaimStrategies.has(strategy)) {
      toast({
        title: "Ready to Assign is negative — fix over-assignment first",
        tone: "error",
      });
      return;
    }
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

  const handleRenameGroupDirect = async (
    grp: CategoryGroupBudgetDTO,
    nextName: string,
  ) => {
    if (grp.isSystem || !nextName.trim() || nextName.trim() === grp.name) return;
    await apiFetch(`/api/plans/${plan.id}/category-groups/${grp.id}`, {
      method: "PATCH",
      body: JSON.stringify({ name: nextName.trim() }),
    });
    await reloadBudget();
  };

  const handleHideGroup = async (grp: CategoryGroupBudgetDTO) => {
    if (grp.isSystem) return;
    await apiFetch(`/api/plans/${plan.id}/category-groups/${grp.id}`, {
      method: "PATCH",
      body: JSON.stringify({ hideCategories: true }),
    });
    const childSet = new Set(grp.categories.map((c) => c.id));
    setSelectedIds((prev) => prev.filter((id) => !childSet.has(id)));
    toast({ title: `Hid categories in "${grp.name}"`, tone: "info" });
    await reloadBudget();
  };

  const handleDeleteGroup = async (grp: CategoryGroupBudgetDTO) => {
    if (grp.isSystem) return;
    const hasLocalActivity = grp.categories.some(
      (c) =>
        BigInt(c.available) !== 0n ||
        BigInt(c.assigned) !== 0n ||
        BigInt(c.activity) !== 0n ||
        (c.scheduledCount ?? 0) > 0,
    );
    if (hasLocalActivity) {
      setDeletingGroup(grp);
      return;
    }

    const ok = await confirm({
      title: `Delete "${grp.name}"?`,
      description: `Delete category group "${grp.name}" and its ${grp.categories.length} ${grp.categories.length === 1 ? "category" : "categories"}?`,
      confirmLabel: "Delete Group",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await apiFetch(`/api/plans/${plan.id}/category-groups/${grp.id}`, {
        method: "DELETE",
      });
      toast({ title: `Deleted group "${grp.name}"`, tone: "info" });
      await reloadBudget();
    } catch (err) {
      if (err instanceof ApiError && err.code === "REASSIGN_REQUIRED") {
        setDeletingGroup(grp);
      } else {
        setErrorBanner(
          err instanceof ApiError ? err.message : "Failed to delete group",
        );
      }
    }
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

  const handleRenameCategoryDirect = useCallback(
    async (cat: CategoryBudgetRowDTO, nextName: string) => {
      if (!nextName.trim() || nextName.trim() === cat.name) return;
      await apiFetch(`/api/plans/${plan.id}/categories/${cat.id}`, {
        method: "PATCH",
        body: JSON.stringify({ name: nextName.trim() }),
      });
      await reloadBudget();
    },
    [plan.id, reloadBudget],
  );

  const handleMoveCategoryToGroup = useCallback(
    async (cat: CategoryBudgetRowDTO, targetGroupId: string) => {
      if (!targetGroupId || targetGroupId === cat.groupId) return;
      await apiFetch(`/api/plans/${plan.id}/categories/${cat.id}`, {
        method: "PATCH",
        body: JSON.stringify({ groupId: targetGroupId }),
      });
      await reloadBudget();
    },
    [plan.id, reloadBudget],
  );

  const handleHideCategory = useCallback(
    async (cat: CategoryBudgetRowDTO, hidden: boolean) => {
      await apiFetch(`/api/plans/${plan.id}/categories/${cat.id}`, {
        method: "PATCH",
        body: JSON.stringify({ hidden }),
      });
      setSelectedIds((prev) => prev.filter((id) => id !== cat.id));
      await reloadBudget();
    },
    [plan.id, reloadBudget],
  );

  const handleHideCategoryTrue = useCallback(
    (cat: CategoryBudgetRowDTO) => {
      void handleHideCategory(cat, true);
    },
    [handleHideCategory],
  );

  const handleDeleteCategory = useCallback(
    async (cat: CategoryBudgetRowDTO) => {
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
    },
    [plan.id, confirm, toast, reloadBudget],
  );

  const handleRowClick = useCallback((catId: string, e: React.MouseEvent) => {
    setUncategorizedSelected(false);
    if (e.metaKey || e.ctrlKey) {
      setSelectedIds((prev) =>
        prev.includes(catId)
          ? prev.filter((x) => x !== catId)
          : [...prev, catId],
      );
    } else {
      setSelectedIds([catId]);
      // FR-085: On <1280px viewports (mobile & iPad), tapping a row opens the Inspector drawer/sheet
      if (typeof window !== "undefined" && window.innerWidth < 1280) {
        setInspectorDrawerOpen(true);
      }
    }
  }, []);

  const handleToggleRowCheck = useCallback((catId: string) => {
    setUncategorizedSelected(false);
    setSelectedIds((prev) =>
      prev.includes(catId) ? prev.filter((x) => x !== catId) : [...prev, catId],
    );
  }, []);

  const handleStartEditAssigned = useCallback((catId: string) => {
    setUncategorizedSelected(false);
    setSelectedIds([catId]);
    setEditingAssigned({ categoryId: catId });
  }, []);

  const handleCancelEditAssigned = useCallback((catId: string) => {
    setEditingAssigned((cur) => (cur?.categoryId === catId ? null : cur));
  }, []);

  const handleOpenCategoryActivity = useCallback((cat: CategoryBudgetRowDTO) => {
    setActivityTarget({ title: cat.name, categoryId: cat.id });
  }, []);

  const handleConfirmReassignDelete = async (reassignCategoryId: string) => {
    if (deletingGroup) {
      await apiFetch(
        `/api/plans/${plan.id}/category-groups/${deletingGroup.id}?reassignCategoryId=${encodeURIComponent(reassignCategoryId)}`,
        { method: "DELETE" },
      );
      const childSet = new Set(deletingGroup.categories.map((c) => c.id));
      setSelectedIds((prev) => prev.filter((id) => !childSet.has(id)));
      toast({
        title: `Deleted group "${deletingGroup.name}" and reassigned history`,
        tone: "success",
      });
      setDeletingGroup(null);
      await reloadBudget();
      skipNextDataVersionRef.current += 1;
      bumpDataVersion();
      return;
    }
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
    skipNextDataVersionRef.current += 1;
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

  const todayMonth = currentMonthKey();
  const todayYear = parseMonthKey(todayMonth).year;
  const isCurrentMonth = budget.monthKey === todayMonth;
  const prevMonth = addMonths(budget.monthKey, -1);
  const nextMonth = addMonths(budget.monthKey, 1);
  const canGoNext = nextMonth <= budget.maxAccessibleMonth;

  const allSortableIds = useMemo(
    () => [
      ...visibleGroups.filter((g) => !g.isSystem).map((g) => `grp:${g.id}`),
      ...visibleGroups.flatMap((g) => g.categories.map((c) => `cat:${c.id}`)),
    ],
    [visibleGroups],
  );

  // FR-091 / FR-133: Live preview totals for Header Assign -> Auto popover
  const nonCcCategories = useMemo(
    () =>
      budget.groups
        .flatMap((g) => g.categories)
        .filter((c) => !c.isCreditCardPayment),
    [budget.groups],
  );
  const totalReclaimableOverfunding = useMemo(
    () =>
      allBudgetCategories.reduce(
        (acc, c) => acc + -BigInt(c.autoAssign.reduceOverfundingDelta ?? "0"),
        0n,
      ),
    [allBudgetCategories],
  );
  const autoAssignHeaderPreviews = useMemo(() => {
    const sum = (fn: (c: CategoryBudgetRowDTO) => bigint) =>
      nonCcCategories.reduce((acc, c) => acc + fn(c), 0n);
    const list: Array<{
      id: AutoAssignStrategy;
      label: string;
      amount: bigint;
      isReclaim?: boolean;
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
        id: "reduce_overfunding",
        label: "Reduce Overfunding",
        amount: totalReclaimableOverfunding,
        isReclaim: true,
      },
    ];
    return list;
  }, [nonCcCategories, totalReclaimableOverfunding]);

  // FR-130: Conditional Overspent pill (hidden when 0) & live counts on all built-in filter pills
  const builtInViews = useMemo(() => {
    const views: Array<{
      id: ActiveViewFilter;
      label: string;
      count?: number;
      alert?: boolean;
    }> = [{ id: "all", label: "All" }];
    if (overspentCount > 0) {
      views.push({
        id: "overspent",
        label: "Overspent",
        count: overspentCount,
        alert: true,
      });
    }
    views.push(
      { id: "underfunded", label: "Underfunded", count: underfundedCount },
      { id: "overfunded", label: "Overfunded", count: overfundedCount },
      {
        id: "money_available",
        label: "Money Available",
        count: moneyAvailableCount,
      },
    );
    if (snoozedCount > 0 || activeView === "snoozed") {
      views.push({ id: "snoozed", label: "Snoozed", count: snoozedCount });
    }
    return views;
  }, [
    overspentCount,
    underfundedCount,
    overfundedCount,
    moneyAvailableCount,
    snoozedCount,
    activeView,
  ]);

  const totalUnderfundedNeeded = autoAssignHeaderPreviews[0]?.amount ?? 0n;

  return (
    <PerfProfiler id="BudgetScreen">
    <div className="flex h-full flex-col overflow-hidden bg-slate-50 md:bg-white">
      {/* iOS-Inspired Compact Mobile Plan Header (<768px, mirrors IMG_1352 & IMG_1358) */}
      <header className="safe-pt shrink-0 border-b border-slate-200/80 bg-slate-50 px-3 pb-2.5 md:hidden">
        {/* Top Control Strip */}
        <div className="flex items-center justify-between gap-2">
          {/* Left Capsule: Filter + Search (+ Undo when available) */}
          <div className="inline-flex items-center rounded-full border border-slate-200 bg-white p-0.5 shadow-2xs">
            <button
              type="button"
              aria-label="Toggle category views"
              onClick={() => setMobileFiltersOpen((v) => !v)}
              className={`flex h-8 w-9 items-center justify-center rounded-full transition ${
                mobileFiltersOpen || activeView !== "all"
                  ? "bg-teal-600 text-white"
                  : "text-slate-700 hover:bg-slate-100"
              }`}
            >
              <Filter className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Search categories"
              onClick={() => setMobileSearchOpen((v) => !v)}
              className={`flex h-8 w-9 items-center justify-center rounded-full transition ${
                mobileSearchOpen || searchQuery.trim()
                  ? "bg-teal-600 text-white"
                  : "text-slate-700 hover:bg-slate-100"
              }`}
            >
              <Search className="h-4 w-4" />
            </button>
            {canUndo && (
              <button
                type="button"
                aria-label="Undo"
                disabled={undoBusy}
                onClick={undo}
                className="flex h-8 w-8 items-center justify-center rounded-full text-slate-700 hover:bg-slate-100 disabled:opacity-40"
              >
                <Undo2 className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Center Month Picker + Underfunded Subtitle */}
          <div className="flex min-w-0 flex-col items-center">
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => navigateToMonth(prevMonth)}
                aria-label="Previous Month"
                className="rounded-full p-1 text-slate-500 active:bg-slate-200"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setMobileMonthSheetOpen(true)}
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-base font-extrabold tracking-tight text-slate-900 active:bg-slate-200"
              >
                <span>{formatMonthShort(budget.monthKey)}</span>
                <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
              </button>
              <button
                type="button"
                disabled={!canGoNext}
                onClick={() => navigateToMonth(nextMonth)}
                aria-label="Next Month"
                className="rounded-full p-1 text-slate-500 active:bg-slate-200 disabled:opacity-30"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            {totalUnderfundedNeeded > 0n && (
              <span
                data-money="true"
                className="text-[11px] font-medium tabular-nums text-slate-500"
              >
                {formatMoney(totalUnderfundedNeeded, plan)} needed
              </span>
            )}
          </div>

          {/* Right Overflow Menu */}
          <MobileMoreMenu
            extraItems={
              <>
                <DropdownMenu.Item
                  onSelect={() => setAddingGroup(true)}
                  className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium outline-none hover:bg-slate-100"
                >
                  <Plus className="h-4 w-4 text-teal-600" />
                  Add Category Group
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  onSelect={() => setProgressBarsOn(!progressBarsOn)}
                  className="flex cursor-pointer items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-sm font-medium outline-none hover:bg-slate-100"
                >
                  <span>Progress Bars</span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-600">
                    {progressBarsOn ? "On" : "Off"}
                  </span>
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  onSelect={() => setRecentMovesOpen(true)}
                  className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium outline-none hover:bg-slate-100"
                >
                  <History className="h-4 w-4 text-slate-500" />
                  Recent Moves
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  onSelect={() => setViewsModalOpen(true)}
                  className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium outline-none hover:bg-slate-100"
                >
                  <SlidersHorizontal className="h-4 w-4 text-slate-500" />
                  Focused Views Menu
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  onSelect={handleToggleCollapseAll}
                  className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium outline-none hover:bg-slate-100"
                >
                  <ChevronDown className="h-4 w-4 text-slate-500" />
                  {allCollapsed ? "Expand All Groups" : "Collapse All Groups"}
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  onSelect={() => setInspectorDrawerOpen(true)}
                  className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium outline-none hover:bg-slate-100"
                >
                  <PanelRight className="h-4 w-4 text-teal-600" />
                  Month Summary / Auto-Assign
                </DropdownMenu.Item>
                {!isCurrentMonth && (
                  <DropdownMenu.Item
                    onSelect={() => navigateToMonth(todayMonth)}
                    className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-semibold text-teal-700 outline-none hover:bg-teal-50"
                  >
                    Jump to Today ({formatMonthShort(todayMonth)})
                  </DropdownMenu.Item>
                )}
              </>
            }
          />
        </div>

        {/* Full-Width Rounded Ready to Assign Pill (mirrors IMG_1358) */}
        <button
          type="button"
          onClick={() => {
            if (rta < 0n) {
              const deficit = absBigInt(rta);
              const bestFunded =
                fundedComboboxCategories.find(
                  (c) => BigInt(c.availableMilliunits ?? "0") >= deficit,
                ) ?? fundedComboboxCategories[0];
              setFixSourceCatId(bestFunded?.id ?? "");
              const bestAvail = BigInt(bestFunded?.availableMilliunits ?? "0");
              setFixAmount(
                bestAvail > 0n ? minBigInt(deficit, bestAvail) : deficit,
              );
            } else if (rta > 0n) {
              setManualAmount(rta);
              const firstCat = budget.groups.flatMap((g) => g.categories)[0];
              setManualTargetCat(firstCat?.id ?? "");
            }
            setMobileRtaSheetOpen(true);
          }}
          className={`mt-2.5 flex w-full items-center justify-between gap-2 rounded-full border px-4 py-2.5 text-left transition active:scale-[0.99] ${rtaStyle}`}
        >
          <span
            data-money="true"
            className="text-lg font-extrabold tracking-tight tabular-nums"
          >
            {formatMoney(rta, plan)}
          </span>
          <span className="inline-flex items-center gap-1 text-xs font-bold">
            <span>{rta < 0n ? "Fix Overassigned" : rta > 0n ? "Ready to Assign" : "All Money Assigned"}</span>
            <ChevronRight className="h-4 w-4" />
          </span>
        </button>

        {/* Compact Overspent Strip (only when overspentCount > 0, mirrors IMG_1358) */}
        {overspentCount > 0 && (
          <div className="mt-2 flex items-center justify-between gap-2 rounded-full border border-slate-200/80 bg-white px-3 py-1.5 shadow-2xs">
            <div className="flex min-w-0 items-center gap-2">
              <span className="flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-rose-100 px-1.5 text-xs font-bold tabular-nums text-rose-700">
                {overspentCount}
              </span>
              <span className="truncate text-xs font-semibold text-slate-800">
                {overspentCount === 1
                  ? "Overspent category"
                  : "Overspent categories"}
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                setActiveView(activeView === "overspent" ? "all" : "overspent")
              }
              className="shrink-0 rounded-full bg-teal-50 px-3 py-1 text-xs font-bold text-teal-700"
            >
              {activeView === "overspent" ? "Show All" : "Cover"}
            </button>
          </div>
        )}

        {/* Inline Add Group Form on Mobile */}
        {addingGroup && (
          <form
            onSubmit={handleCreateGroup}
            className="mt-2 flex items-center gap-1.5 rounded-2xl border border-teal-200 bg-white p-2"
          >
            <input
              type="text"
              autoFocus
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder="New category group name..."
              className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-1.5 text-sm focus:border-teal-500 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-xl bg-teal-600 px-3 py-1.5 text-xs font-bold text-white"
            >
              Add
            </button>
            <button
              type="button"
              onClick={() => {
                setAddingGroup(false);
                setNewGroupName("");
              }}
              className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600"
            >
              Cancel
            </button>
          </form>
        )}

        {/* Expandable Search Input on Mobile */}
        {(mobileSearchOpen || searchQuery.trim().length > 0) && (
          <div className="relative mt-2">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter categories..."
              aria-label="Filter categories"
              className="w-full rounded-full border border-slate-200 bg-white py-2 pr-9 pl-9 text-sm text-slate-900 shadow-2xs focus:border-teal-600 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear category filter"
                onClick={() => setSearchQuery("")}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Expandable Horizontal Focused Views Strip on Mobile */}
        {(mobileFiltersOpen || activeView !== "all") && (
          <div className="no-scrollbar mt-2 flex items-center gap-1.5 overflow-x-auto pb-0.5 text-xs">
            {builtInViews.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setActiveView(v.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold transition ${
                  activeView === v.id
                    ? v.alert
                      ? "bg-rose-600 text-white"
                      : "bg-teal-600 text-white"
                    : v.alert && (v.count ?? 0) > 0
                      ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                      : "border border-slate-200 bg-white text-slate-700"
                }`}
              >
                <span>{v.label}</span>
                {v.count !== undefined && v.count > 0 && (
                  <span className="rounded-full bg-black/10 px-1.5 text-[10px] font-bold">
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
                  className={`shrink-0 rounded-full px-3 py-1.5 font-semibold transition ${
                    activeView === fid
                      ? "bg-teal-600 text-white"
                      : "border border-slate-200 bg-white text-slate-700"
                  }`}
                >
                  {v.icon ? `${v.icon} ` : ""}
                  {v.name}
                </button>
              );
            })}
          </div>
        )}
      </header>

      {/* Desktop & iPad Top Header Banner (md+) */}
      <header className="safe-pt hidden flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 pb-2.5 md:flex xl:px-5 xl:pb-3">
        {/* Month Selector + Inline Month Note (FR-018, FR-019) */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => navigateToMonth(prevMonth)}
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
                      const isToday = mk === todayMonth;
                      return (
                        <button
                          key={mk}
                          type="button"
                          disabled={disabled}
                          onClick={() => {
                            setMonthPickerOpen(false);
                            navigateToMonth(mk);
                          }}
                          className={`relative rounded-lg py-1.5 text-xs font-medium transition ${
                            active
                              ? "bg-teal-600 text-white"
                              : disabled
                                ? "cursor-not-allowed text-slate-300"
                                : isToday
                                  ? "bg-teal-50 font-semibold text-teal-800 ring-1 ring-teal-400 hover:bg-teal-100"
                                  : "text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          {formatMonthShort(mk).split(" ")[0]}
                          {isToday && (
                            <span
                              aria-hidden="true"
                              className={`absolute top-1 right-1 h-1.5 w-1.5 rounded-full ${
                                active ? "bg-white" : "bg-teal-600"
                              }`}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                  {(pickerYear !== todayYear || !isCurrentMonth) && (
                    <div className="mt-2.5 border-t border-slate-100 pt-2">
                      <button
                        type="button"
                        onClick={() => {
                          setPickerYear(todayYear);
                          setMonthPickerOpen(false);
                          navigateToMonth(todayMonth);
                        }}
                        className="w-full rounded-lg bg-slate-100 py-1.5 text-xs font-semibold text-teal-700 transition hover:bg-teal-50"
                      >
                        Today ({formatMonthShort(todayMonth)})
                      </button>
                    </div>
                  )}
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>

            <span
              title={
                !canGoNext
                  ? "Before you can move to next month, you need to assign money this month."
                  : undefined
              }
              className="inline-flex"
            >
              <button
                type="button"
                disabled={!canGoNext}
                onClick={() => navigateToMonth(nextMonth)}
                aria-label="Next Month"
                className="rounded-lg border border-slate-200 p-1.5 text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </span>

            {!isCurrentMonth && (
              <button
                type="button"
                onClick={() => navigateToMonth(todayMonth)}
                className="ml-1 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-700 transition hover:bg-teal-100"
              >
                Today
              </button>
            )}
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

          {/* FR-133: Positive RTA -> Quick Assign; Negative RTA -> Red Fix This; Zero RTA -> neutral banner only */}
          {rta < 0n ? (
            <Popover.Root
              open={fixThisOpen}
              onOpenChange={(next) => {
                setFixThisOpen(next);
                if (next) {
                  const deficit = absBigInt(rta);
                  const bestFunded =
                    fundedComboboxCategories.find(
                      (c) => BigInt(c.availableMilliunits ?? "0") >= deficit,
                    ) ?? fundedComboboxCategories[0];
                  setFixSourceCatId(bestFunded?.id ?? "");
                  const bestAvail = BigInt(
                    bestFunded?.availableMilliunits ?? "0",
                  );
                  setFixAmount(
                    bestAvail > 0n ? minBigInt(deficit, bestAvail) : deficit,
                  );
                }
              }}
            >
              <Popover.Trigger asChild>
                <button
                  type="button"
                  className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-rose-700"
                >
                  Fix This
                </button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  sideOffset={8}
                  align="end"
                  className="z-50 w-80 rounded-xl border border-rose-200 bg-white p-4 text-xs text-slate-900 shadow-xl"
                >
                  <div className="mb-2 flex items-center gap-1.5 text-sm font-bold text-rose-700">
                    <AlertTriangle className="h-4 w-4" />
                    You assigned {formatMoney(absBigInt(rta), plan)} more than
                    you have
                  </div>
                  <p className="mb-3 text-slate-600">
                    Reclaim money from overfunded or funded categories to bring
                    Ready to Assign back to{" "}
                    <strong data-money="true">{formatMoney(0n, plan)}</strong>.
                  </p>

                  {totalReclaimableOverfunding > 0n && (
                    <button
                      type="button"
                      onClick={async () => {
                        setFixThisOpen(false);
                        await handleRunAutoAssign("reduce_overfunding");
                      }}
                      className="mb-3 flex w-full items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 font-semibold text-emerald-800 transition hover:bg-emerald-100"
                    >
                      <span>Reduce Overfunding</span>
                      <span data-money="true" className="tabular-nums">
                        +{formatMoney(totalReclaimableOverfunding, plan)}
                      </span>
                    </button>
                  )}

                  {fundedComboboxCategories.length > 0 && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!fixSourceCatId || fixAmount <= 0n) return;
                        await handleMoveMoney({
                          sourceCategoryId: fixSourceCatId,
                          targetCategoryId: null,
                          amountMilliunits: fixAmount,
                        });
                        setFixThisOpen(false);
                      }}
                      className="space-y-2.5 border-t border-slate-100 pt-2.5"
                    >
                      <div>
                        <label className="mb-1 block font-medium text-slate-700">
                          Move money back from
                        </label>
                        <CategoryCombobox
                          plan={plan}
                          categories={fundedComboboxCategories}
                          value={fixSourceCatId}
                          onChange={(cid) => {
                            setFixSourceCatId(cid);
                            const chosen = fundedComboboxCategories.find(
                              (c) => c.id === cid,
                            );
                            if (chosen?.availableMilliunits) {
                              setFixAmount(
                                minBigInt(
                                  absBigInt(rta),
                                  BigInt(chosen.availableMilliunits),
                                ),
                              );
                            }
                          }}
                          allowClear={false}
                          includeCreditCardPayments={true}
                          placeholder="Select funded category..."
                          ariaLabel="Source category to fix negative Ready to Assign"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block font-medium text-slate-700">
                          Amount to return to Ready to Assign
                        </label>
                        <MoneyInput
                          valueMilliunits={fixAmount}
                          formatSettings={plan}
                          onCommit={setFixAmount}
                          onLiveChange={setFixAmount}
                          ariaLabel="Fix Amount"
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={!fixSourceCatId || fixAmount <= 0n}
                        className="w-full rounded-lg bg-rose-600 py-1.5 font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                      >
                        Move to Ready to Assign
                      </button>
                    </form>
                  )}

                  {budget.futureAssignedByMonth.length > 0 && (
                    <div className="mt-3 border-t border-slate-100 pt-2.5">
                      <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Money Assigned in Future Months
                      </div>
                      <div className="space-y-1">
                        {budget.futureAssignedByMonth.map((f) => (
                          <Link
                            key={f.monthKey}
                            href={`/plans/${plan.id}/budget/${f.monthKey}`}
                            onClick={() => setFixThisOpen(false)}
                            className="flex items-center justify-between rounded-md px-2 py-1 text-teal-700 hover:bg-slate-50"
                          >
                            <span className="font-medium">
                              {formatMonthLong(f.monthKey)}
                            </span>
                            <span
                              data-money="true"
                              className="font-semibold tabular-nums"
                            >
                              {formatMoney(BigInt(f.assigned), plan)}
                            </span>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          ) : rta > 0n ? (
            <Popover.Root
              open={quickAssignOpen}
              onOpenChange={(next) => {
                setQuickAssignOpen(next);
                if (next) {
                  setManualAmount(rta);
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
                  className="z-50 w-76 rounded-xl border border-slate-200 bg-white p-4 text-slate-900 shadow-xl"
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
                            className={`font-semibold tabular-nums ${
                              p.isReclaim && p.amount > 0n
                                ? "text-emerald-700"
                                : "text-teal-700"
                            }`}
                          >
                            {p.isReclaim && p.amount > 0n ? "+" : ""}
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
                        <CategoryCombobox
                          plan={plan}
                          categories={budgetComboboxCategories}
                          value={manualTargetCat}
                          onChange={setManualTargetCat}
                          allowClear={false}
                          includeCreditCardPayments={true}
                          placeholder="Search categories..."
                          ariaLabel="Quick Assign Category"
                        />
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
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          {/* FR-119: Optional Days of Buffering KPI chip in Plan header */}
          {showDaysOfBuffering && (
            <Link
              href={`/plans/${plan.id}/reflect/age-of-money`}
              title="Days of Buffering (6-month average daily outflow). Click to view details in Reflect."
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50/70 px-2.5 py-1.5 text-xs font-semibold text-teal-800 transition hover:bg-teal-100"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-teal-600" />
              <span className="tabular-nums">
                {budget.daysOfBuffering !== null
                  ? `${budget.daysOfBuffering}d Buffer`
                  : "— Buffer"}
              </span>
            </Link>
          )}

          {/* FR-085: Responsive Inspector Toggle Button (all viewports) */}
          <button
            type="button"
            onClick={() => {
              if (typeof window !== "undefined" && window.innerWidth < 1280) {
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
        </div>
      </header>

      {/* FR-117: Stealing from the Future Alert Banner */}
      {budget.stealingFromFuture && (
        <div
          role="alert"
          data-testid="stealing-from-future-banner"
          className="flex flex-wrap items-center justify-between gap-3 border-b border-red-300 bg-red-600 px-5 py-2.5 text-xs text-white"
        >
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-100" />
            <div className="leading-snug">
              <span className="font-bold">
                You&apos;re stealing{" "}
                <span data-money="true" className="tabular-nums underline decoration-red-200">
                  {formatMoney(BigInt(budget.stealingFromFuture.stealingAmount), plan)}
                </span>{" "}
                from {formatMonthLong(budget.stealingFromFuture.firstNegativeMonth)}
              </span>
              {budget.stealingFromFuture.affectedMonthCount > 1 && (
                <span className="ml-1 text-red-100">
                  ({budget.stealingFromFuture.affectedMonthCount} future months affected)
                </span>
              )}
              <span className="ml-1.5 text-red-100">
                — Cash overspending or over-assigning here pushed a future month&apos;s Ready to Assign below zero.
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {overspentCount > 0 && (
              <button
                type="button"
                onClick={() => setActiveView("overspent")}
                className="rounded-lg bg-white/15 px-3 py-1 font-semibold text-white ring-1 ring-white/30 transition hover:bg-white/25"
              >
                Fix Overspending ({overspentCount})
              </button>
            )}
            <Link
              href={`/plans/${plan.id}/budget/${budget.stealingFromFuture.firstNegativeMonth}`}
              className="rounded-lg bg-white px-3 py-1 font-bold text-red-700 shadow-2xs transition hover:bg-red-50"
            >
              Go to {formatMonthShort(budget.stealingFromFuture.firstNegativeMonth)}
            </Link>
          </div>
        </div>
      )}

      {/* Row 1: Focused Views Bar (FR-032, FR-033, FR-093) — md+ only; mobile uses compact header */}
      <div className="hidden items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2 text-xs md:flex xl:px-5">
        <div className="no-scrollbar flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto xl:flex-wrap">
          {builtInViews.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setActiveView(v.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 font-semibold transition ${
                activeView === v.id
                  ? v.alert
                    ? "bg-rose-600 text-white shadow-2xs"
                    : "bg-teal-600 text-white shadow-2xs"
                  : v.alert && (v.count ?? 0) > 0
                    ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {v.alert && v.count !== undefined && v.count > 0 && (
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
              <span>{v.label}</span>
              {!v.alert && v.count !== undefined && v.count > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold tabular-nums ${
                    activeView === v.id
                      ? "bg-white/25 text-white"
                      : "bg-slate-200/80 text-slate-600"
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
            className="ml-1 inline-flex shrink-0 items-center gap-1 rounded-full border border-slate-200 px-2.5 py-1 font-medium text-slate-600 hover:bg-slate-100"
          >
            <SlidersHorizontal className="h-3 w-3" />
            Views Menu
          </button>
        </div>

        {/* FR-093: Inline Category Search Box */}
        <div className="relative w-44 shrink-0 xl:w-56">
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

      {/* Row 2: Action Toolbar (+ Category Group, Undo/Redo, Recent Moves, Progress Bars) — md+ only */}
      <div className="hidden flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2 md:flex xl:px-5">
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

      {/* Main Split: Mobile Card List (<md) OR Tablet/Desktop Grid (md+) + Right Inspector */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {!isMdUp ? (
          <MobileBudgetList
            plan={plan}
            budget={budget}
            allCategories={budgetComboboxCategories}
            visibleGroups={visibleGroups}
            showUncategorizedRow={showUncategorizedRow}
            activeView={activeView}
            overspentCount={overspentCount}
            searchQuery={searchQuery}
            progressBarsOn={progressBarsOn}
            differentiateWithoutColor={differentiateWithoutColor}
            addingCatGroupId={addingCatGroupId}
            newCatName={newCatName}
            hiddenOpen={hiddenOpen}
            onSetActiveViewAll={() => setActiveView("all")}
            onSelectUncategorized={() => {
              setSelectedIds([]);
              setUncategorizedSelected(true);
              setInspectorDrawerOpen(true);
            }}
            onToggleGroupCollapse={handleToggleGroupCollapse}
            onStartAddCat={(groupId) => {
              setAddingCatGroupId(groupId);
              setNewCatName("");
            }}
            onChangeNewCatName={setNewCatName}
            onSubmitAddCat={handleCreateCategory}
            onCancelAddCat={() => setAddingCatGroupId(null)}
            onOpenDetails={(cat) => {
              setUncategorizedSelected(false);
              setSelectedIds([cat.id]);
              setInspectorDrawerOpen(true);
            }}
            onAssign={handleAssign}
            onMoveMoney={handleMoveMoney}
            onQuickAutoAssignCategory={async (cat, strategy) => {
              await handleRunAutoAssign(strategy, [cat.id]);
            }}
            onToggleHiddenOpen={() => setHiddenOpen((v) => !v)}
            onUnhideCategory={(hc) => handleHideCategory(hc, false)}
          />
        ) : (
        <div
          ref={listScrollRef}
          onScroll={saveListScrollPosition}
          className="safe-pb-nav hidden flex-1 overflow-auto bg-white md:block"
          onClick={() => setSelectedIds([])}
        >
          <div className="min-w-0">
          {/* Table Header */}
          <div className="sticky top-0 z-10 grid grid-cols-[minmax(160px,1fr)_105px_95px_118px] items-center border-b border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 xl:grid-cols-[minmax(220px,1fr)_130px_120px_140px]">
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={allChecked}
                ref={(el) => {
                  if (el) el.indeterminate = !allChecked && selectedIds.length > 0;
                }}
                aria-label={
                  selectedIds.length > 0
                    ? "Deselect all categories"
                    : "Select all categories"
                }
                title={
                  selectedIds.length > 0
                    ? "Deselect all categories"
                    : "Select all categories"
                }
                onClick={(e) => e.stopPropagation()}
                onChange={() =>
                  setSelectedIds(
                    selectedIds.length > 0
                      ? []
                      : allVisibleCategories.map((c) => c.id),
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
              items={allSortableIds}
              strategy={verticalListSortingStrategy}
            >
              {/* FR-132: Pinned Virtual Uncategorized Transactions Top Row */}
              {showUncategorizedRow && (
                <div
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedIds([]);
                    setUncategorizedSelected(true);
                    if (
                      typeof window !== "undefined" &&
                      window.innerWidth < 1280
                    ) {
                      setInspectorDrawerOpen(true);
                    }
                  }}
                  className={`grid cursor-pointer grid-cols-[minmax(160px,1fr)_105px_95px_118px] items-center border-b border-rose-200 px-3 py-2.5 text-sm transition xl:grid-cols-[minmax(220px,1fr)_130px_120px_140px] ${
                    uncategorizedSelected
                      ? "bg-rose-100/80"
                      : "bg-rose-50/70 hover:bg-rose-100/60"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2 pr-3 pl-5">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                    <span className="truncate font-semibold text-rose-900">
                      Uncategorized Transactions
                    </span>
                    <span className="shrink-0 rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                      {budget.uncategorized.count}
                    </span>
                  </div>
                  <div className="pr-2 text-right font-medium text-slate-400">
                    —
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      data-money="true"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActivityTarget({
                          title: "Uncategorized Transactions",
                          uncategorized: true,
                        });
                      }}
                      className="rounded-md px-2 py-1 text-right tabular-nums text-rose-800 underline decoration-rose-300 underline-offset-2 transition hover:bg-rose-100"
                    >
                      {formatMoney(BigInt(budget.uncategorized.activity), plan)}
                    </button>
                  </div>
                  <div className="flex justify-end">
                    <span
                      data-money="true"
                      className="inline-flex min-w-[92px] items-center justify-end gap-1 rounded-full bg-red-600 px-2.5 py-0.5 text-right text-xs font-bold tabular-nums text-white"
                    >
                      {differentiateWithoutColor && (
                        <XCircle className="h-3 w-3 shrink-0" />
                      )}
                      {formatMoney(BigInt(budget.uncategorized.available), plan)}
                    </span>
                  </div>
                </div>
              )}

              {visibleGroups.length === 0 && !showUncategorizedRow ? (
                activeView === "overspent" && overspentCount === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
                    <CheckCircle2 className="h-10 w-10 text-emerald-500" />
                    <div>
                      <div className="text-sm font-semibold text-slate-900">
                        All overspending covered!
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        You have no overspent categories in{" "}
                        {formatMonthLong(budget.monthKey)}.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveView("all")}
                      className="rounded-lg bg-teal-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-teal-700"
                    >
                      View All Categories
                    </button>
                  </div>
                ) : (
                  <div className="py-16 text-center text-sm text-slate-400">
                    {searchQuery.trim()
                      ? `No categories match "${searchQuery.trim()}".`
                      : "No categories match this Focused View."}
                  </div>
                )
              ) : (
                visibleGroups.map((grp) => {
                  const grpActivity = BigInt(grp.activity);
                  const grpIds = grp.categories.map((c) => c.id);
                  const grpSelectedCount = grpIds.filter((id) =>
                    selectedIdSet.has(id),
                  ).length;
                  const grpChecked =
                    grpIds.length > 0 && grpSelectedCount === grpIds.length;
                  const grpIndeterminate =
                    grpSelectedCount > 0 && !grpChecked;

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
                        className="group grid grid-cols-[minmax(160px,1fr)_105px_95px_118px] items-center border-b border-slate-200 bg-slate-100/80 px-3 py-2 text-xs font-bold text-slate-800 xl:grid-cols-[minmax(220px,1fr)_130px_120px_140px]"
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={grpChecked}
                            ref={(el) => {
                              if (el) el.indeterminate = grpIndeterminate;
                            }}
                            aria-label={
                              grpSelectedCount > 0
                                ? `Deselect all in ${grp.name}`
                                : `Select all in ${grp.name}`
                            }
                            title={
                              grpSelectedCount > 0
                                ? `Deselect all in ${grp.name}`
                                : `Select all in ${grp.name}`
                            }
                            onChange={() => {
                              if (grpSelectedCount > 0) {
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
                          {!grp.isSystem ? (
                            <GroupEditPopover
                              group={grp}
                              onRename={handleRenameGroupDirect}
                              onHideGroup={handleHideGroup}
                              onDelete={handleDeleteGroup}
                            >
                              <button
                                type="button"
                                title="Edit category group"
                                className="truncate text-left underline-offset-2 hover:text-teal-700 hover:underline"
                              >
                                {grp.name}
                              </button>
                            </GroupEditPopover>
                          ) : (
                            <span className="truncate">{grp.name}</span>
                          )}

                          {!grp.isSystem && (
                            <button
                              type="button"
                              onClick={() => {
                                setAddingCatGroupId(grp.id);
                                setNewCatName("");
                              }}
                              title="Add Category"
                              aria-label={`Add category to ${grp.name}`}
                              className="ml-1 rounded p-1 text-teal-700 opacity-70 transition hover:bg-teal-100 hover:opacity-100"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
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
                            monthKey={budget.monthKey}
                            todayMonth={todayMonth}
                            readyToAssign={budget.readyToAssign}
                            budgetGroups={budget.groups}
                            allCategories={budgetComboboxCategories}
                            userGroups={userGroups}
                            checked={selectedIdSet.has(cat.id)}
                            isEditingAssigned={
                              editingAssigned?.categoryId === cat.id
                            }
                            editingAssignedInitialText={
                              editingAssigned?.categoryId === cat.id
                                ? editingAssigned.initialText
                                : undefined
                            }
                            progressBarsOn={progressBarsOn}
                            differentiateWithoutColor={
                              differentiateWithoutColor
                            }
                            onRowClick={handleRowClick}
                            onToggleCheck={handleToggleRowCheck}
                            onStartEditAssigned={handleStartEditAssigned}
                            onCancelEditAssigned={handleCancelEditAssigned}
                            onAssign={handleAssign}
                            onAssignAndNavigate={handleAssignAndNavigate}
                            onMoveMoney={handleMoveMoney}
                            onOpenActivity={handleOpenCategoryActivity}
                            onRenameDirect={handleRenameCategoryDirect}
                            onMoveToGroup={handleMoveCategoryToGroup}
                            onHide={handleHideCategoryTrue}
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

          {/* Hidden Categories Drawer (FR-025, FR-136: hidden during active Focused View or search) */}
          {activeView === "all" &&
            !searchQuery.trim() &&
            budget.hiddenCategories.categories.length > 0 && (
            <div onClick={(e) => e.stopPropagation()} className="mt-4">
              <div className="grid grid-cols-[minmax(160px,1fr)_105px_95px_118px] items-center border-y border-slate-200 bg-slate-100 px-3 py-2 text-xs font-bold text-slate-600 xl:grid-cols-[minmax(220px,1fr)_130px_120px_140px]">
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
                    className="grid grid-cols-[minmax(160px,1fr)_105px_95px_118px] items-center border-b border-slate-100 bg-slate-50/70 px-3 py-2 text-xs text-slate-500 xl:grid-cols-[minmax(220px,1fr)_130px_120px_140px]"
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
        )}

        {/* FR-085: Right Inspector Panel — collapsible docked on >=1280px (xl+), drawer/sheet on <1280px */}
        {inspectorDockedOpen && isXlUp && (
          <div className="hidden xl:flex">
            <PerfProfiler id="BudgetInspector">
              <BudgetInspector
                plan={plan}
                accounts={accounts}
                budget={budget}
                selectedCategories={selectedCategories}
                allVisibleCategories={allVisibleCategories}
                uncategorizedSelected={uncategorizedSelected}
                mode="docked"
                onClose={() => setInspectorDockedOpen(false)}
                onReload={reloadBudget}
                onMoveMoney={handleMoveMoney}
                onRunAutoAssign={handleRunAutoAssign}
                onToggleSnooze={handleToggleSnooze}
                onPlanUpdated={refreshPlan}
                onOpenActivity={handleOpenCategoryActivity}
              />
            </PerfProfiler>
          </div>
        )}

        {inspectorDrawerOpen && !isXlUp && (
          <div className="xl:hidden">
            <PerfProfiler id="BudgetInspector">
              <BudgetInspector
                plan={plan}
                accounts={accounts}
                budget={budget}
                selectedCategories={selectedCategories}
                allVisibleCategories={allVisibleCategories}
                uncategorizedSelected={uncategorizedSelected}
                mode="drawer"
                onClose={() => setInspectorDrawerOpen(false)}
                onReload={reloadBudget}
                onMoveMoney={handleMoveMoney}
                onRunAutoAssign={handleRunAutoAssign}
                onToggleSnooze={handleToggleSnooze}
                onPlanUpdated={refreshPlan}
                onOpenActivity={handleOpenCategoryActivity}
                onHideCategory={handleHideCategoryTrue}
                onDeleteCategory={handleDeleteCategory}
              />
            </PerfProfiler>
          </div>
        )}
      </div>

      {/* Mobile Month Picker Bottom Sheet (<md) */}
      {mobileMonthSheetOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center md:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px]"
            onClick={() => setMobileMonthSheetOpen(false)}
          />
          <div
            className="relative z-10 w-full rounded-t-3xl border-t border-slate-200 bg-white px-5 pt-4 shadow-2xl"
            style={{
              paddingBottom: "max(1.25rem, env(safe-area-inset-bottom))",
            }}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-300" />
            <div className="mb-3 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setPickerYear((y) => y - 1)}
                aria-label="Previous year"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-700"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="text-base font-extrabold text-slate-900">
                {pickerYear}
              </span>
              <button
                type="button"
                onClick={() => setPickerYear((y) => y + 1)}
                aria-label="Next year"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-700"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {Array.from({ length: 12 }, (_, idx) => {
                const mk = toMonthKey(pickerYear, idx + 1);
                const disabled = mk > budget.maxAccessibleMonth;
                const active = mk === budget.monthKey;
                const isToday = mk === todayMonth;
                return (
                  <button
                    key={mk}
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      setMobileMonthSheetOpen(false);
                      navigateToMonth(mk);
                    }}
                    className={`relative rounded-2xl py-3 text-sm font-bold transition ${
                      active
                        ? "bg-teal-600 text-white"
                        : disabled
                          ? "cursor-not-allowed bg-slate-50 text-slate-300"
                          : isToday
                            ? "bg-teal-50 text-teal-800 ring-1 ring-teal-400"
                            : "bg-slate-100 text-slate-800 active:bg-slate-200"
                    }`}
                  >
                    {formatMonthShort(mk).split(" ")[0]}
                  </button>
                );
              })}
            </div>
            {(pickerYear !== todayYear || !isCurrentMonth) && (
              <button
                type="button"
                onClick={() => {
                  setPickerYear(todayYear);
                  setMobileMonthSheetOpen(false);
                  navigateToMonth(todayMonth);
                }}
                className="mt-3 w-full rounded-full bg-slate-100 py-3 text-sm font-bold text-teal-700"
              >
                Jump to Today ({formatMonthShort(todayMonth)})
              </button>
            )}
          </div>
        </div>
      )}

      {/* Mobile Ready to Assign / Auto-Assign / Fix Overassigned Bottom Sheet (<md, mirrors IMG_1354) */}
      {mobileRtaSheetOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center md:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px]"
            onClick={() => setMobileRtaSheetOpen(false)}
          />
          <div
            className="relative z-10 max-h-[86dvh] w-full overflow-y-auto rounded-t-3xl border-t border-slate-200 bg-slate-50 px-5 pt-4 shadow-2xl"
            style={{
              paddingBottom: "max(1.25rem, env(safe-area-inset-bottom))",
            }}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-300" />
            <div className="mb-3 flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {formatMonthLong(budget.monthKey)}
                </div>
                <div
                  data-money="true"
                  className={`text-2xl font-extrabold tabular-nums ${
                    rta < 0n
                      ? "text-rose-700"
                      : rta > 0n
                        ? "text-emerald-700"
                        : "text-slate-900"
                  }`}
                >
                  {formatMoney(rta, plan)}
                </div>
              </div>
              <button
                type="button"
                aria-label="Close Ready to Assign sheet"
                onClick={() => setMobileRtaSheetOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {rta < 0n ? (
              <div className="space-y-3">
                <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900">
                  You assigned{" "}
                  <strong data-money="true" className="tabular-nums">
                    {formatMoney(absBigInt(rta), plan)}
                  </strong>{" "}
                  more than you have. Reclaim money from a funded category to
                  bring Ready to Assign back to zero.
                </div>

                {totalReclaimableOverfunding > 0n && (
                  <button
                    type="button"
                    onClick={async () => {
                      setMobileRtaSheetOpen(false);
                      await handleRunAutoAssign("reduce_overfunding");
                    }}
                    className="flex w-full items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-800"
                  >
                    <span>Reduce Overfunding</span>
                    <span data-money="true" className="tabular-nums">
                      +{formatMoney(totalReclaimableOverfunding, plan)}
                    </span>
                  </button>
                )}

                {fundedComboboxCategories.length > 0 && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!fixSourceCatId || fixAmount <= 0n) return;
                      await handleMoveMoney({
                        sourceCategoryId: fixSourceCatId,
                        targetCategoryId: null,
                        amountMilliunits: fixAmount,
                      });
                      setMobileRtaSheetOpen(false);
                    }}
                    className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4"
                  >
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-600">
                        Move money back from
                      </label>
                      <CategoryCombobox
                        plan={plan}
                        categories={fundedComboboxCategories}
                        value={fixSourceCatId}
                        onChange={(cid) => {
                          setFixSourceCatId(cid);
                          const chosen = fundedComboboxCategories.find(
                            (c) => c.id === cid,
                          );
                          if (chosen?.availableMilliunits) {
                            setFixAmount(
                              minBigInt(
                                absBigInt(rta),
                                BigInt(chosen.availableMilliunits),
                              ),
                            );
                          }
                        }}
                        allowClear={false}
                        includeCreditCardPayments={true}
                        placeholder="Select funded category..."
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-600">
                        Amount
                      </label>
                      <MoneyInput
                        valueMilliunits={fixAmount}
                        formatSettings={plan}
                        onCommit={setFixAmount}
                        onLiveChange={setFixAmount}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-base font-bold"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={!fixSourceCatId || fixAmount <= 0n}
                      className="w-full rounded-full bg-rose-600 py-3 text-sm font-bold text-white disabled:opacity-50"
                    >
                      Move to Ready to Assign
                    </button>
                  </form>
                )}
              </div>
            ) : rta > 0n ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 rounded-full border border-slate-200 bg-white p-1 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setQuickAssignTab("auto")}
                    className={`rounded-full py-2 ${
                      quickAssignTab === "auto"
                        ? "bg-teal-600 text-white"
                        : "text-slate-600"
                    }`}
                  >
                    Auto-Assign
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickAssignTab("manual")}
                    className={`rounded-full py-2 ${
                      quickAssignTab === "manual"
                        ? "bg-teal-600 text-white"
                        : "text-slate-600"
                    }`}
                  >
                    Assign Manually
                  </button>
                </div>

                {quickAssignTab === "auto" ? (
                  <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                    {autoAssignHeaderPreviews.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={async () => {
                          setMobileRtaSheetOpen(false);
                          await handleRunAutoAssign(p.id);
                        }}
                        className="flex w-full items-center justify-between px-4 py-3.5 text-left transition active:bg-slate-50"
                      >
                        <span className="text-sm font-semibold text-slate-900">
                          {p.label}
                        </span>
                        <span
                          data-money="true"
                          className={`text-sm font-bold tabular-nums ${
                            p.isReclaim && p.amount > 0n
                              ? "text-emerald-700"
                              : "text-teal-700"
                          }`}
                        >
                          {p.isReclaim && p.amount > 0n ? "+" : ""}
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
                      setMobileRtaSheetOpen(false);
                    }}
                    className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4"
                  >
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-600">
                        Amount
                      </label>
                      <MoneyInput
                        valueMilliunits={manualAmount}
                        formatSettings={plan}
                        onCommit={setManualAmount}
                        onLiveChange={setManualAmount}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-base font-bold"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-600">
                        To Category
                      </label>
                      <CategoryCombobox
                        plan={plan}
                        categories={budgetComboboxCategories}
                        value={manualTargetCat}
                        onChange={setManualTargetCat}
                        allowClear={false}
                        includeCreditCardPayments={true}
                        placeholder="Search categories..."
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={manualAmount <= 0n || !manualTargetCat}
                      className="w-full rounded-full bg-teal-600 py-3 text-sm font-bold text-white disabled:opacity-50"
                    >
                      Assign Money
                    </button>
                  </form>
                )}
              </div>
            ) : null}

            {/* RTA Breakdown Card */}
            <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-4">
              <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Ready to Assign Breakdown
              </div>
              <dl className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <dt className="text-slate-600">Left Over from Last Month</dt>
                  <dd data-money="true" className="font-semibold tabular-nums">
                    {formatMoney(
                      BigInt(budget.rtaBreakdown.leftOverFromPreviousMonth),
                      plan,
                    )}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-600">Inflows This Month</dt>
                  <dd
                    data-money="true"
                    className="font-semibold tabular-nums text-emerald-700"
                  >
                    {formatMoney(
                      BigInt(budget.rtaBreakdown.inflowsInCurrentMonth),
                      plan,
                    )}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-600">Assigned This Month</dt>
                  <dd data-money="true" className="font-semibold tabular-nums">
                    {formatMoney(
                      -BigInt(budget.rtaBreakdown.assignedInCurrentMonth),
                      plan,
                    )}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-600">Assigned in Future</dt>
                  <dd data-money="true" className="font-semibold tabular-nums">
                    {formatMoney(
                      -BigInt(budget.rtaBreakdown.assignedInFuture),
                      plan,
                    )}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      {(deletingCategory || deletingGroup) && (
        <DeleteCategoryModal
          open={true}
          onOpenChange={(open) => {
            if (!open) {
              setDeletingCategory(null);
              setDeletingGroup(null);
            }
          }}
          plan={plan}
          category={deletingCategory}
          group={deletingGroup}
          groups={budget.groups}
          onConfirm={handleConfirmReassignDelete}
        />
      )}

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
          uncategorized={activityTarget.uncategorized}
        />
      )}

      {recentMovesOpen && (
        <RecentMovesModal
          open={recentMovesOpen}
          onOpenChange={setRecentMovesOpen}
          plan={plan}
        />
      )}

      {viewsModalOpen && (
        <FocusedViewsModal
          open={viewsModalOpen}
          onOpenChange={setViewsModalOpen}
          plan={plan}
          groups={budget.groups}
          views={budget.focusedViews}
          onSaved={reloadBudget}
        />
      )}
    </div>
    </PerfProfiler>
  );
}
