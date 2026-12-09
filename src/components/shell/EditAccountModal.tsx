"use client";

import React, { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Star, X } from "lucide-react";
import type { PlanDTO, SidebarAccountDTO } from "@/lib/types";
import { MoneyInput } from "@/components/ui/MoneyInput";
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
  const [name, setName] = useState(account.name);
  const [note, setNote] = useState(account.note);
  const [starred, setStarred] = useState(account.starred);
  const [workingBalance, setWorkingBalance] = useState<bigint>(
    BigInt(account.workingBalance),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setName(account.name);
    setNote(account.note);
    setStarred(account.starred);
    setWorkingBalance(BigInt(account.workingBalance));
    setError(null);
  }, [account]);

  const balanceChanged = workingBalance !== BigInt(account.workingBalance);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/api/plans/${plan.id}/accounts/${account.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name,
          note,
          starred,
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

  const handleToggleClose = async () => {
    setSaving(true);
    try {
      await apiFetch(`/api/plans/${plan.id}/accounts/${account.id}`, {
        method: "PATCH",
        body: JSON.stringify({ closed: !account.closed }),
      });
      await onSaved();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update account");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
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

            <div className="flex items-center justify-between border-t border-slate-100 pt-4">
              <button
                type="button"
                disabled={saving}
                onClick={handleToggleClose}
                className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
              >
                {account.closed ? "Reopen Account" : "Close Account"}
              </button>

              <div className="flex gap-2">
                <Dialog.Close asChild>
                  <button
                    type="button"
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                </Dialog.Close>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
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
