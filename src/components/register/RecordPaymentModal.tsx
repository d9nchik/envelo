"use client";

import React, { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { CreditCard, X } from "lucide-react";
import type { PayeeOptionDTO, PlanDTO, SidebarAccountDTO } from "@/lib/types";
import { todayIsoDate } from "@/domain/formatting";
import { absBigInt } from "@/domain/milliunits";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { apiFetch, ApiError } from "@/lib/client-api";

export interface RecordPaymentPayload {
  accountId: string;
  date: string;
  payeeId: string;
  payeeName: string;
  categoryId: string | null;
  memo: string;
  amountMilliunits: string;
  cleared: "uncleared" | "cleared";
  approved: boolean;
}

export function RecordPaymentModal({
  open,
  onOpenChange,
  plan,
  accounts,
  targetAccount,
  suggestedAmountMilliunits,
  categoryIdForLoan = null,
  onRecorded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: PlanDTO;
  accounts: SidebarAccountDTO[];
  targetAccount: SidebarAccountDTO;
  suggestedAmountMilliunits: bigint;
  categoryIdForLoan?: string | null;
  onRecorded: (
    createdTxId: string,
    payload: RecordPaymentPayload,
  ) => Promise<void> | void;
}) {
  const cashAccounts = accounts.filter(
    (a) => !a.closed && a.accountGroup === "cash",
  );
  const [fromAccountId, setFromAccountId] = useState(cashAccounts[0]?.id ?? "");
  const [amount, setAmount] = useState<bigint>(
    suggestedAmountMilliunits > 0n ? suggestedAmountMilliunits : 0n,
  );
  const [date, setDate] = useState(todayIsoDate());
  const [memo, setMemo] = useState("");
  const [cleared, setCleared] = useState<"uncleared" | "cleared">("uncleared");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFromAccountId(cashAccounts[0]?.id ?? "");
    setAmount(suggestedAmountMilliunits > 0n ? suggestedAmountMilliunits : 0n);
    setDate(todayIsoDate());
    setMemo("");
    setCleared("uncleared");
    setError(null);
  }, [open, suggestedAmountMilliunits, targetAccount.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fromAccountId || amount <= 0n) return;
    setSubmitting(true);
    setError(null);
    try {
      const payeesRes = await apiFetch<{ payees: PayeeOptionDTO[] }>(
        `/api/plans/${plan.id}/payees`,
      );
      const transferPayee = payeesRes.payees.find(
        (p) => p.isTransferPayee && p.transferAccountId === targetAccount.id,
      );
      if (!transferPayee) {
        throw new Error(`Transfer payee for ${targetAccount.name} not found.`);
      }

      const payload: RecordPaymentPayload = {
        accountId: fromAccountId,
        date,
        payeeId: transferPayee.id,
        payeeName: transferPayee.name,
        categoryId:
          targetAccount.accountGroup === "loan"
            ? (categoryIdForLoan ?? targetAccount.pairedCategoryId ?? null)
            : null,
        memo: memo.trim() || `Payment to ${targetAccount.name}`,
        amountMilliunits: (-absBigInt(amount)).toString(),
        cleared,
        approved: true,
      };
      const res = await apiFetch<{ id: string }>(
        `/api/plans/${plan.id}/transactions`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      );
      await onRecorded(res.id, payload);
      onOpenChange(false);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Failed to record payment",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-[92vw] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
          <div className="mb-4 flex items-center justify-between">
            <Dialog.Title className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <CreditCard className="h-4 w-4 text-teal-600" />
              Record Payment — {targetAccount.name}
            </Dialog.Title>
            <Dialog.Close className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>

          {error && (
            <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}

          {cashAccounts.length === 0 ? (
            <div className="py-4 text-xs text-slate-500">
              Add an open Cash account (Checking, Savings, or Cash) before
              recording a payment transfer.
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Pay From (Cash Account)
                </label>
                <select
                  value={fromAccountId}
                  onChange={(e) => setFromAccountId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {cashAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Payment Amount
                  </label>
                  <MoneyInput
                    valueMilliunits={amount}
                    formatSettings={plan}
                    onCommit={(v) => setAmount(absBigInt(v))}
                    onLiveChange={(v) => setAmount(absBigInt(v))}
                    ariaLabel="Payment Amount"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-right text-sm font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Date
                  </label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Memo (optional)
                </label>
                <input
                  type="text"
                  value={memo}
                  onChange={(e) => setMemo(e.target.value)}
                  placeholder={`Payment to ${targetAccount.name}`}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-slate-700">
                <input
                  type="checkbox"
                  checked={cleared === "cleared"}
                  onChange={(e) =>
                    setCleared(e.target.checked ? "cleared" : "uncleared")
                  }
                />
                Mark as Cleared
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <Dialog.Close asChild>
                  <button
                    type="button"
                    className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                </Dialog.Close>
                <button
                  type="submit"
                  disabled={submitting || amount <= 0n}
                  className="rounded-lg bg-teal-600 px-4 py-2 font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                >
                  {submitting ? "Recording..." : "Record Payment"}
                </button>
              </div>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
