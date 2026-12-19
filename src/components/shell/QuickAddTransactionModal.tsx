"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ArrowLeftRight,
  Calendar,
  Check,
  CheckCircle2,
  CloudOff,
  Flag,
  Landmark,
  LayoutGrid,
  Minus,
  Plus,
  StickyNote,
  X,
} from "lucide-react";
import {
  FLAG_COLORS,
  type CategoryOptionDTO,
  type FlagColor,
  type PayeeOptionDTO,
  type PlanDTO,
  type SidebarAccountDTO,
} from "@/lib/types";
import { formatCategoryLabel, todayIsoDate } from "@/domain/formatting";
import { getCurrencyInfo } from "@/domain/currencies";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { CategoryCombobox } from "@/components/register/CategoryCombobox";
import { PayeeCombobox } from "@/components/register/PayeeCombobox";
import { apiFetch, ApiError } from "@/lib/client-api";
import { formatRelativeCacheAge } from "@/lib/offline/types";
import { isNetworkError } from "@/lib/offline/sync";
import { useToast } from "@/components/ui/UiFeedbackProvider";
import { FLAG_COLOR_STYLES } from "./EditFlagsModal";
import { usePlan } from "./PlanProvider";
import { useOfflineSync } from "./OfflineSyncProvider";

export interface QuickAddCreatedPayload {
  accountId: string;
  date: string;
  payeeId: string | null;
  payeeName: string | null;
  categoryId: string | null;
  memo: string;
  amountMilliunits: string;
  cleared: "uncleared" | "cleared";
  flagColor: FlagColor | null;
}

