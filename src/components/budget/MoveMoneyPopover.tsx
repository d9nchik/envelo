"use client";

import React, { useMemo, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import type {
  CategoryBudgetRowDTO,
  CategoryGroupBudgetDTO,
  CategoryOptionDTO,
  PlanDTO,
} from "@/lib/types";
import { formatMoney } from "@/domain/formatting";
import { absBigInt } from "@/domain/milliunits";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { CategoryCombobox } from "@/components/register/CategoryCombobox";

const EMPTY_CATEGORIES: CategoryOptionDTO[] = [];

function buildMoveComboboxCategories(
  groups: CategoryGroupBudgetDTO[],
  allCategories: CategoryOptionDTO[] | undefined,
  excludeCategoryId: string,
  isCoverMode: boolean,
): CategoryOptionDTO[] {
  if (allCategories) {
    const out: CategoryOptionDTO[] = [];
    for (const c of allCategories) {
      if (c.id === excludeCategoryId) continue;
      if (isCoverMode && BigInt(c.availableMilliunits ?? "0") <= 0n) continue;
      out.push(c);
    }
    return out;
  }

  const out: CategoryOptionDTO[] = [];
  for (const g of groups) {
    for (const c of g.categories) {
      if (c.id === excludeCategoryId) continue;
      if (isCoverMode && BigInt(c.available) <= 0n) continue;
      out.push({
        id: c.id,
        groupId: g.id,
        groupName: g.name,
        name: c.name,
        isRta: false,
        isCreditCardPayment: c.isCreditCardPayment,
        hidden: c.hidden,
        availableMilliunits: c.available,
        cashOverspentMilliunits: c.cashOverspent,
        creditOverspentMilliunits: c.creditOverspent,
      });
    }
  }
  return out;
}

export const MoveMoneyPopover = React.memo(function MoveMoneyPopover({
  category,
  groups,
  allCategories,
  readyToAssign,
  plan,
  onMove,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  children,
}: {
  category: CategoryBudgetRowDTO;
  groups: CategoryGroupBudgetDTO[];
  allCategories?: CategoryOptionDTO[];
  readyToAssign: bigint;
  plan: PlanDTO;
  onMove: (params: {
    sourceCategoryId: string | null;
    targetCategoryId: string | null;
    amountMilliunits: bigint;
  }) => Promise<void>;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: React.ReactNode;
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = (next: boolean) => {
    if (controlledOnOpenChange) controlledOnOpenChange(next);
    else setInternalOpen(next);
  };

  const available = BigInt(category.available);
  const isCoverMode = available < 0n;
  const deficit = isCoverMode ? absBigInt(available) : 0n;

  const [amount, setAmount] = useState<bigint>(() =>
    isCoverMode ? deficit : available,
  );
  const [counterparty, setCounterparty] = useState<string>("__rta__");
  const [submitting, setSubmitting] = useState(false);

  // Only compute combobox options while the popover is actually open — avoids O(C^2) work across rows
  const comboboxCategories = useMemo<CategoryOptionDTO[]>(() => {
    if (!open) return EMPTY_CATEGORIES;
    return buildMoveComboboxCategories(
      groups,
      allCategories,
      category.id,
      isCoverMode,
    );
  }, [open, groups, allCategories, category.id, isCoverMode]);

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      setAmount(isCoverMode ? absBigInt(available) : available);
      if (isCoverMode && readyToAssign <= 0n) {
        const candidates = buildMoveComboboxCategories(
          groups,
          allCategories,
          category.id,
          true,
        );
        // FR-135: Default Cover Overspending to a funded category when RTA <= 0
        const funded = candidates.filter(
          (c) => BigInt(c.availableMilliunits ?? "0") > 0n,
        );
        const canCoverFully = funded.find(
          (c) => BigInt(c.availableMilliunits ?? "0") >= deficit,
        );
        const highestFunded = [...funded].sort((a, b) => {
          const aa = BigInt(a.availableMilliunits ?? "0");
          const ba = BigInt(b.availableMilliunits ?? "0");
          return ba > aa ? 1 : ba < aa ? -1 : 0;
        })[0];
        setCounterparty(canCoverFully?.id ?? highestFunded?.id ?? "__rta__");
      } else {
        setCounterparty("__rta__");
      }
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
      {open && (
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
                <CategoryCombobox
                  plan={plan}
                  categories={comboboxCategories}
                  value={counterparty}
                  onChange={(val) => setCounterparty(val || "__rta__")}
                  allowClear={false}
                  includeCreditCardPayments={true}
                  rtaOption={{
                    value: "__rta__",
                    label: "Ready to Assign",
                    availableMilliunits: readyToAssign.toString(),
                  }}
                  placeholder={
                    isCoverMode ? "Choose source..." : "Choose destination..."
                  }
                  ariaLabel={isCoverMode ? "Cover with" : "Move to"}
                />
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
      )}
    </Popover.Root>
  );
});
