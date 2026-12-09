"use client";

import React, { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { CheckCircle2, Lock, X } from "lucide-react";
import type { PlanDTO, SidebarAccountDTO } from "@/lib/types";
import { formatMoney } from "@/domain/formatting";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { apiFetch, ApiError } from "@/lib/client-api";

export function ReconcileModal({
  open,
  onOpenChange,
  plan,
  account,
  clearedBalance,
  onReconciled,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: PlanDTO;
  account: SidebarAccountDTO;
  clearedBalance: bigint;
  onReconciled: () => Promise<void>;
}) {
  const [step, setStep] = useState<"confirm" | "enter_actual">("confirm");
  const [actualBalance, setActualBalance] = useState<bigint>(clearedBalance);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setStep("confirm");
      setActualBalance(clearedBalance);
      setError(null);
    }
  }, [open, clearedBalance]);

  const discrepancy = actualBalance - clearedBalance;

  const handleConfirmMatch = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch(
        `/api/plans/${plan.id}/accounts/${account.id}/reconcile`,
        {
          method: "POST",
          body: JSON.stringify({
            actualClearedBalanceMilliunits: clearedBalance.toString(),
            createAdjustment: false,
          }),
        },
      );
      await onReconciled();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Reconciliation failed");
    } finally {
      setSubmitting(false);
    }
  };

  const handleFinishWithActual = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch(
        `/api/plans/${plan.id}/accounts/${account.id}/reconcile`,
        {
          method: "POST",
          body: JSON.stringify({
            actualClearedBalanceMilliunits: actualBalance.toString(),
            createAdjustment: discrepancy !== 0n,
          }),
        },
      );
      await onReconciled();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Reconciliation failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
          <div className="mb-4 flex items-center justify-between">
            <Dialog.Title className="flex items-center gap-2 text-lg font-semibold text-slate-900">
              <Lock className="h-4 w-4 text-teal-600" />
              Reconcile {account.name}
            </Dialog.Title>
            <Dialog.Close className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
              <X className="h-5 w-5" />
            </Dialog.Close>
          </div>

          {error && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          )}

          {step === "confirm" ? (
            <div className="space-y-4">
              <p className="text-sm text-slate-600">
                Is your current cleared balance at your bank:
              </p>
              <div className="rounded-xl border border-slate-200 bg-slate-50 py-4 text-center text-2xl font-extrabold tabular-nums text-slate-900">
                {formatMoney(clearedBalance, plan)}
              </div>
              <p className="text-xs text-slate-500">
                Choosing <strong>Yes</strong> locks all currently Cleared
                transactions as Reconciled.
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setStep("enter_actual")}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  No
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleConfirmMatch}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {submitting ? "Reconciling..." : "Yes"}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Enter your bank&apos;s current cleared balance
                </label>
                <MoneyInput
                  valueMilliunits={actualBalance}
                  formatSettings={plan}
                  onCommit={setActualBalance}
                  autoFocus
                  ariaLabel="Actual Bank Cleared Balance"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base font-semibold focus:border-teal-600"
                />
              </div>

              <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-600">Envelo Cleared Balance</span>
                  <span className="font-medium tabular-nums">
                    {formatMoney(clearedBalance, plan)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Bank Cleared Balance</span>
                  <span className="font-medium tabular-nums">
                    {formatMoney(actualBalance, plan)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-1.5 font-bold">
                  <span>Difference</span>
                  <span
                    className={`tabular-nums ${
                      discrepancy === 0n ? "text-emerald-700" : "text-amber-700"
                    }`}
                  >
                    {formatMoney(discrepancy, plan)}
                  </span>
                </div>
              </div>

              {discrepancy !== 0n && (
                <p className="text-xs text-slate-500">
                  You can close this dialog to clear or add missing transactions,
                  or create a reconciled{" "}
                  <strong>Reconciliation Balance Adjustment</strong> of{" "}
                  <span className="font-semibold tabular-nums">
                    {formatMoney(discrepancy, plan)}
                  </span>{" "}
                  now.
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel &amp; Clear Rows
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleFinishWithActual}
                  className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
                >
                  {discrepancy === 0n
                    ? "Finish Reconciliation"
                    : "Create Adjustment & Finish"}
                </button>
              </div>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
