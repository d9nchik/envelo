"use client";

import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  AlertCircle,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Flag,
  Lock,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Play,
  SkipForward,
  Split,
  Trash2,
} from "lucide-react";
import {
  FLAG_COLORS,
  type FlagColor,
  type PlanDTO,
  type ScheduledTransactionDTO,
  type TransactionRowDTO,
} from "@/lib/types";
import { formatMoney } from "@/domain/formatting";
import { SCHEDULED_FREQUENCY_LABELS } from "@/domain/scheduled-dates";
import { isSystemCreditBalanceRow } from "@/domain/register-search";
import { FLAG_COLOR_STYLES } from "@/components/shell/EditFlagsModal";
import { PerfProfiler } from "@/lib/perf/PerfProfiler";

const LONG_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "long",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
const longDateCache = new Map<string, string>();

function formatLongGroupDate(isoDate: string): string {
  const cached = longDateCache.get(isoDate);
  if (cached !== undefined) return cached;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return isoDate;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const formatted = LONG_DATE_FORMATTER.format(d);
  if (longDateCache.size > 1500) longDateCache.clear();
  longDateCache.set(isoDate, formatted);
  return formatted;
}

type MobileVirtualItem =
  | { kind: "header"; key: string; label: string }
  | { kind: "tx"; key: string; tx: TransactionRowDTO; showBorderBottom: boolean };

