"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import { Sparkles, X } from "lucide-react";
import type { PlanDTO } from "@/lib/types";
import { currentMonthKey } from "@/domain/formatting";
import { apiFetch, ApiError } from "@/lib/client-api";

export function FreshStartModal({
  open,
  onOpenChange,
  plan,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: PlanDTO;
}) {
  const router = useRouter();
  const [newPlanName, setNewPlanName] = useState(plan.name);
  const [stopImports, setStopImports] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setNewPlanName(plan.name);
      setStopImports(true);
      setError(null);
    }
  }, [open, plan.name]);

  const handleContinue = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch<{ plan: PlanDTO }>(
        `/api/plans/${plan.id}/fresh-start`,
        {
          method: "POST",
          body: JSON.stringify({ newPlanName: newPlanName.trim() }),
        },
      );
      onOpenChange(false);
      router.push(`/plans/${res.plan.id}/budget/${currentMonthKey()}`);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not create Fresh Start",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-full max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
          <div className="mb-3 flex items-center justify-between">
            <Dialog.Title className="flex items-center gap-2 text-lg font-semibold text-slate-900">
              <Sparkles className="h-5 w-5 text-teal-600" />
              Make a Fresh Start
            </Dialog.Title>
            <Dialog.Close className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
              <X className="h-5 w-5" />
            </Dialog.Close>
          </div>

          <p className="mb-4 text-sm text-slate-600">
            An archived copy of <strong>{plan.name}</strong> (with all historical
            transactions and balances) will be saved safely in{" "}
            <strong>View All Plans</strong>. Your fresh plan starts clean on
            today&apos;s date while preserving:
          </p>

          <ul className="mb-4 list-disc space-y-1 pl-5 text-xs text-slate-600">
            <li>All Category Groups, Categories, Notes, and Targets (Assigned reset to 0.00)</li>
            <li>All Accounts (starting balance reset to 0.00)</li>
            <li>All Payees, Renaming Rules, Custom Flags, Focused Views, and Scheduled Transactions</li>
          </ul>

          {error && (
            <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleContinue} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                New Plan Name
              </label>
              <input
                type="text"
                required
                value={newPlanName}
                onChange={(e) => setNewPlanName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={stopImports}
                onChange={(e) => setStopImports(e.target.checked)}
              />
              Stop importing transactions in my archived plan
            </label>

            <div className="flex justify-end gap-2 pt-2">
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
                disabled={submitting}
                className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
              >
                {submitting ? "Creating Fresh Start..." : "Continue"}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
