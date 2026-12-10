"use client";

import React, { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { PlusCircle, X } from "lucide-react";
import type {
  CategoryOptionDTO,
  PayeeOptionDTO,
  PlanDTO,
  SidebarAccountDTO,
} from "@/lib/types";
import { todayIsoDate } from "@/domain/formatting";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { apiFetch, ApiError } from "@/lib/client-api";

export function QuickAddTransactionModal({
  open,
  onOpenChange,
  plan,
  accounts,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: PlanDTO;
  accounts: SidebarAccountDTO[];
  onCreated: () => Promise<void>;
}) {
  const openAccounts = accounts.filter((a) => !a.closed);
  const [flow, setFlow] = useState<"outflow" | "inflow">("outflow");
  const [accountId, setAccountId] = useState(openAccounts[0]?.id ?? "");
  const [amountMilli, setAmountMilli] = useState<bigint>(0n);
  const [payeeName, setPayeeName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [date, setDate] = useState(todayIsoDate());
  const [memo, setMemo] = useState("");
  const [cleared, setCleared] = useState<"uncleared" | "cleared">("cleared");
  const [categories, setCategories] = useState<CategoryOptionDTO[]>([]);
  const [payees, setPayees] = useState<PayeeOptionDTO[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setAmountMilli(0n);
    setPayeeName("");
    setMemo("");
    setDate(todayIsoDate());
    if (!accountId && openAccounts[0]) setAccountId(openAccounts[0].id);

    Promise.all([
      apiFetch<{ categories: CategoryOptionDTO[] }>(
        `/api/plans/${plan.id}/categories`,
      ),
      apiFetch<{ payees: PayeeOptionDTO[] }>(`/api/plans/${plan.id}/payees`),
    ])
      .then(([cRes, pRes]) => {
        setCategories(cRes.categories);
        setPayees(pRes.payees);
      })
      .catch(() => {});
  }, [open, plan.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accountId || amountMilli <= 0n) return;
    setSaving(true);
    setError(null);
    try {
      const signed = flow === "outflow" ? -amountMilli : amountMilli;
      const matchedPayee = payees.find(
        (p) => p.name.toLowerCase() === payeeName.trim().toLowerCase(),
      );
      await apiFetch(`/api/plans/${plan.id}/transactions`, {
        method: "POST",
        body: JSON.stringify({
          accountId,
          date,
          payeeId: matchedPayee?.id ?? null,
          payeeName: matchedPayee ? null : payeeName.trim() || null,
          categoryId: categoryId || null,
          memo: memo.trim(),
          amountMilliunits: signed.toString(),
          cleared,
        }),
      });
      await onCreated();
      onOpenChange(false);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to save transaction",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[90vh] w-[94vw] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <PlusCircle className="h-5 w-5 text-teal-600" />
              <Dialog.Title className="text-base font-bold text-slate-900">
                Add Transaction
              </Dialog.Title>
            </div>
            <Dialog.Close className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>

          {error && (
            <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          {openAccounts.length === 0 ? (
            <div className="py-6 text-center text-sm text-slate-500">
              Add an account first before entering transactions.
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3.5 text-sm">
              {/* Outflow / Inflow Toggle */}
              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setFlow("outflow")}
                  className={`rounded-lg py-2 transition ${
                    flow === "outflow"
                      ? "bg-rose-600 text-white shadow-xs"
                      : "text-slate-600"
                  }`}
                >
                  − Outflow
                </button>
                <button
                  type="button"
                  onClick={() => setFlow("inflow")}
                  className={`rounded-lg py-2 transition ${
                    flow === "inflow"
                      ? "bg-emerald-600 text-white shadow-xs"
                      : "text-slate-600"
                  }`}
                >
                  + Inflow
                </button>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Amount
                </label>
                <MoneyInput
                  formatSettings={plan}
                  valueMilliunits={amountMilli}
                  onCommit={setAmountMilli}
                  onLiveChange={setAmountMilli}
                  placeholder="0.00"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-right text-lg font-bold tabular-nums"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Payee
                </label>
                <input
                  type="text"
                  list="quick-add-payees"
                  value={payeeName}
                  onChange={(e) => {
                    setPayeeName(e.target.value);
                    const found = payees.find(
                      (p) =>
                        p.name.toLowerCase() === e.target.value.toLowerCase(),
                    );
                    if (found?.autoCategoryId && !categoryId) {
                      setCategoryId(found.autoCategoryId);
                    }
                  }}
                  placeholder="Coffee Shop, Groceries..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <datalist id="quick-add-payees">
                  {payees.map((p) => (
                    <option key={p.id} value={p.name} />
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Account
                  </label>
                  <select
                    value={accountId}
                    onChange={(e) => setAccountId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium"
                  >
                    {openAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Date
                  </label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Category
                </label>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
                >
                  <option value="">Uncategorized</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.groupName ? `${c.groupName}: ` : ""}
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Memo
                </label>
                <input
                  type="text"
                  value={memo}
                  onChange={(e) => setMemo(e.target.value)}
                  placeholder="Optional note"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={cleared === "cleared"}
                  onChange={(e) =>
                    setCleared(e.target.checked ? "cleared" : "uncleared")
                  }
                />
                Mark as Cleared
              </label>

              <button
                type="submit"
                disabled={saving || amountMilli <= 0n}
                className="w-full rounded-xl bg-teal-600 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-teal-700 disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save Transaction"}
              </button>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