export function QuickAddTransactionModal({
  open,
  onOpenChange,
  plan,
  accounts,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: PlanDTO;
  accounts: SidebarAccountDTO[];
  onCreated: (
    createdTxId: string,
    payload: QuickAddCreatedPayload,
  ) => Promise<void>;
}) {
  const { flagLabels } = usePlan();
  const {
    isOnline,
    lastCachedAt,
    getCachedPlanData,
    saveFreshPlanCache,
    queueQuickAddTransaction,
    discardOutboxItem,
  } = useOfflineSync();
  const { toast } = useToast();
  const openAccounts = accounts.filter((a) => !a.closed);
  const closedAccountIds = useMemo(
    () => new Set(accounts.filter((a) => a.closed).map((a) => a.id)),
    [accounts],
  );
  const currency = getCurrencyInfo(plan.currencyCode);

  const [flow, setFlow] = useState<"outflow" | "inflow">("outflow");
  const [accountId, setAccountId] = useState(openAccounts[0]?.id ?? "");
  const [amountMilli, setAmountMilli] = useState<bigint>(0n);
  const [payeeId, setPayeeId] = useState<string | null>(null);
  const [payeeName, setPayeeName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [date, setDate] = useState(todayIsoDate());
  const [memo, setMemo] = useState("");
  const [cleared, setCleared] = useState<"uncleared" | "cleared">("cleared");
  const [flagColor, setFlagColor] = useState<FlagColor | null>(null);
  const [categories, setCategories] = useState<CategoryOptionDTO[]>([]);
  const [payees, setPayees] = useState<PayeeOptionDTO[]>([]);
  const [cachedAt, setCachedAt] = useState<string | null>(lastCachedAt);
  const [usingCachedData, setUsingCachedData] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isDismissing, setIsDismissing] = useState(false);

  const amountInputRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startTime: number;
    active: boolean;
  } | null>(null);
  const dismissTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (dismissTimerRef.current !== null) {
      window.clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
    dragRef.current = null;
    setDragY(0);
    setIsDragging(false);
    setIsDismissing(false);

    return () => {
      if (dismissTimerRef.current !== null) {
        window.clearTimeout(dismissTimerRef.current);
        dismissTimerRef.current = null;
      }
    };
  }, [open]);

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDismissing) return;
    if (typeof window !== "undefined" && window.innerWidth >= 768) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, input, select, textarea, a")) return;
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startTime: performance.now(),
      active: false,
    };
  };

  const handleHeaderPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.active) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      if (Math.abs(dx) > Math.abs(dy) || dy <= 0) {
        dragRef.current = null;
        return;
      }
      drag.active = true;
      setIsDragging(true);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable
      }
    }
    setDragY(Math.max(0, dy));
  };

  const handleHeaderPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setIsDragging(false);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
    if (!drag.active) return;
    if (e.type === "pointercancel") {
      setDragY(0);
      return;
    }
    const dy = Math.max(0, e.clientY - drag.startY);
    const dt = Math.max(1, performance.now() - drag.startTime);
    const velocity = dy / dt;
    if (dy >= 90 || (dy >= 35 && velocity >= 0.45)) {
      setIsDismissing(true);
      dismissTimerRef.current = window.setTimeout(() => {
        dismissTimerRef.current = null;
        onOpenChange(false);
      }, 180);
    } else {
      setDragY(0);
    }
  };

  // FR-140: Reset all form state on open (including flow, categoryId, cleared, payeeId)
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setError(null);
    setFlow("outflow");
    setAmountMilli(0n);
    setPayeeId(null);
    setPayeeName("");
    setCategoryId("");
    setMemo("");
    setDate(todayIsoDate());
    setCleared("cleared");
    setFlagColor(null);
    setUsingCachedData(!isOnline);
    const validAccount = openAccounts.some((a) => a.id === accountId);
    if ((!accountId || !validAccount) && openAccounts[0]) {
      setAccountId(openAccounts[0].id);
    }

    // 1. Immediately hydrate from IndexedDB cache so offline / flaky mobile opens instantaneously
    void getCachedPlanData().then((cached) => {
      if (cancelled || !cached) return;
      setCategories((prev) => (prev.length === 0 ? cached.categories : prev));
      setPayees((prev) => (prev.length === 0 ? cached.payees : prev));
      setCachedAt(cached.cachedAt);
    });

    // 2. Refresh from network when online and persist updated snapshot
    if (isOnline) {
      Promise.all([
        apiFetch<{ categories: CategoryOptionDTO[] }>(
          `/api/plans/${plan.id}/categories?includeBalances=true`,
        ),
        apiFetch<{ payees: PayeeOptionDTO[] }>(`/api/plans/${plan.id}/payees`),
      ])
        .then(([cRes, pRes]) => {
          if (cancelled) return;
          setCategories(cRes.categories);
          setPayees(pRes.payees);
          setUsingCachedData(false);
          setCachedAt(new Date().toISOString());
          void saveFreshPlanCache(cRes.categories, pRes.payees);
        })
        .catch(() => {
          if (!cancelled) {
            setUsingCachedData(true);
          }
        });
    }

    return () => {
      cancelled = true;
    };
  }, [open, plan.id, isOnline]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedAccount = openAccounts.find((a) => a.id === accountId);
  const isOnBudgetSource = selectedAccount?.onBudget ?? true;
  const matchedPayee = payees.find(
    (p) =>
      (payeeId
        ? p.id === payeeId
        : p.name.toLowerCase() === payeeName.trim().toLowerCase()) &&
      p.transferAccountId !== accountId &&
      (!p.isTransferPayee ||
        !p.transferAccountId ||
        !closedAccountIds.has(p.transferAccountId)),
  );
  const transferTarget =
    matchedPayee?.isTransferPayee && matchedPayee.transferAccountId
      ? accounts.find((a) => a.id === matchedPayee.transferAccountId)
      : undefined;
  const isBothOnBudgetTransfer = Boolean(
    matchedPayee?.isTransferPayee && isOnBudgetSource && transferTarget?.onBudget,
  );
  const hideCategory = !isOnBudgetSource || isBothOnBudgetTransfer;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accountId || amountMilli <= 0n) return;
    setSaving(true);
    setError(null);

    const signed = flow === "outflow" ? -amountMilli : amountMilli;
    const isTransfer = Boolean(
      matchedPayee?.isTransferPayee && matchedPayee.transferAccountId,
    );
    const clientMutationId = crypto.randomUUID();
    const resolvedCategoryId = hideCategory ? null : categoryId || null;
    const payload: QuickAddCreatedPayload = {
      accountId,
      date,
      payeeId: matchedPayee?.id ?? null,
      payeeName: matchedPayee ? null : payeeName.trim() || null,
      categoryId: resolvedCategoryId,
      memo: memo.trim(),
      amountMilliunits: signed.toString(),
      cleared,
      flagColor,
    };

    const enqueueLocally = async () => {
      const selectedCat = resolvedCategoryId
        ? categories.find((c) => c.id === resolvedCategoryId)
        : undefined;
      await queueQuickAddTransaction({
        clientMutationId,
        payload: {
          ...payload,
          // Preserve fallback payee name for non-transfer payees in case the payee is deleted/merged offline
          payeeName: isTransfer
            ? null
            : matchedPayee?.name ?? (payeeName.trim() || null),
          expectedTransferAccountId: isTransfer
            ? (matchedPayee?.transferAccountId ?? null)
            : null,
        },
        display: {
          accountName: selectedAccount?.name ?? "Account",
          categoryLabel: selectedCat
            ? formatCategoryLabel(
                selectedCat.groupName,
                selectedCat.name,
                selectedCat.isRta,
              )
            : null,
          payeeLabel: matchedPayee?.name ?? (payeeName.trim() || null),
        },
      });
      toast({
        tone: "info",
        title: "Saved offline",
        description: "Will sync automatically once you reconnect.",
        onUndo: async () => {
          await discardOutboxItem(clientMutationId);
        },
      });
      onOpenChange(false);
    };

    try {
      const browserOffline =
        !isOnline || (typeof navigator !== "undefined" && !navigator.onLine);
      if (browserOffline) {
        await enqueueLocally();
        return;
      }

      const created = await apiFetch<{ id: string }>(
        `/api/plans/${plan.id}/transactions`,
        {
          method: "POST",
          body: JSON.stringify({
            ...payload,
            clientMutationId,
            expectedTransferAccountId: isTransfer
              ? (matchedPayee?.transferAccountId ?? null)
              : null,
          }),
        },
      );
      await onCreated(created.id, payload);
      onOpenChange(false);
    } catch (err) {
      if (isNetworkError(err)) {
        try {
          await enqueueLocally();
          return;
        } catch {
          setError(
            "You appear to be offline and local offline storage is unavailable.",
          );
          return;
        }
      }
      setError(
        err instanceof ApiError ? err.message : "Failed to save transaction",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px]" />
        <Dialog.Content
          style={
            isDismissing
              ? {
                  transform: "translateY(100%)",
                  transition: "transform 180ms ease-in",
                }
              : dragY > 0
                ? {
                    transform: `translateY(${dragY}px)`,
                    transition: isDragging
                      ? "none"
                      : "transform 200ms cubic-bezier(0.22, 1, 0.36, 1)",
                  }
                : isDragging
                  ? { transition: "none" }
                  : {
                      transition:
                        "transform 200ms cubic-bezier(0.22, 1, 0.36, 1)",
                    }
          }
          className="fixed right-0 bottom-0 left-0 z-50 mx-auto flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border-t border-slate-200 bg-slate-50 shadow-2xl md:top-1/2 md:bottom-auto md:max-h-[88dvh] md:-translate-y-1/2 md:rounded-3xl md:border dark:border-slate-800 dark:bg-slate-950"
        >
          {/* Top Bar (swipe down on mobile to close) */}
          <div
            onPointerDown={handleHeaderPointerDown}
            onPointerMove={handleHeaderPointerMove}
            onPointerUp={handleHeaderPointerEnd}
            onPointerCancel={handleHeaderPointerEnd}
            className={`relative touch-none border-b px-5 pt-2.5 pb-5 transition-colors select-none ${
              flow === "outflow"
                ? "border-slate-200/80 bg-gradient-to-b from-slate-200/75 to-slate-100/50 dark:border-slate-800 dark:from-slate-800 dark:to-slate-900"
                : "border-emerald-200/70 bg-gradient-to-b from-emerald-100/85 to-emerald-50/45 dark:border-emerald-900/50 dark:from-emerald-950/85 dark:to-slate-900"
            }`}
          >
            <div
              className="mx-auto mb-1.5 flex w-24 cursor-grab justify-center py-1.5 active:cursor-grabbing md:hidden"
              aria-hidden="true"
            >
              <div className="h-1.5 w-11 rounded-full bg-slate-400/60 dark:bg-slate-500/80" />
            </div>

            <div className="flex items-center justify-between">
              <Dialog.Close className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200/80 bg-white text-slate-700 shadow-2xs transition hover:bg-slate-100 active:scale-95 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">
                <X className="h-4 w-4" />
              </Dialog.Close>
              <Dialog.Title className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {flow === "outflow" ? "Add Spending" : "Add Inflow"}
              </Dialog.Title>
              <span className="w-9" />
            </div>

            {openAccounts.length > 0 && (
              <>
                {/* Giant Centered Amount Hero (mirrors IMG_1350) */}
                <div
                  onClick={() => amountInputRef.current?.focus()}
                  className="mt-4 flex cursor-text items-baseline justify-center gap-1.5"
                >
                  {plan.currencyPlacement === "before" && (
                    <span
                      className={`text-2xl font-bold ${
                        flow === "inflow"
                          ? "text-emerald-600/80 dark:text-emerald-400/80"
                          : "text-slate-500 dark:text-slate-400"
                      }`}
                    >
                      {currency.symbol}
                    </span>
                  )}
                  <MoneyInput
                    formatSettings={plan}
                    valueMilliunits={amountMilli}
                    onCommit={setAmountMilli}
                    onLiveChange={setAmountMilli}
                    placeholder="0.00"
                    ariaLabel="Transaction Amount"
                    autoSize
                    inputRef={amountInputRef}
                    className={`select-text border-0 bg-transparent text-center text-4xl font-extrabold tracking-tight tabular-nums focus:outline-none ${
                      flow === "inflow"
                        ? "text-emerald-700 placeholder:text-emerald-700/45 dark:text-emerald-300 dark:placeholder:text-emerald-300/45"
                        : "text-slate-900 placeholder:text-slate-400 dark:text-white dark:placeholder:text-slate-500"
                    }`}
                  />
                  {plan.currencyPlacement === "after" && (
                    <span
                      className={`text-2xl font-bold ${
                        flow === "inflow"
                          ? "text-emerald-600/80 dark:text-emerald-400/80"
                          : "text-slate-500 dark:text-slate-400"
                      }`}
                    >
                      {currency.symbol}
                    </span>
                  )}
                </div>

                {/* Spending / Inflow Pill Switcher */}
                <div className="mt-4 flex justify-center">
                  <div className="inline-flex rounded-full border border-slate-200/80 bg-white p-1 shadow-2xs dark:border-slate-700 dark:bg-slate-900">
                    <button
                      type="button"
                      onClick={() => setFlow("outflow")}
                      className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold transition ${
                        flow === "outflow"
                          ? "bg-slate-900 text-white shadow-xs dark:bg-teal-600"
                          : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                      }`}
                    >
                      <Minus className="h-3.5 w-3.5" />
                      Spending
                    </button>
                    <button
                      type="button"
                      onClick={() => setFlow("inflow")}
                      className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold transition ${
                        flow === "inflow"
                          ? "bg-emerald-600 text-white shadow-xs"
                          : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                      }`}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Inflow
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Scrollable Form Cards (mirrors IMG_1350 & IMG_1351) */}
          {openAccounts.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-slate-500">
              Add an account first before entering transactions.
            </div>
          ) : (
            <form
              id="quick-add-tx-form"
              onSubmit={handleSubmit}
              className="flex min-h-0 flex-1 flex-col"
            >
              <div className="flex-1 space-y-3.5 overflow-y-auto px-4 py-4">
                {(!isOnline || usingCachedData) && (
                  <div className="flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
                    <CloudOff className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                    <span>
                      Offline mode
                      {cachedAt
                        ? ` · Balances cached ${formatRelativeCacheAge(cachedAt)}`
                        : " · Transactions will queue and sync once reconnected"}
                    </span>
                  </div>
                )}

                {error && (
                  <div className="rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                    {error}
                  </div>
                )}

                {/* Card 1: Core Fields */}
                <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200/80 bg-white shadow-2xs dark:divide-slate-800 dark:border-slate-800">
                  {/* Payee */}
                  <div className="flex items-center gap-3 px-3.5 py-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                      <ArrowLeftRight className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                        Payee
                      </label>
                      <PayeeCombobox
                        payees={payees}
                        currentAccountId={accountId}
                        closedAccountIds={closedAccountIds}
                        valueText={payeeName}
                        onSelect={({
                          payeeId: nextPid,
                          payeeName: nextName,
                          payee,
                        }) => {
                          setPayeeId(nextPid);
                          setPayeeName(nextName);
                          const nextTarget =
                            payee?.isTransferPayee && payee.transferAccountId
                              ? accounts.find(
                                  (a) => a.id === payee.transferAccountId,
                                )
                              : undefined;
                          const nextHideCat =
                            !isOnBudgetSource ||
                            Boolean(
                              payee?.isTransferPayee &&
                                isOnBudgetSource &&
                                nextTarget?.onBudget,
                            );
                          if (nextHideCat) {
                            setCategoryId("");
                            return;
                          }
                          const suggested =
                            payee?.effectiveAutoCategoryId !== undefined
                              ? payee.effectiveAutoCategoryId
                              : (payee?.autoCategoryId ?? null);
                          if (suggested && !categoryId) {
                            setCategoryId(suggested);
                          }
                        }}
                        placeholder="Coffee Shop, Groceries..."
                      />
                    </div>
                  </div>

                  {/* Category */}
                  {!hideCategory && (
                    <div className="flex items-center gap-3 px-3.5 py-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                        <LayoutGrid className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                          Category
                        </label>
                        <CategoryCombobox
                          plan={plan}
                          categories={categories}
                          value={categoryId}
                          onChange={setCategoryId}
                          onCategoryCreated={
                            isOnline
                              ? async () => {
                                  const cRes = await apiFetch<{
                                    categories: CategoryOptionDTO[];
                                  }>(
                                    `/api/plans/${plan.id}/categories?includeBalances=true`,
                                  );
                                  setCategories(cRes.categories);
                                  void saveFreshPlanCache(cRes.categories, payees);
                                }
                              : undefined
                          }
                          placeholder="Category Needed"
                        />
                      </div>
                    </div>
                  )}

                  {/* Account */}
                  <div className="flex items-center gap-3 px-3.5 py-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                      <Landmark className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <label
                        htmlFor="quick-add-account"
                        className="mb-0.5 block text-[11px] font-semibold text-slate-500"
                      >
                        Account
                      </label>
                      <select
                        id="quick-add-account"
                        value={accountId}
                        onChange={(e) => setAccountId(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-900 focus:border-teal-600 focus:outline-none"
                      >
                        {openAccounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Date */}
                  <div className="flex items-center gap-3 px-3.5 py-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                      <Calendar className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1 overflow-hidden">
                      <label
                        htmlFor="quick-add-date"
                        className="mb-0.5 block text-[11px] font-semibold text-slate-500"
                      >
                        Date
                      </label>
                      <input
                        id="quick-add-date"
                        type="date"
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                        className="block min-h-[38px] w-full min-w-0 max-w-full appearance-none rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-left text-sm font-medium text-slate-900 focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* Card 2: Memo */}
                <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-3 shadow-2xs dark:border-slate-800">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                    <StickyNote className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <label
                      htmlFor="quick-add-memo"
                      className="mb-0.5 block text-[11px] font-semibold text-slate-500"
                    >
                      Memo
                    </label>
                    <input
                      id="quick-add-memo"
                      type="text"
                      value={memo}
                      onChange={(e) => setMemo(e.target.value)}
                      placeholder="Optional note..."
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Card 3: Flag & Cleared Switch */}
                <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200/80 bg-white shadow-2xs dark:divide-slate-800 dark:border-slate-800">
                  <div className="flex items-center gap-3 px-3.5 py-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                      <Flag
                        className={`h-4 w-4 ${
                          flagColor
                            ? `fill-current ${FLAG_COLOR_STYLES[flagColor].text}`
                            : ""
                        }`}
                      />
                    </span>
                    <div className="min-w-0 flex-1">
                      <label
                        htmlFor="quick-add-flag"
                        className="mb-0.5 block text-[11px] font-semibold text-slate-500"
                      >
                        Flag
                      </label>
                      <select
                        id="quick-add-flag"
                        value={flagColor ?? ""}
                        onChange={(e) =>
                          setFlagColor(
                            e.target.value
                              ? (e.target.value as FlagColor)
                              : null,
                          )
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm font-medium text-slate-900 focus:border-teal-600 focus:outline-none"
                      >
                        <option value="">None</option>
                        {FLAG_COLORS.map((fc) => (
                          <option key={fc} value={fc}>
                            {flagLabels[fc] || fc}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 px-3.5 py-3">
                    <div className="flex items-center gap-3">
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                          cleared === "cleared"
                            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300"
                            : "bg-slate-100 text-slate-400"
                        }`}
                      >
                        <CheckCircle2 className="h-4 w-4" />
                      </span>
                      <span className="text-sm font-semibold text-slate-900">
                        Cleared
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={cleared === "cleared"}
                      aria-label="Cleared"
                      onClick={() =>
                        setCleared((c) =>
                          c === "cleared" ? "uncleared" : "cleared",
                        )
                      }
                      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                        cleared === "cleared"
                          ? "bg-teal-600"
                          : "bg-slate-300 dark:bg-slate-700"
                      }`}
                    >
                      <span
                        className={`inline-block h-5.5 w-5.5 transform rounded-full bg-white shadow-sm transition-transform ${
                          cleared === "cleared"
                            ? "translate-x-5.5"
                            : "translate-x-0.5"
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>

              {/* Sticky Save Footer */}
              <div
                className="flex justify-end border-t border-slate-200/80 bg-white px-4 pt-3 dark:border-slate-800"
                style={{
                  paddingBottom: "max(0.875rem, env(safe-area-inset-bottom))",
                }}
              >
                <button
                  type="submit"
                  disabled={saving || amountMilli <= 0n}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-teal-600 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-teal-700 active:scale-[0.99] disabled:opacity-45 md:w-auto md:px-8"
                >
                  <Check className="h-4 w-4 stroke-[2.5]" />
                  {saving
                    ? "Saving..."
                    : !isOnline
                      ? "Save Offline"
                      : "Save Transaction"}
                </button>
              </div>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
