"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Check, Flag, Plus, Split, Trash2 } from "lucide-react";
import {
  FLAG_COLORS,
  type CategoryOptionDTO,
  type FlagColor,
  type PayeeOptionDTO,
  type PlanDTO,
  type ScheduledTransactionDTO,
  type SidebarAccountDTO,
  type TransactionRowDTO,
} from "@/lib/types";
import { formatMoney, todayIsoDate } from "@/domain/formatting";
import { absBigInt } from "@/domain/milliunits";
import type { ScheduledFrequency } from "@/domain/scheduled-dates";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { FLAG_COLOR_STYLES } from "@/components/shell/EditFlagsModal";
import { CategoryCombobox } from "./CategoryCombobox";
import { PayeeCombobox } from "./PayeeCombobox";
import { DateRepeatPicker } from "./DateRepeatPicker";

export interface TransactionDraftPayload {
  accountId: string;
  date: string;
  frequency: ScheduledFrequency;
  payeeId: string | null;
  payeeName: string | null;
  categoryId: string | null;
  memo: string;
  amountMilliunits: string;
  cleared: "uncleared" | "cleared" | "reconciled";
  flagColor: FlagColor | null;
  isSplit: boolean;
  subTransactions: Array<{
    categoryId: string | null;
    payeeId: string | null;
    payeeName: string | null;
    memo: string;
    amountMilliunits: string;
  }>;
}

interface SplitRowDraft {
  key: string;
  categoryId: string;
  transferPayeeId: string;
  transferPayeeLabel?: string;
  memo: string;
  outflow: bigint;
  inflow: bigint;
}

