"use client";

import React, { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CloudOff,
  LogIn,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/client-api";
import { formatCategoryLabel, formatMoney } from "@/domain/formatting";
import type {
  CategoryOptionDTO,
  PayeeOptionDTO,
  PlanDTO,
  SidebarAccountDTO,
} from "@/lib/types";
import {
  formatRelativeCacheAge,
  type OfflineOutboxItem,
} from "@/lib/offline/types";
import { useOfflineSync } from "./OfflineSyncProvider";

function ConflictResolutionRow({
  item,
  openAccounts,
  categories,
  payees,
  onResolve,
  onDiscard,
  disabled,
}: {
  item: OfflineOutboxItem;
  openAccounts: SidebarAccountDTO[];
  categories: CategoryOptionDTO[];
  payees: PayeeOptionDTO[];
  onResolve: (
    nextPayload: OfflineOutboxItem["payload"],
    nextDisplay: OfflineOutboxItem["display"],
  ) => Promise<void>;
  onDiscard: () => Promise<void>;
  disabled: boolean;
}) {
  const code = item.conflictCode;
  const needsAccountFix =
    code === "ACCOUNT_NOT_FOUND" || code === "ACCOUNT_CLOSED";
  const needsCategoryFix = code === "CATEGORY_NOT_FOUND";
  const needsTransferFix =
    code === "DESTINATION_ACCOUNT_NOT_FOUND" ||
    code === "DESTINATION_ACCOUNT_CLOSED";

  const [selectedAccountId, setSelectedAccountId] = useState(
    openAccounts[0]?.id ?? "",
  );
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>("");
  const [selectedTransferAccountId, setSelectedTransferAccountId] =
    useState<string>(() => {
      const candidate = openAccounts.find(
        (a) => a.id !== item.payload.accountId,
      );
      return candidate?.id ?? "__convert_regular__";
    });
  const [busy, setBusy] = useState(false);

  const nonSystemCategories = categories.filter(
    (c) => !c.isCreditCardPayment && !c.hidden,
  );

  const handleApplyFix = async () => {
    setBusy(true);
    try {
      if (needsAccountFix) {
        const nextAcc = openAccounts.find((a) => a.id === selectedAccountId);
        if (!nextAcc) return;
        await onResolve(
          {
            ...item.payload,
            accountId: nextAcc.id,
            categoryId: nextAcc.onBudget ? item.payload.categoryId : null,
          },
          {
            ...item.display,
            accountName: nextAcc.name,
            categoryLabel: nextAcc.onBudget ? item.display.categoryLabel : null,
          },
        );
        return;
      }

      if (needsCategoryFix) {
        const nextCat = categories.find((c) => c.id === selectedCategoryId);
        await onResolve(
          {
            ...item.payload,
            categoryId: nextCat ? nextCat.id : null,
          },
          {
            ...item.display,
            categoryLabel: nextCat
              ? formatCategoryLabel(nextCat.groupName, nextCat.name, nextCat.isRta)
              : null,
          },
        );
        return;
      }

      if (needsTransferFix) {
        if (selectedTransferAccountId === "__convert_regular__") {
          await onResolve(
            {
              ...item.payload,
              payeeId: null,
              payeeName: item.display.payeeLabel || "Transfer",
              expectedTransferAccountId: null,
            },
            item.display,
          );
          return;
        }
        const nextDst = openAccounts.find(
          (a) => a.id === selectedTransferAccountId,
        );
        if (!nextDst) return;
        const transferPayee = payees.find(
          (p) => p.isTransferPayee && p.transferAccountId === nextDst.id,
        );
        await onResolve(
          {
            ...item.payload,
            payeeId: transferPayee?.id ?? null,
            payeeName: null,
            expectedTransferAccountId: nextDst.id,
          },
          {
            ...item.display,
            payeeLabel: transferPayee?.name ?? `Transfer : ${nextDst.name}`,
          },
        );
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 space-y-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 dark:border-amber-800/60 dark:bg-amber-950/30">
      <div className="flex items-start gap-2 text-xs font-medium text-amber-900 dark:text-amber-200">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
        <span>{item.errorMessage || "This transaction needs review before syncing."}</span>
      </div>

      {needsAccountFix && openAccounts.length > 0 && (
        <div className="space-y-1.5">
          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            Reassign to an open account
          </label>
          <select
            value={selectedAccountId}
            onChange={(e) => setSelectedAccountId(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            {openAccounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {needsCategoryFix && (
        <div className="space-y-1.5">
          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            Choose a replacement category (or leave uncategorized)
          </label>
          <select
            value={selectedCategoryId}
            onChange={(e) => setSelectedCategoryId(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <option value="">Leave Uncategorized (Triage later)</option>
            {nonSystemCategories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {formatCategoryLabel(cat.groupName, cat.name, cat.isRta)}
              </option>
            ))}
          </select>
        </div>
      )}

      {needsTransferFix && (
        <div className="space-y-1.5">
          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            Pick a destination account or convert to regular transaction
          </label>
          <select
            value={selectedTransferAccountId}
            onChange={(e) => setSelectedTransferAccountId(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            {openAccounts
              .filter((a) => a.id !== item.payload.accountId)
              .map((acc) => (
                <option key={acc.id} value={acc.id}>
                  Transfer to {acc.name}
                </option>
              ))}
            <option value="__convert_regular__">
              Convert to regular (non-transfer) transaction
            </option>
          </select>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        <button
          type="button"
          disabled={busy || disabled}
          onClick={() => void onDiscard()}
          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-50 disabled:opacity-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Discard
        </button>

        {(needsAccountFix || needsCategoryFix || needsTransferFix) && (
          <button
            type="button"
            disabled={
              busy ||
              disabled ||
              (needsAccountFix && openAccounts.length === 0)
            }
            onClick={() => void handleApplyFix()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-teal-700 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
            Update &amp; Retry
          </button>
        )}
      </div>
    </div>
  );
}

export function OfflineOutboxModal({
  open,
  onOpenChange,
  plan,
  accounts,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: PlanDTO;
  accounts: SidebarAccountDTO[];
}) {
  const {
    isOnline,
    isSyncing,
    outboxItems,
    pendingCount,
    conflictCount,
    authRequiredCount,
    lastCachedAt,
    syncNow,
    resolveAndRetryOutboxItem,
    discardOutboxItem,
    getCachedPlanData,
  } = useOfflineSync();

  const [categories, setCategories] = useState<CategoryOptionDTO[]>([]);
  const [payees, setPayees] = useState<PayeeOptionDTO[]>([]);
  const openAccounts = accounts.filter((a) => !a.closed);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const loadRefs = async () => {
      const cached = await getCachedPlanData();
      if (!cancelled && cached) {
        setCategories(cached.categories);
        setPayees(cached.payees);
      }
      if (isOnline) {
        try {
          const [cRes, pRes] = await Promise.all([
            apiFetch<{ categories: CategoryOptionDTO[] }>(
              `/api/plans/${plan.id}/categories?includeBalances=true`,
            ),
            apiFetch<{ payees: PayeeOptionDTO[] }>(
              `/api/plans/${plan.id}/payees`,
            ),
          ]);
          if (!cancelled) {
            setCategories(cRes.categories);
            setPayees(pRes.payees);
          }
        } catch {
          // Keep cached lists if network fails
        }
      }
    };
    void loadRefs();
    return () => {
      cancelled = true;
    };
  }, [open, isOnline, plan.id, getCachedPlanData]);

  const sortedItems = [...outboxItems].sort((a, b) => {
    const rank = (s: OfflineOutboxItem["status"]) =>
      s === "conflict" ? 0 : s === "auth_required" ? 1 : 2;
    const diff = rank(a.status) - rank(b.status);
    return diff !== 0 ? diff : a.createdAt.localeCompare(b.createdAt);
  });

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px]" />
        <Dialog.Content className="fixed right-0 bottom-0 left-0 z-50 mx-auto flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border-t border-slate-200 bg-slate-50 shadow-2xl md:top-1/2 md:bottom-auto md:-translate-y-1/2 md:rounded-3xl md:border dark:border-slate-800 dark:bg-slate-950">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-slate-200 bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900">
            <div>
              <Dialog.Title className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
                {!isOnline ? (
                  <CloudOff className="h-4 w-4 text-amber-600" />
                ) : (
                  <RefreshCw
                    className={`h-4 w-4 text-teal-600 ${isSyncing ? "animate-spin" : ""}`}
                  />
                )}
                Offline Outbox
              </Dialog.Title>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {!isOnline
                  ? `Offline · Cached ${formatRelativeCacheAge(lastCachedAt)}`
                  : outboxItems.length === 0
                    ? "All transactions synced"
                    : `${pendingCount} pending · ${conflictCount} need attention`}
              </p>
            </div>
            <Dialog.Close className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>

          {/* Body */}
          <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
            {authRequiredCount > 0 && (
              <div className="flex items-start justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                <div className="space-y-0.5">
                  <div className="font-semibold">Session expired</div>
                  <p>
                    Sign in again to sync {authRequiredCount} queued transaction
                    {authRequiredCount === 1 ? "" : "s"}. Your offline entries
                    are preserved safely on this device.
                  </p>
                </div>
                <Link
                  href="/login"
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-700"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Sign In
                </Link>
              </div>
            )}

            {sortedItems.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-10 text-center dark:border-slate-800 dark:bg-slate-900">
                <CheckCircle2 className="mb-2.5 h-8 w-8 text-emerald-500" />
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  {isOnline ? "Everything is synced" : "No queued transactions yet"}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {isOnline
                    ? "Expenses logged while offline will appear here until synced."
                    : "Use + Transaction to log spending offline—it will sync automatically once you reconnect."}
                </p>
              </div>
            ) : (
              sortedItems.map((item) => {
                const amount = BigInt(item.payload.amountMilliunits);
                const formattedAmount = formatMoney(amount, plan);
                const isInflow = amount > 0n;
                return (
                  <div
                    key={item.clientMutationId}
                    className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                            {item.display.payeeLabel || "No Payee"}
                          </span>
                          {item.status === "conflict" && (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
                              Needs Attention
                            </span>
                          )}
                          {item.status === "auth_required" && (
                            <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800 dark:bg-rose-900/50 dark:text-rose-200">
                              Sign In
                            </span>
                          )}
                          {(item.status === "pending" ||
                            item.status === "syncing") && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              <Clock className="h-2.5 w-2.5" />
                              {item.status === "syncing"
                                ? "Syncing..."
                                : "Pending"}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {item.display.accountName}
                          {item.display.categoryLabel
                            ? ` · ${item.display.categoryLabel}`
                            : ""}
                          {` · ${item.payload.date}`}
                        </div>
                        {item.payload.memo && (
                          <div className="mt-1 truncate text-xs text-slate-500 italic dark:text-slate-400">
                            &ldquo;{item.payload.memo}&rdquo;
                          </div>
                        )}
                      </div>

                      <div className="text-right">
                        <div
                          className={`text-sm font-extrabold tabular-nums ${
                            isInflow
                              ? "text-emerald-700 dark:text-emerald-400"
                              : "text-slate-900 dark:text-slate-100"
                          }`}
                        >
                          {formattedAmount}
                        </div>
                        {item.status !== "conflict" && (
                          <button
                            type="button"
                            disabled={isSyncing}
                            onClick={() =>
                              void discardOutboxItem(item.clientMutationId)
                            }
                            aria-label="Remove queued transaction"
                            className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-rose-600 disabled:opacity-40"
                          >
                            <Trash2 className="h-3 w-3" />
                            Remove
                          </button>
                        )}
                      </div>
                    </div>

                    {item.status === "conflict" &&
                      item.planId === plan.id && (
                        <ConflictResolutionRow
                          item={item}
                          openAccounts={openAccounts}
                          categories={categories}
                          payees={payees}
                          disabled={isSyncing}
                          onResolve={(nextPayload, nextDisplay) =>
                            resolveAndRetryOutboxItem(
                              item.clientMutationId,
                              nextPayload,
                              nextDisplay,
                            )
                          }
                          onDiscard={() =>
                            discardOutboxItem(item.clientMutationId)
                          }
                        />
                      )}

                    {item.status === "conflict" &&
                      item.planId !== plan.id && (
                        <div className="mt-2.5 flex items-center justify-between rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                          <span>
                            Switch to <strong>{item.planName}</strong> to
                            resolve this conflict.
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              void discardOutboxItem(item.clientMutationId)
                            }
                            className="font-semibold text-rose-700 hover:underline"
                          >
                            Discard
                          </button>
                        </div>
                      )}
                  </div>
                );
              })
            )}
          </div>

          {/* Footer */}
          <div
            className="flex items-center justify-between gap-3 border-t border-slate-200 bg-white px-4 pt-3 dark:border-slate-800 dark:bg-slate-900"
            style={{
              paddingBottom: "max(0.875rem, env(safe-area-inset-bottom))",
            }}
          >
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {isOnline ? "Connected" : "Waiting for signal..."}
            </span>
            <button
              type="button"
              disabled={!isOnline || isSyncing || (pendingCount === 0 && authRequiredCount === 0)}
              onClick={() => void syncNow({ includeAuthRequired: true })}
              className="inline-flex items-center gap-1.5 rounded-full bg-teal-600 px-5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-teal-700 disabled:opacity-45"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin" : ""}`}
              />
              {isSyncing ? "Syncing..." : "Sync Now"}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
