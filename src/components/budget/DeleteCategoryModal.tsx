"use client";

import React, { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, X } from "lucide-react";
import type {
  CategoryBudgetRowDTO,
  CategoryGroupBudgetDTO,
  PlanDTO,
} from "@/lib/types";
import { formatMoney } from "@/domain/formatting";

export function DeleteCategoryModal({
  open,
  onOpenChange,
  plan,
  category,
  group = null,
  groups,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: PlanDTO;
  category: CategoryBudgetRowDTO | null;
  group?: CategoryGroupBudgetDTO | null;
  groups: CategoryGroupBudgetDTO[];
  onConfirm: (reassignCategoryId: string) => Promise<void>;
}) {
  const [destination, setDestination] = useState<string>("rta");
  const [busy, setBusy] = useState(false);

  const targetKey = group ? `group:${group.id}` : category ? `cat:${category.id}` : "";

  useEffect(() => {
    if (open) {
      setDestination("rta");
    }
  }, [open, targetKey]);

  if (!category && !group) return null;

  const isGroup = Boolean(group);
  const targetName = group ? group.name : category!.name;
  const avail = group ? BigInt(group.available) : BigInt(category!.available);
  const excludedIds = new Set(
    group ? group.categories.map((c) => c.id) : [category!.id],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onConfirm(destination);
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-[92vw] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <Dialog.Title className="text-base font-semibold text-slate-900">
                Delete {isGroup ? "Group " : ""}&ldquo;{targetName}&rdquo;
              </Dialog.Title>
            </div>
            <Dialog.Close className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>

          <p className="mb-4 text-xs leading-relaxed text-slate-600">
            {isGroup
              ? `This category group (${group!.categories.length} ${group!.categories.length === 1 ? "category" : "categories"}) has historical transactions, scheduled transactions, or assigned funds (combined available: `
              : "This category has historical transactions, scheduled transactions, or assigned funds (current available: "}
            <strong data-money="true" className="tabular-nums text-slate-900">
              {formatMoney(avail, plan)}
            </strong>
            ). Choose where to move them before deleting.
          </p>

          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Reassign Transactions &amp; Remaining Balance To
              </label>
              <select
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              >
                <option value="rta">
                  Inflow: Ready to Assign (Return balance to RTA)
                </option>
                {groups
                  .filter((g) => !g.isSystem && (!group || g.id !== group.id))
                  .map((g) => {
                    const eligible = g.categories.filter(
                      (c) => !excludedIds.has(c.id) && !c.isCreditCardPayment,
                    );
                    if (eligible.length === 0) return null;
                    return (
                      <optgroup key={g.id} label={g.name}>
                        {eligible.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </optgroup>
                    );
                  })}
              </select>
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
                disabled={busy}
                className="rounded-lg bg-rose-600 px-4 py-2 font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {busy ? "Deleting..." : "Reassign & Delete"}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
