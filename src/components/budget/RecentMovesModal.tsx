"use client";

import React, { useEffect, useMemo, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ChevronDown, ChevronRight, History, X } from "lucide-react";
import type { MoneyMoveLogDTO, PlanDTO } from "@/lib/types";
import { formatDate, formatMoney, formatMonthShort } from "@/domain/formatting";
import { apiFetch } from "@/lib/client-api";

const STRATEGY_LABELS: Record<string, string> = {
  underfunded: "Auto-Assign: Underfunded",
  assigned_last_month: "Auto-Assign: Assigned Last Month",
  spent_last_month: "Auto-Assign: Spent Last Month",
  average_assigned: "Auto-Assign: Average Assigned",
  average_spent: "Auto-Assign: Average Spent",
  paid_last_month: "Auto-Assign: Paid Last Month",
  average_paid: "Auto-Assign: Average Paid",
  reduce_overfunding: "Auto-Assign: Reduce Overfunding",
  reset_available: "Auto-Assign: Reset Available Amounts",
  reset_assigned: "Auto-Assign: Reset Assigned Amounts",
};

interface GroupedMoveItem {
  key: string;
  timestamp: string;
  dateStr: string;
  monthKey: string;
  isBatch: boolean;
  moveType: MoneyMoveLogDTO["moveType"];
  method: string | null;
  totalAmount: bigint;
  entries: MoneyMoveLogDTO[];
}

export function RecentMovesModal({
  open,
  onOpenChange,
  plan,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: PlanDTO;
}) {
  const [moves, setMoves] = useState<MoneyMoveLogDTO[]>([]);
  const [tab, setTab] = useState<"all" | "moved" | "assigned">("all");
  const [expandedBatches, setExpandedBatches] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    apiFetch<{ moves: MoneyMoveLogDTO[] }>(`/api/plans/${plan.id}/recent-moves`)
      .then((res) => setMoves(res.moves))
      .finally(() => setLoading(false));
  }, [open, plan.id]);

  const groupedByDate = useMemo(() => {
    const filtered = moves.filter((m) => {
      if (tab === "moved") return m.moveType === "moved";
      if (tab === "assigned")
        return (
          m.moveType === "assigned" ||
          m.moveType === "removed" ||
          m.moveType === "auto_assigned"
        );
      return true;
    });

    const items: GroupedMoveItem[] = [];
    const batchMap = new Map<string, GroupedMoveItem>();

    for (const m of filtered) {
      const dateStr = m.timestamp.slice(0, 10);
      if (m.batchId) {
        let existing = batchMap.get(m.batchId);
        if (!existing) {
          existing = {
            key: `batch:${m.batchId}`,
            timestamp: m.timestamp,
            dateStr,
            monthKey: m.monthKey,
            isBatch: true,
            moveType: m.moveType,
            method: m.method,
            totalAmount: 0n,
            entries: [],
          };
          batchMap.set(m.batchId, existing);
          items.push(existing);
        }
        existing.entries.push(m);
        existing.totalAmount += BigInt(m.amountMilliunits);
      } else {
        items.push({
          key: m.id,
          timestamp: m.timestamp,
          dateStr,
          monthKey: m.monthKey,
          isBatch: false,
          moveType: m.moveType,
          method: m.method,
          totalAmount: BigInt(m.amountMilliunits),
          entries: [m],
        });
      }
    }

    const byDate = new Map<string, GroupedMoveItem[]>();
    for (const item of items) {
      const arr = byDate.get(item.dateStr) ?? [];
      arr.push(item);
      byDate.set(item.dateStr, arr);
    }
    return Array.from(byDate.entries());
  }, [moves, tab]);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex h-[80vh] w-full max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
            <div>
              <Dialog.Title className="flex items-center gap-2 text-lg font-semibold text-slate-900">
                <History className="h-5 w-5 text-teal-600" />
                Recent Moves
              </Dialog.Title>
              <p className="text-xs text-slate-500">
                Previous 34 days of assigning and moving money
              </p>
            </div>
            <Dialog.Close className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
              <X className="h-5 w-5" />
            </Dialog.Close>
          </div>

          <div className="flex gap-2 border-b border-slate-200 px-6 py-2.5 text-xs">
            {(
              [
                ["all", "All"],
                ["moved", "Moved"],
                ["assigned", "Assigned"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`rounded-full px-3 py-1 font-semibold transition ${
                  tab === id
                    ? "bg-teal-600 text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto px-6 py-4">
            {loading ? (
              <div className="py-12 text-center text-sm text-slate-400">
                Loading recent moves...
              </div>
            ) : groupedByDate.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-400">
                No money moves recorded in the last 34 days.
              </div>
            ) : (
              <div className="space-y-5">
                {groupedByDate.map(([dateStr, items]) => (
                  <div key={dateStr}>
                    <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      {formatDate(dateStr, plan.dateFormat)}
                    </div>
                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                      {items.map((item) => {
                        const expanded = expandedBatches[item.key] ?? false;
                        if (item.isBatch) {
                          return (
                            <div key={item.key} className="p-3 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedBatches((prev) => ({
                                      ...prev,
                                      [item.key]: !expanded,
                                    }))
                                  }
                                  className="flex items-center gap-1.5 font-semibold text-slate-900"
                                >
                                  {expanded ? (
                                    <ChevronDown className="h-3.5 w-3.5" />
                                  ) : (
                                    <ChevronRight className="h-3.5 w-3.5" />
                                  )}
                                  {STRATEGY_LABELS[item.method ?? ""] ??
                                    "Auto-Assign Batch"}
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                                    {item.entries.length} categories
                                  </span>
                                </button>
                                <span
                                  data-money="true"
                                  className="font-bold tabular-nums text-teal-700"
                                >
                                  {formatMoney(item.totalAmount, plan)}
                                </span>
                              </div>
                              <div className="mt-0.5 pl-5 text-[11px] text-slate-500">
                                {formatMonthShort(item.monthKey)}
                              </div>

                              {expanded && (
                                <div className="mt-2 space-y-1 border-t border-slate-100 pt-2 pl-5">
                                  {item.entries.map((e) => (
                                    <div
                                      key={e.id}
                                      className="flex justify-between text-[11px] text-slate-600"
                                    >
                                      <span>
                                        {e.sourceCategoryName} →{" "}
                                        {e.targetCategoryName}
                                      </span>
                                      <span
                                        data-money="true"
                                        className="font-medium tabular-nums text-slate-800"
                                      >
                                        {formatMoney(
                                          BigInt(e.amountMilliunits),
                                          plan,
                                        )}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        }

                        const entry = item.entries[0]!;
                        return (
                          <div
                            key={item.key}
                            className="flex items-center justify-between gap-2 p-3 text-xs"
                          >
                            <div>
                              <div className="font-medium text-slate-900">
                                {entry.sourceCategoryName} →{" "}
                                <span className="font-semibold">
                                  {entry.targetCategoryName}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {formatMonthShort(entry.monthKey)} •{" "}
                                {entry.moveType}
                              </div>
                            </div>
                            <span
                              data-money="true"
                              className="font-bold tabular-nums text-slate-900"
                            >
                              {formatMoney(BigInt(entry.amountMilliunits), plan)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
