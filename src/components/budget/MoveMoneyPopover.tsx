"use client";

import React, { useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import type {
  CategoryBudgetRowDTO,
  CategoryGroupBudgetDTO,
  PlanDTO,
} from "@/lib/types";
import { formatMoney } from "@/domain/formatting";
import { absBigInt } from "@/domain/milliunits";
import { MoneyInput } from "@/components/ui/MoneyInput";

export function MoveMoneyPopover({
  category,
  groups,
  readyToAssign,
  plan,
  onMove,
  children,
}: {
  category: CategoryBudgetRowDTO;
  groups: CategoryGroupBudgetDTO[];
  readyToAssign: bigint;
  plan: PlanDTO;
  onMove: (params: {
    sourceCategoryId: string | null;
    targetCategoryId: string | null;
    amountMilliunits: bigint;
  }) => Promise<void>;
  children: React.ReactNode;
}) {
  const available = BigInt(category.available);
  const isCoverMode = available < 0n;
  const defaultAmount = isCoverMode ? absBigInt(available) : available;

  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState<bigint>(defaultAmount);
  const [counterparty, setCounterparty] = useState<string>("__rta__");
  const [submitting, setSubmitting] = useState(false);

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      setAmount(isCoverMode ? absBigInt(available) : available);
      setCounterparty("__rta__");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (amount <= 0n) return;
    setSubmitting(true);
    try {
      const otherId = counterparty === "__rta__" ? null : counterparty;
      if (isCoverMode) {
        // Cover overspending: move FROM counterparty TO this category
        await onMove({
          sourceCategoryId: otherId,
          targetCategoryId: category.id,
          amountMilliunits: amount,
        });
      } else {
        // Move money: move FROM this category TO counterparty
        await onMove({
          sourceCategoryId: category.id,
          targetCategoryId: otherId,
          amountMilliunits: amount,
        });
      }
      setOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Popover.Root open={open} onOpenChange={handleOpenChange}>
      <Popover.Trigger asChild>{children}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          sideOffset={6}
          align="end"
          className="z-50 w-72 rounded-xl border border-slate-200 bg-white p-4 shadow-xl"
        >
          <h4 className="mb-1 text-sm font-semibold text-slate-900">
            {isCoverMode ? "Cover Overspending" : "Move Money"}
          </h4>
          <p className="mb-3 text-xs text-slate-500">
            {isCoverMode
              ? `Cover ${formatMoney(absBigInt(available), plan)} overspent in ${category.name}.`
              : `Move available money from ${category.name}.`}
          </p>

          <form onSubmit={handleSubmit} className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                {isCoverMode ? "Amount to cover" : "Move"}
              </label>
              <MoneyInput
                valueMilliunits={amount}
                formatSettings={plan}
                onCommit={setAmount}
                onLiveChange={setAmount}
                autoFocus
                ariaLabel="Move Amount"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm focus:border-teal-600"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                {isCoverMode ? "Cover with" : "To"}
              </label>
              <select
                value={counterparty}
                onChange={(e) => setCounterparty(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-teal-600 focus:outline-none"
              >
                <option value="__rta__">
                  Ready to Assign ({formatMoney(readyToAssign, plan)})
                </option>
                {groups.map((g) => {
                  const eligible = g.categories.filter(
                    (c) =>
                      c.id !== category.id &&
                      (!isCoverMode || BigInt(c.available) > 0n),
                  );
                  if (eligible.length === 0) return null;
                  return (
                    <optgroup key={g.id} label={g.name}>
                      {eligible.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({formatMoney(BigInt(c.available), plan)})
                        </option>
                      ))}
                    </optgroup>
                  );
                })}
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || amount <= 0n}
                className="rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
              >
                {submitting ? "Moving..." : "OK"}
              </button>
            </div>
          </form>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