const MobileTransactionCard = React.memo(function MobileTransactionCard({
  tx,
  plan,
  isAllAccounts,
  accountOnBudgetById,
  selectMode,
  isSelected,
  showBorderBottom,
  onToggleSelect,
  onTapTransaction,
  onToggleCleared,
  onOpenAttachments,
}: {
  tx: TransactionRowDTO;
  plan: PlanDTO;
  isAllAccounts: boolean;
  accountOnBudgetById: Map<string, boolean>;
  selectMode: boolean;
  isSelected: boolean;
  showBorderBottom: boolean;
  onToggleSelect: (id: string) => void;
  onTapTransaction: (tx: TransactionRowDTO) => void;
  onToggleCleared: (tx: TransactionRowDTO) => void;
  onOpenAttachments: (txId: string) => void;
}) {
  const amt = BigInt(tx.amountMilliunits);
  const isTransfer = Boolean(tx.isTransfer);
  const isOnBudget =
    accountOnBudgetById.get(tx.accountId) ?? tx.accountOnBudget;
  const isBothOnBudgetTransfer = Boolean(
    isTransfer &&
      isOnBudget &&
      tx.transferAccountId &&
      accountOnBudgetById.get(tx.transferAccountId),
  );
  const isSystemRow = isSystemCreditBalanceRow(tx.accountGroup, tx.payeeName);
  const needsCategory =
    isOnBudget &&
    !isBothOnBudgetTransfer &&
    !tx.isSplit &&
    !tx.categoryId &&
    !isSystemRow;

  return (
    <div
      onClick={() => {
        if (selectMode) {
          onToggleSelect(tx.id);
        } else {
          onTapTransaction(tx);
        }
      }}
      className={`relative flex cursor-pointer items-center gap-3 bg-white px-4 py-3 transition active:bg-slate-50 ${
        showBorderBottom ? "border-b border-slate-100" : ""
      } ${
        isSelected
          ? "bg-teal-50/70 dark:bg-teal-950/30"
          : !tx.approved
            ? "bg-blue-50/40 dark:bg-blue-950/20"
            : ""
      }`}
    >
      {tx.flagColor ? (
        <span
          className={`absolute top-0 bottom-0 left-0 w-1 ${FLAG_COLOR_STYLES[tx.flagColor].dot}`}
        />
      ) : needsCategory ? (
        <span className="absolute top-0 bottom-0 left-0 w-1 bg-amber-400" />
      ) : null}

      {selectMode && (
        <span
          aria-checked={isSelected}
          role="checkbox"
          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition ${
            isSelected
              ? "border-teal-600 bg-teal-600 text-white"
              : "border-slate-300 bg-white"
          }`}
        >
          {isSelected && <Check className="h-3.5 w-3.5 stroke-[3]" />}
        </span>
      )}

      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center gap-1.5">
          <span
            className={`truncate text-[15px] font-bold ${
              tx.payeeName ? "text-slate-900" : "text-slate-600"
            }`}
          >
            {tx.payeeName || "No Payee Set"}
          </span>
          {!tx.approved && (
            <span className="shrink-0 rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">
              New
            </span>
          )}
          {tx.attachments.length > 0 && (
            <button
              type="button"
              aria-label="View attachments"
              onClick={(e) => {
                e.stopPropagation();
                onOpenAttachments(tx.id);
              }}
              className="shrink-0 text-slate-400 hover:text-teal-600"
            >
              <Paperclip className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {needsCategory ? (
            <span className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-950/70 dark:text-amber-200">
              <AlertCircle className="h-3 w-3 text-amber-600" />
              Category Needed
            </span>
          ) : tx.isSplit ? (
            <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
              <Split className="h-3 w-3 text-teal-600" />
              Split ({tx.subTransactions.length})
            </span>
          ) : tx.categoryName ? (
            <span className="inline-flex max-w-full items-center truncate rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
              {tx.categoryName}
            </span>
          ) : isTransfer ? (
            <span className="inline-flex items-center rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
              Transfer
            </span>
          ) : !isOnBudget ? (
            <span className="text-xs text-slate-400">Tracking</span>
          ) : null}
        </div>

        {tx.memo && (
          <div className="truncate text-xs text-slate-500">{tx.memo}</div>
        )}
      </div>

      <div className="flex shrink-0 flex-col items-end gap-1 text-right">
        <div className="flex items-center gap-1.5">
          <span
            data-money="true"
            className={`text-[15px] font-bold tabular-nums ${
              amt > 0n ? "text-emerald-700 dark:text-emerald-400" : "text-slate-900"
            }`}
          >
            {formatMoney(amt, plan)}
          </span>

          <button
            type="button"
            aria-label={
              tx.cleared === "reconciled"
                ? "Reconciled"
                : tx.cleared === "cleared"
                  ? "Mark uncleared"
                  : "Mark cleared"
            }
            onClick={(e) => {
              e.stopPropagation();
              onToggleCleared(tx);
            }}
            className="flex h-6 w-6 items-center justify-center rounded-full"
          >
            {tx.cleared === "reconciled" ? (
              <Lock className="h-3.5 w-3.5 text-slate-400" />
            ) : tx.cleared === "cleared" ? (
              <span className="flex h-4.5 w-4.5 items-center justify-center rounded-full bg-emerald-600 text-[10px] font-extrabold text-white">
                C
              </span>
            ) : (
              <span className="flex h-4.5 w-4.5 items-center justify-center rounded-full border border-slate-400 text-[10px] font-bold text-slate-400">
                C
              </span>
            )}
          </button>
        </div>

        {isAllAccounts && (
          <span className="max-w-[125px] truncate text-xs text-slate-500">
            {tx.accountName}
          </span>
        )}
      </div>
    </div>
  );
});

export const MobileTransactionList = React.memo(function MobileTransactionList({
  plan,
  transactions,
  scheduled,
  scheduledOpen,
  isAllAccounts,
  accountOnBudgetById,
  flagLabels,
  loading,
  totalCount,
  hasActiveFilters,
  selectMode,
  selectedIds,
  selectedTotalMilli,
  onToggleScheduledOpen,
  onEnterScheduledNow,
  onSkipScheduled,
  onEditScheduled,
  onDeleteScheduled,
  onToggleSelect,
  onTapTransaction,
  onToggleCleared,
  onOpenAttachments,
  onViewAllFilters,
  onBulkCategorize,
  onBulkClear,
  onBulkUnclear,
  onBulkApprove,
  onBulkDuplicate,
  onBulkDelete,
  onBulkFlag,
}: {
  plan: PlanDTO;
  transactions: TransactionRowDTO[];
  scheduled: ScheduledTransactionDTO[];
  scheduledOpen: boolean;
  isAllAccounts: boolean;
  accountOnBudgetById: Map<string, boolean>;
  flagLabels: Record<FlagColor, string>;
  loading: boolean;
  totalCount: number;
  hasActiveFilters: boolean;
  selectMode: boolean;
  selectedIds: string[];
  selectedTotalMilli: bigint;
  onToggleScheduledOpen: () => void;
  onEnterScheduledNow: (id: string) => void;
  onSkipScheduled: (id: string) => void;
  onEditScheduled: (s: ScheduledTransactionDTO) => void;
  onDeleteScheduled: (id: string) => void;
  onToggleSelect: (id: string) => void;
  onTapTransaction: (tx: TransactionRowDTO) => void;
  onToggleCleared: (tx: TransactionRowDTO) => void;
  onOpenAttachments: (txId: string) => void;
  onViewAllFilters: () => void;
  onBulkCategorize: () => void;
  onBulkClear: () => void;
  onBulkUnclear: () => void;
  onBulkApprove: () => void;
  onBulkDuplicate: () => void;
  onBulkDelete: () => void;
  onBulkFlag: (color: FlagColor | null) => void;
}) {
  const [expandedSchedActionId, setExpandedSchedActionId] = useState<
    string | null
  >(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const listContainerRef = useRef<HTMLDivElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const virtualItems = useMemo<MobileVirtualItem[]>(() => {
    const out: MobileVirtualItem[] = [];
    for (let i = 0; i < transactions.length; i++) {
      const tx = transactions[i]!;
      const prev = i > 0 ? transactions[i - 1] : null;
      const next = i + 1 < transactions.length ? transactions[i + 1] : null;
      if (!prev || prev.date !== tx.date) {
        out.push({
          kind: "header",
          key: `hdr:${tx.date}:${i}`,
          label: formatLongGroupDate(tx.date),
        });
      }
      out.push({
        kind: "tx",
        key: tx.id,
        tx,
        showBorderBottom: Boolean(next && next.date === tx.date),
      });
    }
    return out;
  }, [transactions]);

  useLayoutEffect(() => {
    setScrollMargin(listContainerRef.current?.offsetTop ?? 0);
  }, [scheduled.length, scheduledOpen, expandedSchedActionId]);

  const rowVirtualizer = useVirtualizer({
    count: virtualItems.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: (index) => {
      const item = virtualItems[index];
      if (!item) return 72;
      if (item.kind === "header") return 30;
      return item.tx.memo ? 84 : 68;
    },
    scrollMargin,
    overscan: 8,
  });

  const groupedScheduled = useMemo(() => {
    const groups: Array<{ date: string; items: ScheduledTransactionDTO[] }> = [];
    for (const s of scheduled) {
      const last = groups[groups.length - 1];
      if (last && last.date === s.nextOccurrenceDate) {
        last.items.push(s);
      } else {
        groups.push({ date: s.nextOccurrenceDate, items: [s] });
      }
    }
    return groups;
  }, [scheduled]);

  const selectedHasUnapproved = useMemo(() => {
    if (selectedIdSet.size === 0) return false;
    return transactions.some((t) => selectedIdSet.has(t.id) && !t.approved);
  }, [selectedIdSet, transactions]);

  const selectedHasUncleared = useMemo(() => {
    if (selectedIdSet.size === 0) return false;
    return transactions.some(
      (t) => selectedIdSet.has(t.id) && t.cleared === "uncleared",
    );
  }, [selectedIdSet, transactions]);

  return (
    <PerfProfiler id="MobileTransactionList">
    <div
      ref={scrollContainerRef}
      className="safe-pb-nav relative flex-1 overflow-y-auto bg-slate-50 lg:hidden"
    >
      {/* Collapsible Scheduled Transactions Section (mirrors IMG_1364) */}
      {scheduled.length > 0 && (
        <div className="border-b border-slate-200/80 bg-slate-100/70">
          <button
            type="button"
            onClick={onToggleScheduledOpen}
            className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-bold text-slate-900"
          >
            <span className="flex items-center gap-2">
              {scheduledOpen ? (
                <ChevronDown className="h-4 w-4 text-slate-600" />
              ) : (
                <ChevronRight className="h-4 w-4 text-slate-600" />
              )}
              <span>Scheduled</span>
              <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                {scheduled.length}
              </span>
            </span>
          </button>

          {scheduledOpen && (
            <div className="pb-2">
              {groupedScheduled.map((grp) => (
                <div key={grp.date}>
                  <div className="bg-slate-200/60 px-4 py-1.5 text-xs font-bold text-slate-600">
                    {formatLongGroupDate(grp.date)}
                  </div>
                  <div className="divide-y divide-slate-200/70 bg-slate-50/90">
                    {grp.items.map((s) => {
                      const amt = BigInt(s.amountMilliunits);
                      const actionsOpen = expandedSchedActionId === s.id;
                      return (
                        <div key={s.id} className="relative">
                          {s.flagColor && (
                            <span
                              className={`absolute top-0 bottom-0 left-0 w-1 ${FLAG_COLOR_STYLES[s.flagColor].dot}`}
                            />
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedSchedActionId(actionsOpen ? null : s.id)
                            }
                            className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left transition active:bg-slate-100"
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="truncate text-[15px] font-bold text-slate-800">
                                {s.payeeName || "No Payee Set"}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex items-center gap-1 rounded-lg bg-slate-200/80 px-2 py-0.5 text-xs font-medium text-slate-700">
                                  {s.isSplit
                                    ? `Split (${s.subTransactions?.length ?? 0})`
                                    : s.categoryName || "Uncategorized"}
                                </span>
                                <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-semibold text-blue-800">
                                  {SCHEDULED_FREQUENCY_LABELS[s.frequency]}
                                </span>
                              </div>
                              {s.memo && (
                                <div className="truncate text-xs text-slate-500">
                                  {s.memo}
                                </div>
                              )}
                            </div>

                            <div className="flex shrink-0 flex-col items-end gap-1 text-right">
                              <div className="flex items-center gap-1.5">
                                <span
                                  data-money="true"
                                  className={`text-[15px] font-bold tabular-nums ${
                                    amt >= 0n
                                      ? "text-emerald-700"
                                      : "text-slate-700"
                                  }`}
                                >
                                  {formatMoney(amt, plan)}
                                </span>
                                <CalendarClock className="h-3.5 w-3.5 text-slate-400" />
                              </div>
                              {isAllAccounts && (
                                <span className="text-xs text-slate-500">
                                  {s.accountName}
                                </span>
                              )}
                            </div>
                          </button>

                          {actionsOpen && (
                            <div className="flex flex-wrap items-center gap-2 border-t border-slate-200/70 bg-white px-4 py-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setExpandedSchedActionId(null);
                                  onEnterScheduledNow(s.id);
                                }}
                                className="inline-flex items-center gap-1 rounded-full bg-teal-600 px-3 py-1 text-xs font-bold text-white"
                              >
                                <Play className="h-3 w-3" />
                                Enter Now
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setExpandedSchedActionId(null);
                                  onSkipScheduled(s.id);
                                }}
                                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700"
                              >
                                <SkipForward className="h-3 w-3" />
                                Skip
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setExpandedSchedActionId(null);
                                  onEditScheduled(s);
                                }}
                                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700"
                              >
                                <Pencil className="h-3 w-3" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setExpandedSchedActionId(null);
                                  onDeleteScheduled(s.id);
                                }}
                                className="ml-auto inline-flex items-center gap-1 rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-600"
                              >
                                <Trash2 className="h-3 w-3" />
                                Delete
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Main Date-Grouped Transactions List (mirrors IMG_1365 & IMG_1370) */}
      {loading && transactions.length === 0 ? (
        <div className="py-16 text-center text-sm text-slate-400">
          Loading transactions...
        </div>
      ) : transactions.length === 0 ? (
        <div className="px-6 py-16 text-center text-sm text-slate-500">
          {hasActiveFilters ? (
            <div className="flex flex-col items-center gap-3">
              <span>
                Some transactions are hidden by filters
                {totalCount > 0 ? ` (${totalCount} total)` : ""}.
              </span>
              <button
                type="button"
                onClick={onViewAllFilters}
                className="rounded-full bg-teal-600 px-4 py-2 text-xs font-bold text-white"
              >
                View All
              </button>
            </div>
          ) : (
            <span>No transactions yet. Tap + Transaction to add one.</span>
          )}
        </div>
      ) : (
        <div
          ref={listContainerRef}
          style={{
            height: `${rowVirtualizer.getTotalSize()}px`,
            position: "relative",
            width: "100%",
          }}
        >
          {rowVirtualizer.getVirtualItems().map((vRow) => {
            const item = virtualItems[vRow.index]!;
            return (
              <div
                key={item.key}
                data-index={vRow.index}
                ref={rowVirtualizer.measureElement}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  transform: `translateY(${vRow.start - rowVirtualizer.options.scrollMargin}px)`,
                }}
              >
                {item.kind === "header" ? (
                  <div className="border-y border-slate-200/70 bg-slate-100 px-4 py-1.5 text-xs font-bold text-slate-700">
                    {item.label}
                  </div>
                ) : (
                  <MobileTransactionCard
                    tx={item.tx}
                    plan={plan}
                    isAllAccounts={isAllAccounts}
                    accountOnBudgetById={accountOnBudgetById}
                    selectMode={selectMode}
                    isSelected={selectedIdSet.has(item.tx.id)}
                    showBorderBottom={item.showBorderBottom}
                    onToggleSelect={onToggleSelect}
                    onTapTransaction={onTapTransaction}
                    onToggleCleared={onToggleCleared}
                    onOpenAttachments={onOpenAttachments}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Floating Multi-Select Summary + Bulk Action Bar (mirrors IMG_1366 & IMG_1367) */}
      {selectMode && selectedIds.length > 0 && (
        <div
          className="pointer-events-none fixed right-0 bottom-0 left-0 z-50 flex flex-col items-center gap-2.5 px-4 lg:hidden"
          style={{
            paddingBottom: "max(0.875rem, env(safe-area-inset-bottom))",
          }}
        >
          {/* Floating Selected Total Capsule */}
          <div className="glass-pill pointer-events-auto rounded-full border border-slate-200/90 px-5 py-2 text-center shadow-lg">
            <div
              data-money="true"
              className="text-base font-extrabold tabular-nums text-slate-900"
            >
              {formatMoney(selectedTotalMilli, plan)}
            </div>
            <div className="text-[11px] font-medium text-slate-500">
              {selectedIds.length}{" "}
              {selectedIds.length === 1 ? "transaction" : "transactions"}{" "}
              selected
            </div>
          </div>

          {/* Floating Bulk Action Buttons */}
          <div className="pointer-events-auto flex w-full max-w-md items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onBulkCategorize}
                className="glass-pill rounded-full border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-900 shadow-lg active:scale-95"
              >
                Categorize
              </button>

              <button
                type="button"
                aria-label={
                  selectedHasUncleared ? "Mark cleared" : "Mark uncleared"
                }
                onClick={selectedHasUncleared ? onBulkClear : onBulkUnclear}
                className="glass-pill flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 shadow-lg active:scale-95"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-xs font-extrabold text-white dark:bg-teal-500">
                  C
                </span>
              </button>

              {selectedHasUnapproved && (
                <button
                  type="button"
                  onClick={onBulkApprove}
                  className="rounded-full bg-teal-600 px-3.5 py-2.5 text-xs font-bold text-white shadow-lg active:scale-95"
                >
                  Approve
                </button>
              )}
            </div>

            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  aria-label="More bulk actions"
                  className="glass-pill flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 text-slate-800 shadow-lg active:scale-95"
                >
                  <MoreHorizontal className="h-5 w-5" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  side="top"
                  sideOffset={10}
                  align="end"
                  className="z-50 w-52 rounded-2xl border border-slate-200 bg-white p-1.5 text-sm text-slate-900 shadow-2xl"
                >
                  <DropdownMenu.Item
                    onSelect={onBulkDelete}
                    className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 font-semibold text-rose-600 outline-none hover:bg-rose-50"
                  >
                    <Trash2 className="h-4 w-4" />
                    Delete
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    onSelect={onBulkDuplicate}
                    className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 font-medium outline-none hover:bg-slate-100"
                  >
                    <Copy className="h-4 w-4 text-slate-500" />
                    Duplicate
                  </DropdownMenu.Item>
                  <DropdownMenu.Separator className="my-1 h-px bg-slate-200" />
                  <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Set Flag
                  </div>
                  <div className="flex items-center justify-between px-2.5 py-1.5">
                    {FLAG_COLORS.map((fc) => (
                      <button
                        key={fc}
                        type="button"
                        title={flagLabels[fc] || fc}
                        onClick={() => onBulkFlag(fc)}
                        className="rounded-full p-1 hover:bg-slate-100"
                      >
                        <Flag
                          className={`h-4 w-4 fill-current ${FLAG_COLOR_STYLES[fc].text}`}
                        />
                      </button>
                    ))}
                    <button
                      type="button"
                      title="Clear Flag"
                      onClick={() => onBulkFlag(null)}
                      className="rounded px-1.5 py-0.5 text-[10px] font-bold text-slate-500 hover:bg-slate-100"
                    >
                      Off
                    </button>
                  </div>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>
        </div>
      )}
    </div>
    </PerfProfiler>
  );
});
