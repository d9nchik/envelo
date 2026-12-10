"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import * as Dialog from "@radix-ui/react-dialog";
import { ExternalLink, X } from "lucide-react";
import type { PlanDTO } from "@/lib/types";
import { formatDate, formatMoney, formatMonthLong } from "@/domain/formatting";
import { apiFetch } from "@/lib/client-api";

interface ActivityTx {
  id: string;
  transactionId?: string;
  accountId: string;
  accountName: string;
  date: string;
  payeeName: string;
  categoryName?: string | null;
  memo: string;
  amountMilliunits: string;
  section?: "spending" | "payment";
}

export function ActivityModal({
  open,
  onOpenChange,
  plan,
  monthKey,
  title,
  categoryId,
  groupId,
  uncategorized = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: PlanDTO;
  monthKey: string;
  title: string;
  categoryId?: string;
  groupId?: string;
  uncategorized?: boolean;
}) {
  const [rows, setRows] = useState<ActivityTx[]>([]);
  const [isCreditCardPayment, setIsCreditCardPayment] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    const params = new URLSearchParams();
    if (uncategorized) params.set("uncategorized", "true");
    if (categoryId) params.set("categoryId", categoryId);
    if (groupId) params.set("groupId", groupId);

    apiFetch<{ transactions: ActivityTx[]; isCreditCardPayment?: boolean }>(
      `/api/plans/${plan.id}/budget/${monthKey}/activity?${params.toString()}`,
    )
      .then((res) => {
        if (active) {
          setRows(res.transactions);
          setIsCreditCardPayment(Boolean(res.isCreditCardPayment));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, plan.id, monthKey, categoryId, groupId, uncategorized]);

  const total = rows.reduce((acc, r) => acc + BigInt(r.amountMilliunits), 0n);
  const spendingRows = rows.filter((r) => r.section === "spending");
  const paymentRows = rows.filter((r) => r.section === "payment");
  const spendingTotal = spendingRows.reduce(
    (acc, r) => acc + BigInt(r.amountMilliunits),
    0n,
  );
  const paymentTotal = paymentRows.reduce(
    (acc, r) => acc + BigInt(r.amountMilliunits),
    0n,
  );

  const renderRows = (list: ActivityTx[], showCategoryCol: boolean) =>
    list.map((r) => {
      const amt = BigInt(r.amountMilliunits);
      return (
        <tr key={r.id} className="hover:bg-slate-50">
          <td className="px-3 py-2 font-medium text-slate-700">
            <Link
              href={`/plans/${plan.id}/accounts/${r.accountId}`}
              onClick={() => onOpenChange(false)}
              title="Open in Register"
              className="inline-flex items-center gap-1 text-teal-700 hover:underline"
            >
              <span>{r.accountName}</span>
              <ExternalLink className="h-3 w-3 shrink-0 opacity-70" />
            </Link>
          </td>
          <td className="px-3 py-2 tabular-nums text-slate-600">
            {formatDate(r.date, plan.dateFormat)}
          </td>
          <td className="px-3 py-2 text-slate-900">
            {r.payeeName || "—"}
          </td>
          {showCategoryCol && (
            <td className="px-3 py-2 text-slate-600">
              {r.categoryName || "—"}
            </td>
          )}
          <td className="max-w-[180px] truncate px-3 py-2 text-slate-500">
            {r.memo || "—"}
          </td>
          <td
            data-money="true"
            className={`px-3 py-2 text-right font-semibold tabular-nums ${
              amt < 0n ? "text-slate-900" : "text-emerald-700"
            }`}
          >
            {formatMoney(amt, plan)}
          </td>
        </tr>
      );
    });

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-[94vw] max-w-3xl -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <Dialog.Title className="text-base font-semibold text-slate-900">
                Activity — {title}
              </Dialog.Title>
              <p className="text-xs text-slate-500">
                {formatMonthLong(monthKey)}
                {isCreditCardPayment
                  ? " · Click any account name to open in register"
                  : ""}
              </p>
            </div>
            <Dialog.Close className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
              <X className="h-5 w-5" />
            </Dialog.Close>
          </div>

          <div className="max-h-[60vh] overflow-y-auto rounded-xl border border-slate-200">
            {loading ? (
              <div className="px-3 py-10 text-center text-xs text-slate-400">
                Loading transactions...
              </div>
            ) : rows.length === 0 ? (
              <div className="px-3 py-10 text-center text-xs text-slate-400">
                No activity transactions in this month.
              </div>
            ) : isCreditCardPayment ? (
              <div className="divide-y divide-slate-200">
                <div>
                  <div className="flex items-center justify-between bg-slate-50 px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    <span>Budgeted Credit Spending ({spendingRows.length})</span>
                    <span
                      data-money="true"
                      className="tabular-nums text-emerald-700"
                    >
                      {formatMoney(spendingTotal, plan)}
                    </span>
                  </div>
                  {spendingRows.length === 0 ? (
                    <div className="px-3 py-4 text-center text-xs text-slate-400">
                      No categorized credit card spending in this month.
                    </div>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-100 bg-white text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        <tr>
                          <th className="px-3 py-2">Account</th>
                          <th className="px-3 py-2">Date</th>
                          <th className="px-3 py-2">Payee</th>
                          <th className="px-3 py-2">Category</th>
                          <th className="px-3 py-2">Memo</th>
                          <th className="px-3 py-2 text-right">To Payment</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {renderRows(spendingRows, true)}
                      </tbody>
                    </table>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between bg-slate-50 px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    <span>Payments &amp; Returns ({paymentRows.length})</span>
                    <span
                      data-money="true"
                      className="tabular-nums text-slate-900"
                    >
                      {formatMoney(paymentTotal, plan)}
                    </span>
                  </div>
                  {paymentRows.length === 0 ? (
                    <div className="px-3 py-4 text-center text-xs text-slate-400">
                      No card payments or returns in this month.
                    </div>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-100 bg-white text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        <tr>
                          <th className="px-3 py-2">Account</th>
                          <th className="px-3 py-2">Date</th>
                          <th className="px-3 py-2">Payee</th>
                          <th className="px-3 py-2">Memo</th>
                          <th className="px-3 py-2 text-right">Impact</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {renderRows(paymentRows, false)}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5">Account</th>
                    <th className="px-3 py-2.5">Date</th>
                    <th className="px-3 py-2.5">Payee</th>
                    <th className="px-3 py-2.5">Memo</th>
                    <th className="px-3 py-2.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {renderRows(rows, false)}
                </tbody>
              </table>
            )}
          </div>

          <div className="mt-4 flex items-center justify-between text-sm">
            <span className="text-slate-500">
              {rows.length} {rows.length === 1 ? "transaction" : "transactions"}
            </span>
            <span className="font-semibold tabular-nums text-slate-900">
              Total:{" "}
              <span data-money="true">{formatMoney(total, plan)}</span>
            </span>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
