"use client";

import React, { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import { Star, Trash2, X } from "lucide-react";
import type {
  CategoryOptionDTO,
  PlanDTO,
  SidebarAccountDTO,
} from "@/lib/types";
import { formatMoney } from "@/domain/formatting";
import { absBigInt } from "@/domain/milliunits";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { useConfirm, useToast } from "@/components/ui/UiFeedbackProvider";
import { apiFetch, ApiError } from "@/lib/client-api";

export function EditAccountModal({
  open,
  onOpenChange,
  plan,
  account,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: PlanDTO;
  account: SidebarAccountDTO;
  onSaved: () => Promise<void>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { confirm, confirmChoice } = useConfirm();
  const { toast } = useToast();

  const [name, setName] = useState(account.name);
  const [note, setNote] = useState(account.note);
  const [starred, setStarred] = useState(account.starred);
  const [workingBalance, setWorkingBalance] = useState<bigint>(
    BigInt(account.workingBalance),
  );
  const [aprInput, setAprInput] = useState(
    account.interestRateBps !== null
      ? (account.interestRateBps / 100).toFixed(2)
      : "",
  );
  const [minPayment, setMinPayment] = useState<bigint>(
    account.minimumPaymentMilliunits
      ? BigInt(account.minimumPaymentMilliunits)
      : 0n,
  );
  const [escrow, setEscrow] = useState<bigint>(
    account.escrowMilliunits ? BigInt(account.escrowMilliunits) : 0n,
  );
  const [pairedCategoryId, setPairedCategoryId] = useState(
    account.pairedCategoryId ?? "",
  );
  const [categories, setCategories] = useState<CategoryOptionDTO[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isLoan = account.accountGroup === "loan";

  useEffect(() => {
    setName(account.name);
    setNote(account.note);
    setStarred(account.starred);
    setWorkingBalance(BigInt(account.workingBalance));
    setAprInput(
      account.interestRateBps !== null
        ? (account.interestRateBps / 100).toFixed(2)
        : "",
    );
    setMinPayment(
      account.minimumPaymentMilliunits
        ? BigInt(account.minimumPaymentMilliunits)
        : 0n,
    );
    setEscrow(account.escrowMilliunits ? BigInt(account.escrowMilliunits) : 0n);
    setPairedCategoryId(account.pairedCategoryId ?? "");
    setError(null);
  }, [account, open]);

  useEffect(() => {
    if (!open || !isLoan) return;
    apiFetch<{ categories: CategoryOptionDTO[] }>(
      `/api/plans/${plan.id}/categories`,
    )
      .then((res) =>
        setCategories(
          res.categories.filter((c) => !c.isRta && !c.isCreditCardPayment),
        ),
      )
      .catch(() => {});
  }, [open, isLoan, plan.id]);

  const balanceChanged = workingBalance !== BigInt(account.workingBalance);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const loanFields = isLoan
        ? {
            interestRateBps: aprInput.trim()
              ? Math.round(Number(aprInput) * 100)
              : null,
            minimumPaymentMilliunits:
              minPayment !== 0n ? absBigInt(minPayment).toString() : null,
            escrowMilliunits:
              escrow !== 0n ? absBigInt(escrow).toString() : null,
            pairedCategoryId: pairedCategoryId || null,
          }
        : {};

      await apiFetch(`/api/plans/${plan.id}/accounts/${account.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name,
          note,
          starred,
          ...loanFields,
          ...(balanceChanged
            ? { workingBalanceMilliunits: workingBalance.toString() }
            : {}),
        }),
      });
      await onSaved();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save account");
    } finally {
      setSaving(false);
    }
  };

  // FR-097: Zero-balance close guard
  const handleToggleClose = async () => {
    const currentBal = BigInt(account.workingBalance);
    let zeroBalanceFirst = false;

    if (!account.closed && currentBal !== 0n) {
      const choice = await confirmChoice({
        title: `Close "${account.name}" with Non-Zero Balance?`,
        description: (
          <>
            This account currently has a working balance of{" "}
            <strong data-money="true">{formatMoney(currentBal, plan)}</strong>.
            Create an automatic zeroing adjustment transaction to bring the
            balance to {formatMoney(0n, plan)} before closing?
          </>
        ),
        confirmLabel: "Zero Balance & Close",
        secondaryAction: {
          label: "Close Without Zeroing",
        },
        cancelLabel: "Cancel",
      });
      if (choice === "cancel") return;
      zeroBalanceFirst = choice === "confirm";
    }

    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/api/plans/${plan.id}/accounts/${account.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          closed: !account.closed,
          ...(zeroBalanceFirst ? { workingBalanceMilliunits: "0" } : {}),
        }),
      });
      await onSaved();
      toast({
        title: account.closed
          ? `Reopened "${account.name}"`
          : `Closed "${account.name}"`,
        tone: "info",
      });
      onOpenChange(false);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to update account",
      );
    } finally {
      setSaving(false);
    }
  };

  // FR-097: Permanent account deletion with Close alternative
  const handleDeleteAccount = async () => {
    const choice = await confirmChoice({
      title: `Permanently Delete "${account.name}"?`,
      description:
        "Deleting an account permanently removes all of its transactions and scheduled items and can affect historical budget reports. To preserve history, close the account instead.",
      confirmLabel: "Delete Permanently",
      tone: "danger",
      secondaryAction: !account.closed
        ? { label: "Close Account Instead" }
        : undefined,
      cancelLabel: "Cancel",
    });

    if (choice === "cancel") return;
    if (choice === "secondary") {
      await handleToggleClose();
      return;
    }

    const finalOk = await confirm({
      title: "Final Confirmation",
      description: `This cannot be undone. Delete "${account.name}" now?`,
      confirmLabel: "Yes, Delete Account",
      tone: "danger",
    });
    if (!finalOk) return;

    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/api/plans/${plan.id}/accounts/${account.id}`, {
        method: "DELETE",
      });
      await onSaved();
      toast({ title: `Deleted account "${account.name}"`, tone: "info" });
      onOpenChange(false);
      if (pathname === `/plans/${plan.id}/accounts/${account.id}`) {
        router.push(`/plans/${plan.id}/accounts`);
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to delete account",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[90vh] w-[94vw] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
          <div className="mb-4 flex items-center justify-between">
            <Dialog.Title className="text-lg font-semibold text-slate-900">
              Edit Account
            </Dialog.Title>
            <Dialog.Close className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
              <X className="h-5 w-5" />
            </Dialog.Close>
          </div>

          {error && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSave} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Account Nickname
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Account Notes
              </label>
              <textarea
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Working Balance
              </label>
              <MoneyInput
                valueMilliunits={workingBalance}
                formatSettings={plan}
                onCommit={setWorkingBalance}
                onLiveChange={setWorkingBalance}
                ariaLabel="Working Balance"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600"
              />
              {balanceChanged && (
                <p className="mt-1 text-xs text-amber-700">
                  A Manual Balance Adjustment transaction will be created
                  automatically for the difference.
                </p>
              )}
            </div>

            {isLoan && (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block font-medium text-slate-700">
                      Interest Rate (% APR)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={aprInput}
                      onChange={(e) => setAprInput(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-700">
                      Min Payment (P&amp;I)
                    </label>
                    <MoneyInput
                      valueMilliunits={minPayment}
                      formatSettings={plan}
                      onCommit={setMinPayment}
                      onLiveChange={setMinPayment}
                      ariaLabel="Minimum Payment"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-700">
                    Monthly Escrow / Fees
                  </label>
                  <MoneyInput
                    valueMilliunits={escrow}
                    formatSettings={plan}
                    onCommit={(v) => setEscrow(absBigInt(v))}
                    onLiveChange={(v) => setEscrow(absBigInt(v))}
                    ariaLabel="Monthly Escrow"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-700">
                    Paired Plan Category
                  </label>
                  <select
                    value={pairedCategoryId}
                    onChange={(e) => setPairedCategoryId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="">— None —</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.groupName}: {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={starred}
                onChange={(e) => setStarred(e.target.checked)}
                className="rounded border-slate-300 text-teal-600"
              />
              <Star className="h-4 w-4 text-amber-500" />
              Pin to Starred Accounts
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleToggleClose}
                  className="rounded-lg border border-amber-200 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-50"
                >
                  {account.closed ? "Reopen" : "Close Account"}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleDeleteAccount}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
              </div>

              <div className="flex gap-2">
                <Dialog.Close asChild>
                  <button
                    type="button"
                    className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                </Dialog.Close>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
                >
                  {saving ? "Saving..." : "Save"}
                </button>
              </div>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