export function TransactionFormRow({
  plan,
  accounts,
  defaultAccountId,
  showAccountColumn,
  payees,
  categories,
  flagLabels,
  initialTx,
  initialScheduled,
  initialSplitMode = false,
  onCategoryCreated,
  onSave,
  onCancel,
}: {
  plan: PlanDTO;
  accounts: SidebarAccountDTO[];
  defaultAccountId: string;
  showAccountColumn: boolean;
  payees: PayeeOptionDTO[];
  categories: CategoryOptionDTO[];
  flagLabels: Record<FlagColor, string>;
  initialTx?: TransactionRowDTO;
  initialScheduled?: ScheduledTransactionDTO;
  initialSplitMode?: boolean;
  onCategoryCreated?: (created: {
    id: string;
    groupId: string;
    name: string;
  }) => void | Promise<void>;
  onSave: (
    payload: TransactionDraftPayload,
    addAnother: boolean,
  ) => Promise<void>;
  onCancel: () => void;
}) {
  const initialAmt = initialTx
    ? BigInt(initialTx.amountMilliunits)
    : initialScheduled
      ? BigInt(initialScheduled.amountMilliunits)
      : 0n;

  const [accountId, setAccountId] = useState(
    initialTx?.accountId ?? initialScheduled?.accountId ?? defaultAccountId,
  );
  const [date, setDate] = useState(
    initialTx?.date ?? initialScheduled?.nextOccurrenceDate ?? todayIsoDate(),
  );
  const [frequency, setFrequency] = useState<ScheduledFrequency>(
    initialScheduled?.frequency ?? "never",
  );
  const [flagColor, setFlagColor] = useState<FlagColor | null>(
    initialTx?.flagColor ?? initialScheduled?.flagColor ?? null,
  );
  const [payeeText, setPayeeText] = useState(
    initialTx?.payeeName ?? initialScheduled?.payeeName ?? "",
  );
  const [selectedPayeeId, setSelectedPayeeId] = useState<string | null>(
    initialTx?.payeeId ?? initialScheduled?.payeeId ?? null,
  );
  const [categoryValue, setCategoryValue] = useState<string>(
    initialSplitMode || initialTx?.isSplit || initialScheduled?.isSplit
      ? "__split__"
      : (initialTx?.categoryId ?? initialScheduled?.categoryId ?? ""),
  );
  const [memo, setMemo] = useState(
    initialTx?.memo ?? initialScheduled?.memo ?? "",
  );
  const [outflow, setOutflow] = useState<bigint>(
    initialAmt < 0n ? absBigInt(initialAmt) : 0n,
  );
  const [inflow, setInflow] = useState<bigint>(initialAmt > 0n ? initialAmt : 0n);
  const [cleared, setCleared] = useState<"uncleared" | "cleared" | "reconciled">(
    initialTx?.cleared ?? "uncleared",
  );

  const [splits, setSplits] = useState<SplitRowDraft[]>(() => {
    const existingSubs =
      (initialTx?.isSplit ? initialTx.subTransactions : undefined) ??
      (initialScheduled?.isSplit ? initialScheduled.subTransactions : undefined);
    if (existingSubs && existingSubs.length > 0) {
      return existingSubs.map((s, idx) => {
        const a = BigInt(s.amountMilliunits);
        const matchingTransfer = payees.find(
          (p) => p.id === s.payeeId && p.isTransferPayee,
        );
        const isHistoricalTransfer = Boolean(
          !matchingTransfer && s.transferTransactionId && s.payeeId,
        );
        return {
          key: `sub-${idx}-${s.id}`,
          categoryId: s.categoryId ?? "",
          transferPayeeId:
            matchingTransfer?.id ?? (isHistoricalTransfer ? s.payeeId! : ""),
          transferPayeeLabel:
            matchingTransfer?.name ??
            (isHistoricalTransfer ? (s.payeeName ?? undefined) : undefined),
          memo: s.memo,
          outflow: a < 0n ? absBigInt(a) : 0n,
          inflow: a > 0n ? a : 0n,
        };
      });
    }
    return [
      {
        key: "sub-0",
        categoryId: initialTx?.categoryId ?? initialScheduled?.categoryId ?? "",
        transferPayeeId: "",
        memo: "",
        outflow: initialAmt < 0n ? absBigInt(initialAmt) : 0n,
        inflow: initialAmt > 0n ? initialAmt : 0n,
      },
      {
        key: "sub-1",
        categoryId: "",
        transferPayeeId: "",
        memo: "",
        outflow: 0n,
        inflow: 0n,
      },
    ];
  });

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const closedAccountIds = useMemo(
    () => new Set(accounts.filter((a) => a.closed).map((a) => a.id)),
    [accounts],
  );

  const selectedAccount = accounts.find((a) => a.id === accountId);
  const selectedPayee = useMemo(
    () =>
      payees.find(
        (p) =>
          (p.id === selectedPayeeId ||
            p.name.toLowerCase() === payeeText.trim().toLowerCase()) &&
          p.transferAccountId !== accountId &&
          (!p.isTransferPayee ||
            !p.transferAccountId ||
            !closedAccountIds.has(p.transferAccountId)),
      ) ?? null,
    [payees, selectedPayeeId, payeeText, accountId, closedAccountIds],
  );

  const isInitialPreservedTransfer = Boolean(
    !selectedPayee &&
      initialTx?.isTransfer &&
      initialTx.payeeId &&
      selectedPayeeId === initialTx.payeeId &&
      payeeText.trim().toLowerCase() ===
        (initialTx.payeeName ?? "").trim().toLowerCase(),
  );

  const isOnBudgetSource = selectedAccount?.onBudget ?? true;
  const transferTargetAccountId =
    selectedPayee?.transferAccountId ??
    (isInitialPreservedTransfer ? (initialTx?.transferAccountId ?? null) : null);
  const transferTargetAccount = transferTargetAccountId
    ? accounts.find((a) => a.id === transferTargetAccountId)
    : undefined;

  const isBothOnBudgetTransfer = Boolean(
    (selectedPayee?.isTransferPayee || isInitialPreservedTransfer) &&
      isOnBudgetSource &&
      transferTargetAccount?.onBudget,
  );
  const categoryNotNeeded = !isOnBudgetSource || isBothOnBudgetTransfer;
  const isSplit = !categoryNotNeeded && categoryValue === "__split__";

  const willBeScheduled =
    Boolean(initialScheduled) ||
    (!initialTx && (frequency !== "never" || date > todayIsoDate()));

  const parentAmount = inflow > 0n ? inflow : -outflow;

  const splitSum = splits.reduce(
    (acc, s) => acc + (s.inflow > 0n ? s.inflow : -s.outflow),
    0n,
  );
  const splitRemaining = parentAmount - splitSum;
  const canSave = !saving && (!isSplit || splitRemaining === 0n);

  const transferPayees = useMemo(
    () =>
      payees.filter(
        (p) =>
          p.isTransferPayee &&
          p.transferAccountId !== accountId &&
          (!p.transferAccountId || !closedAccountIds.has(p.transferAccountId)),
      ),
    [payees, accountId, closedAccountIds],
  );

  // FR-088: Keyboard shortcut `S` toggles Split mode while form is open (outside text inputs, or Alt+S)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (categoryNotNeeded) return;
      const target = e.target as HTMLElement | null;
      const inTextInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);
      if (
        (!inTextInput && !e.metaKey && !e.ctrlKey && e.key.toLowerCase() === "s") ||
        (e.altKey && e.key.toLowerCase() === "s")
      ) {
        e.preventDefault();
        setCategoryValue((prev) => (prev === "__split__" ? "" : "__split__"));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [categoryNotNeeded]);

  const handlePayeeSelect = (selection: {
    payeeId: string | null;
    payeeName: string;
    payee: PayeeOptionDTO | null;
  }) => {
    setPayeeText(selection.payeeName);
    setSelectedPayeeId(selection.payeeId);
    const suggestedCatId =
      selection.payee?.effectiveAutoCategoryId !== undefined
        ? selection.payee.effectiveAutoCategoryId
        : (selection.payee?.autoCategoryId ?? null);
    if (suggestedCatId && !categoryValue) {
      setCategoryValue(suggestedCatId);
    }
  };

  const submit = async (
    addAnother: boolean,
    overrideAmountMilliunits?: bigint,
  ) => {
    const effectiveAmount = overrideAmountMilliunits ?? parentAmount;
    const effectiveSplitRemaining = isSplit
      ? effectiveAmount -
        splits.reduce(
          (acc, s) => acc + (s.inflow > 0n ? s.inflow : -s.outflow),
          0n,
        )
      : 0n;
    const effectiveCanSave =
      Boolean(accountId) &&
      !saving &&
      (!isSplit || (splits.length >= 2 && effectiveSplitRemaining === 0n));
    if (!effectiveCanSave) return;
    setError(null);
    setSaving(true);
    try {
      const payload: TransactionDraftPayload = {
        accountId,
        date,
        frequency,
        payeeId:
          selectedPayee?.id ??
          (isInitialPreservedTransfer ? (initialTx?.payeeId ?? null) : null),
        payeeName: payeeText.trim() || null,
        categoryId:
          categoryNotNeeded || isSplit || !categoryValue ? null : categoryValue,
        memo,
        amountMilliunits: effectiveAmount.toString(),
        cleared,
        flagColor,
        isSplit,
        subTransactions: isSplit
          ? splits.map((s) => ({
              categoryId: s.transferPayeeId ? null : s.categoryId || null,
              payeeId: s.transferPayeeId || null,
              payeeName: null,
              memo: s.memo,
              amountMilliunits: (s.inflow > 0n ? s.inflow : -s.outflow).toString(),
            }))
          : [],
      };
      await onSave(payload, addAnother);
      if (addAnother) {
        setPayeeText("");
        setSelectedPayeeId(null);
        setCategoryValue("");
        setMemo("");
        setOutflow(0n);
        setInflow(0n);
        setCleared("uncleared");
        setFlagColor(null);
        setFrequency("never");
        setSplits([
          { key: "sub-0", categoryId: "", transferPayeeId: "", memo: "", outflow: 0n, inflow: 0n },
          { key: "sub-1", categoryId: "", transferPayeeId: "", memo: "", outflow: 0n, inflow: 0n },
        ]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save transaction");
    } finally {
      setSaving(false);
    }
  };

  const canAddAnother = !initialTx && !initialScheduled;

  const handleContainerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
      return;
    }
    if (e.key === "Enter") {
      if (e.metaKey || e.ctrlKey) {
        e.preventDefault();
        e.stopPropagation();
        void submit(canAddAnother);
        return;
      }
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "SELECT")
      ) {
        e.preventDefault();
        e.stopPropagation();
        void submit(false);
      }
    }
  };

  return (
    <div
      onKeyDown={handleContainerKeyDown}
      className="border-b-2 border-teal-500 bg-teal-50/40 px-4 py-3 text-xs"
    >
      {error && (
        <div className="mb-2 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-red-700">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 lg:grid-cols-12">
        {showAccountColumn && (
          <div className="lg:col-span-2">
            <label className="mb-0.5 block text-[10px] font-semibold uppercase text-slate-500">
              Account
            </label>
            <select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs"
            >
              {accounts
                .filter((a) => !a.closed)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </select>
          </div>
        )}

        <div className="lg:col-span-2">
          <label className="mb-0.5 block text-[10px] font-semibold uppercase text-slate-500">
            Date {!initialTx ? "& Repeat" : ""}
          </label>
          <DateRepeatPicker
            date={date}
            onDateChange={setDate}
            dateFormat={plan.dateFormat}
            frequency={frequency}
            onFrequencyChange={setFrequency}
            showRepeat={!initialTx}
          />
        </div>

        <div className={showAccountColumn ? "lg:col-span-2" : "lg:col-span-3"}>
          <label className="mb-0.5 block text-[10px] font-semibold uppercase text-slate-500">
            Payee
          </label>
          <PayeeCombobox
            payees={payees}
            currentAccountId={accountId}
            closedAccountIds={closedAccountIds}
            valueText={payeeText}
            onSelect={handlePayeeSelect}
          />
        </div>

        <div className={showAccountColumn ? "lg:col-span-2" : "lg:col-span-3"}>
          <label className="mb-0.5 block text-[10px] font-semibold uppercase text-slate-500">
            Category
          </label>
          {categoryNotNeeded ? (
            <div className="rounded-md border border-slate-200 bg-slate-100 px-2 py-1.5 text-xs italic text-slate-500">
              Category not needed
            </div>
          ) : (
            <CategoryCombobox
              plan={plan}
              categories={categories}
              value={categoryValue}
              onChange={setCategoryValue}
              allowSplit
              transferPayees={transferPayees}
              onSelectTransfer={(tp) => {
                setPayeeText(tp.name);
                setSelectedPayeeId(tp.id);
                setCategoryValue("");
              }}
              onCategoryCreated={onCategoryCreated}
              placeholder="Select category..."
            />
          )}
        </div>

        <div className="lg:col-span-2">
          <label className="mb-0.5 block text-[10px] font-semibold uppercase text-slate-500">
            Memo
          </label>
          <input
            type="text"
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
            placeholder="Optional memo..."
            className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs"
          />
        </div>

        <div className="grid grid-cols-2 gap-1.5 lg:col-span-2">
          <div>
            <label className="mb-0.5 block text-right text-[10px] font-semibold uppercase text-slate-500">
              Outflow
            </label>
            <MoneyInput
              valueMilliunits={outflow}
              formatSettings={plan}
              ariaLabel="Outflow"
              onCommit={(v) => {
                const abs = absBigInt(v);
                setOutflow(abs);
                if (abs > 0n) setInflow(0n);
              }}
              onLiveChange={(v) => {
                const abs = absBigInt(v);
                setOutflow(abs);
                if (abs > 0n) setInflow(0n);
              }}
              onEnterSubmit={(v, metaOrCtrl) => {
                const abs = absBigInt(v);
                const nextAmt = abs > 0n ? -abs : inflow;
                void submit(metaOrCtrl && canAddAnother, nextAmt);
              }}
              className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-0.5 block text-right text-[10px] font-semibold uppercase text-slate-500">
              Inflow
            </label>
            <MoneyInput
              valueMilliunits={inflow}
              formatSettings={plan}
              ariaLabel="Inflow"
              onCommit={(v) => {
                const abs = absBigInt(v);
                setInflow(abs);
                if (abs > 0n) setOutflow(0n);
              }}
              onLiveChange={(v) => {
                const abs = absBigInt(v);
                setInflow(abs);
                if (abs > 0n) setOutflow(0n);
              }}
              onEnterSubmit={(v, metaOrCtrl) => {
                const abs = absBigInt(v);
                const nextAmt = abs > 0n ? abs : -outflow;
                void submit(metaOrCtrl && canAddAnother, nextAmt);
              }}
              className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs"
            />
          </div>
        </div>
      </div>

      {/* Split Sub-Rows Editor */}
      {isSplit && (
        <div className="mt-3 rounded-xl border border-teal-200 bg-white p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-teal-800">
              Split Categories
            </span>
            <span
              className={`text-xs font-bold tabular-nums ${
                splitRemaining === 0n ? "text-emerald-700" : "text-amber-700"
              }`}
            >
              Remaining to assign: {formatMoney(splitRemaining, plan)}
            </span>
          </div>

          <div className="space-y-2">
            {splits.map((s, idx) => (
              <div
                key={s.key}
                className="grid grid-cols-1 items-center gap-2 sm:grid-cols-12"
              >
                <div className="sm:col-span-4">
                  <CategoryCombobox
                    plan={plan}
                    categories={categories}
                    value={
                      s.transferPayeeId
                        ? `transfer:${s.transferPayeeId}`
                        : s.categoryId
                    }
                    onChange={(val) => {
                      setSplits((prev) =>
                        prev.map((row, i) =>
                          i !== idx
                            ? row
                            : val.startsWith("transfer:")
                              ? {
                                  ...row,
                                  transferPayeeId: val.slice(9),
                                  transferPayeeLabel: undefined,
                                  categoryId: "",
                                }
                              : {
                                  ...row,
                                  transferPayeeId: "",
                                  transferPayeeLabel: undefined,
                                  categoryId: val,
                                },
                        ),
                      );
                    }}
                    transferPayees={transferPayees}
                    selectedTransferLabel={s.transferPayeeLabel}
                    onCategoryCreated={onCategoryCreated}
                    placeholder="Category or Transfer..."
                    ariaLabel={`Split ${idx + 1} Category`}
                    compact
                  />
                </div>

                <div className="sm:col-span-3">
                  <input
                    type="text"
                    value={s.memo}
                    placeholder="Split memo..."
                    onChange={(e) =>
                      setSplits((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, memo: e.target.value } : row,
                        ),
                      )
                    }
                    className="w-full rounded-md border border-slate-300 px-2 py-1 text-xs"
                  />
                </div>

                <div className="sm:col-span-2">
                  <MoneyInput
                    valueMilliunits={s.outflow}
                    formatSettings={plan}
                    placeholder="Outflow"
                    ariaLabel={`Split ${idx + 1} Outflow`}
                    onCommit={(v) => {
                      const abs = absBigInt(v);
                      setSplits((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? {
                                ...row,
                                outflow: abs,
                                inflow: abs > 0n ? 0n : row.inflow,
                              }
                            : row,
                        ),
                      );
                    }}
                    onLiveChange={(v) => {
                      const abs = absBigInt(v);
                      setSplits((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? {
                                ...row,
                                outflow: abs,
                                inflow: abs > 0n ? 0n : row.inflow,
                              }
                            : row,
                        ),
                      );
                    }}
                    className="w-full rounded-md border border-slate-300 px-2 py-1 text-xs"
                  />
                </div>

                <div className="sm:col-span-2">
                  <MoneyInput
                    valueMilliunits={s.inflow}
                    formatSettings={plan}
                    placeholder="Inflow"
                    ariaLabel={`Split ${idx + 1} Inflow`}
                    onCommit={(v) => {
                      const abs = absBigInt(v);
                      setSplits((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? {
                                ...row,
                                inflow: abs,
                                outflow: abs > 0n ? 0n : row.outflow,
                              }
                            : row,
                        ),
                      );
                    }}
                    onLiveChange={(v) => {
                      const abs = absBigInt(v);
                      setSplits((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? {
                                ...row,
                                inflow: abs,
                                outflow: abs > 0n ? 0n : row.outflow,
                              }
                            : row,
                        ),
                      );
                    }}
                    className="w-full rounded-md border border-slate-300 px-2 py-1 text-xs"
                  />
                </div>

                <div className="flex justify-end sm:col-span-1">
                  {splits.length > 2 && (
                    <button
                      type="button"
                      onClick={() =>
                        setSplits((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={() =>
              setSplits((prev) => [
                ...prev,
                {
                  key: `sub-${Date.now()}-${prev.length}`,
                  categoryId: "",
                  transferPayeeId: "",
                  memo: "",
                  outflow: 0n,
                  inflow: 0n,
                },
              ])
            }
            className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline"
          >
            <Plus className="h-3.5 w-3.5" />
            Add another split
          </button>
        </div>
      )}

      {/* Footer: Flag, Split Toggle, Cleared, Save/Cancel */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {/* Flag Selector (FR-064) */}
          <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1">
            <Flag
              className={`h-3.5 w-3.5 ${
                flagColor
                  ? `${FLAG_COLOR_STYLES[flagColor].text} fill-current`
                  : "text-slate-400"
              }`}
            />
            <select
              value={flagColor ?? ""}
              onChange={(e) =>
                setFlagColor((e.target.value as FlagColor) || null)
              }
              aria-label="Transaction Flag"
              className="bg-transparent text-xs focus:outline-none"
            >
              <option value="">No Flag</option>
              {FLAG_COLORS.map((c) => (
                <option key={c} value={c}>
                  {flagLabels[c]}
                </option>
              ))}
            </select>
          </div>

          {!categoryNotNeeded && (
            <button
              type="button"
              onClick={() =>
                setCategoryValue((v) => (v === "__split__" ? "" : "__split__"))
              }
              title="Toggle Split Mode (S)"
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                isSplit
                  ? "border-teal-600 bg-teal-600 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              <Split className="h-3.5 w-3.5" />
              Split
            </button>
          )}

          {!willBeScheduled && (
            <button
              type="button"
              onClick={() =>
                setCleared((c) =>
                  c === "uncleared" ? "cleared" : "uncleared",
                )
              }
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                cleared !== "uncleared"
                  ? "border-emerald-600 bg-emerald-600 text-white"
                  : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              <Check className="h-3.5 w-3.5" />
              {cleared === "reconciled"
                ? "Reconciled"
                : cleared === "cleared"
                  ? "Cleared"
                  : "Uncleared"}
            </button>
          )}

          {willBeScheduled && (
            <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-[11px] font-semibold text-blue-800">
              {initialScheduled
                ? "Editing Scheduled Transaction"
                : "Will save to Scheduled Transactions"}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          {!initialTx && !initialScheduled && (
            <button
              type="button"
              disabled={!canSave}
              onClick={() => submit(true)}
              className="rounded-lg border border-teal-600 bg-white px-3 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50 disabled:opacity-50"
            >
              Save and add another
            </button>
          )}
          <button
            type="button"
            disabled={!canSave}
            onClick={() => submit(false)}
            className="rounded-lg bg-teal-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
          >
            {saving ? "Saving..." : willBeScheduled ? "Save Scheduled" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
