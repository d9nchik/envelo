"use client";

import React, { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { AccountType, PlanDTO } from "@/lib/types";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { apiFetch, ApiError } from "@/lib/client-api";

const GROUPED_TYPES: Array<{
  label: string;
  options: Array<{ value: AccountType; label: string }>;
}> = [
  {
    label: "Cash (On Budget)",
    options: [
      { value: "checking", label: "Checking" },
      { value: "savings", label: "Savings" },
      { value: "cash", label: "Cash" },
    ],
  },
  {
    label: "Credit (On Budget)",
    options: [
      { value: "credit_card", label: "Credit Card" },
      { value: "line_of_credit", label: "Line of Credit" },
    ],
  },
  {
    label: "Mortgages & Loans (Off Budget)",
    options: [
      { value: "mortgage", label: "Mortgage" },
      { value: "auto_loan", label: "Auto Loan" },
      { value: "student_loan", label: "Student Loan" },
      { value: "personal_loan", label: "Personal Loan" },
      { value: "medical_debt", label: "Medical Debt" },
      { value: "other_debt", label: "Other Debt" },
    ],
  },
  {
    label: "Tracking (Off Budget)",
    options: [
      { value: "asset", label: "Asset (e.g. Investment)" },
      { value: "liability", label: "Liability" },
    ],
  },
];

export function AddAccountModal({
  open,
  onOpenChange,
  plan,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: PlanDTO;
  onCreated: () => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [accountType, setAccountType] = useState<AccountType>("checking");
  const [balance, setBalance] = useState<bigint>(0n);
  const [note, setNote] = useState("");
  const [interestRatePct, setInterestRatePct] = useState("");
  const [minPayment, setMinPayment] = useState<bigint>(0n);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isLoan = [
    "mortgage",
    "auto_loan",
    "student_loan",
    "personal_loan",
    "medical_debt",
    "other_debt",
  ].includes(accountType);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const interestRateBps =
        isLoan && interestRatePct.trim()
          ? Math.round(Number(interestRatePct) * 100)
          : null;

      await apiFetch(`/api/plans/${plan.id}/accounts`, {
        method: "POST",
        body: JSON.stringify({
          name,
          accountType,
          startingBalanceMilliunits: balance.toString(),
          note,
          interestRateBps,
          minimumPaymentMilliunits:
            isLoan && minPayment !== 0n ? minPayment.toString() : null,
        }),
      });
      await onCreated();
      setName("");
      setAccountType("checking");
      setBalance(0n);
      setNote("");
      setInterestRatePct("");
      setMinPayment(0n);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not add account");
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
            <Dialog.Title className="text-lg font-semibold text-slate-900">
              Add Unlinked Account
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

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Account Nickname
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Main Checking, Chase Visa"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Account Type
              </label>
              <select
                value={accountType}
                onChange={(e) => setAccountType(e.target.value as AccountType)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              >
                {GROUPED_TYPES.map((g) => (
                  <optgroup key={g.label} label={g.label}>
                    {g.options.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Current Balance{" "}
                <span className="font-normal text-slate-400">
                  (use negative for credit card / loan debt, e.g. -300)
                </span>
              </label>
              <MoneyInput
                valueMilliunits={balance}
                formatSettings={plan}
                onCommit={setBalance}
                ariaLabel="Current Balance"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600"
              />
            </div>

            {isLoan && (
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Interest Rate (% APR)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={interestRatePct}
                    onChange={(e) => setInterestRatePct(e.target.value)}
                    placeholder="6.50"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Minimum Payment
                  </label>
                  <MoneyInput
                    valueMilliunits={minPayment}
                    formatSettings={plan}
                    onCommit={setMinPayment}
                    ariaLabel="Minimum Payment"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Account Notes (optional)
              </label>
              <textarea
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>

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
                {submitting ? "Adding..." : "Add Account"}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
