"use client";

import React, { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { PlusCircle, X } from "lucide-react";
import type { PayeeOptionDTO, PlanDTO, SidebarAccountDTO } from "@/lib/types";
import { todayIsoDate } from "@/domain/formatting";
import { absBigInt } from "@/domain/milliunits";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { apiFetch, ApiError } from "@/lib/client-api";

export type LoanActivityKind = "payment" | "interest" | "fee";

export function LoanActivityModal({
  open,
  onOpenChange,
  plan,
  accounts,
  loanAccount,
  defaultKind = "payment",
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: PlanDTO;
  accounts: SidebarAccountDTO[];
  loanAccount: SidebarAccountDTO;
  defaultKind?: LoanActivityKind;
  onCreated: () => Promise<void> | void;
}) {
  const cashAccounts = accounts.filter(
    (a) => !a.closed && a.accountGroup === "cash",
  );
  const [kind, setKind] = useState<LoanActivityKind>(defaultKind);
  const [fromAccountId, setFromAccountId] = useState(cashAccounts[0]?.id ?? "");
  const [amount, setAmount] = useState<bigint>(
    loanAccount.minimumPaymentMilliunits
      ? BigInt(loanAccount.minimumPaymentMilliunits)
      : 0n,
  );
  const [date, setDate] = useState(todayIsoDate());
  const [memo, setMemo] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setKind(defaultKind);
    setFromAccountId(cashAccounts[0]?.id ?? "");
    const minPay = loanAccount.minimumPaymentMilliunits
      ? BigInt(loanAccount.minimumPaymentMilliunits)
      : 0n;
    const escrow = loanAccount.escrowMilliunits
      ? BigInt(loanAccount.escrowMilliunits)
      : 0n;
    setAmount(defaultKind === "payment" ? minPay + escrow : 0n);
    setDate(todayIsoDate());
    setMemo("");
    setError(null);
  }, [open, defaultKind, loanAccount.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (amount <= 0n) return;
    setSaving(true);
    setError(null);
    try {
      const mag = absBigInt(amount);
      if (kind === "payment") {
        if (!fromAccountId) {
          throw new Error("Select a cash account to pay from.");
        }
        const payeesRes = await apiFetch<{ payees: PayeeOptionDTO[] }>(
          `/api/plans/${plan.id}/payees`,
        );
        const transferPayee = payeesRes.payees.find(
          (p) => p.isTransferPayee && p.transferAccountId === loanAccount.id,
        );
        if (!transferPayee) {
          throw new Error(`Transfer payee for ${loanAccount.name} not found.`);
        }
        await apiFetch(`/api/plans/${plan.id}/transactions`, {
          method: "POST",
          body: JSON.stringify({
            accountId: fromAccountId,
            date,
            payeeId: transferPayee.id,
            payeeName: transferPayee.name,
            categoryId: loanAccount.pairedCategoryId ?? null,
            memo: memo.trim() || `Loan payment to ${loanAccount.name}`,
            amountMilliunits: (-mag).toString(),
            cleared: "cleared",
            approved: true,
          }),
        });
      } else {
        const payeeName = kind === "interest" ? "Interest Charge" : "Loan Fee";
        await apiFetch(`/api/plans/${plan.id}/transactions`, {
          method: "POST",
          body: JSON.stringify({
            accountId: loanAccount.id,
            date,
            payeeId: null,
            payeeName,
            categoryId: null,
            memo:
              memo.trim() ||
              (kind === "interest" ? "Monthly interest charge" : "Loan fee / escrow"),
            amountMilliunits: (-mag).toString(),
            cleared: "cleared",
            approved: true,
          }),
        });
      }
      await onCreated();
      onOpenChange(false);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Could not record loan activity",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-[92vw] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
          <div className="mb-4 flex items-center justify-between">
            <Dialog.Title className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <PlusCircle className="h-4 w-4 text-teal-600" />
              Add Loan Activity — {loanAccount.name}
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

          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1">
              {(
                [
                  ["payment", "Payment"],
                  ["interest", "Interest"],
                  ["fee", "Fee / Escrow"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setKind(val)}
                  className={`rounded-lg py-1.5 font-semibold transition ${
                    kind === val
                      ? "bg-white text-teal-700 shadow-2xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {kind === "payment" && (
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Pay From (Cash Account)
                </label>
                {cashAccounts.length === 0 ? (
                  <p className="text-rose-600">
                    Add an open Cash account to record a loan payment transfer.
                  </p>
                ) : (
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
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Amount
                </label>
                <MoneyInput
                  valueMilliunits={amount}
                  formatSettings={plan}
                  onCommit={(v) => setAmount(absBigInt(v))}
                  onLiveChange={(v) => setAmount(absBigInt(v))}
                  ariaLabel="Activity Amount"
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
                placeholder={
                  kind === "payment"
                    ? "Monthly loan payment"
                    : kind === "interest"
                      ? "Monthly interest accrued"
                      : "Servicing fee or escrow"
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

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
                disabled={
                  saving ||
                  amount <= 0n ||
                  (kind === "payment" && cashAccounts.length === 0)
                }
                className="rounded-lg bg-teal-600 px-4 py-2 font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                {saving
                  ? "Saving..."
                  : kind === "payment"
                    ? "Record Payment"
                    : kind === "interest"
                      ? "Add Interest Charge"
                      : "Add Fee"}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
