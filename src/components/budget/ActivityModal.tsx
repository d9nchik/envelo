"use client";

import React, { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { PlanDTO } from "@/lib/types";
import { formatDate, formatMoney, formatMonthLong } from "@/domain/formatting";
import { apiFetch } from "@/lib/client-api";

interface ActivityTx {
  id: string;
  accountId: string;
  accountName: string;
  date: string;
  payeeName: string;
  memo: string;
  amountMilliunits: string;
}

export function ActivityModal({
  open,
  onOpenChange,
  plan,
  monthKey,
  title,
  categoryId,
  groupId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: PlanDTO;
  monthKey: string;
  title: string;
  categoryId?: string;
  groupId?: string;
}) {
  const [rows, setRows] = useState<ActivityTx[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    const params = new URLSearchParams();
    if (categoryId) params.set("categoryId", categoryId);
    if (groupId) params.set("groupId", groupId);

    apiFetch<{ transactions: ActivityTx[] }>(
      `/api/plans/${plan.id}/budget/${monthKey}/activity?${params.toString()}`,
    )
      .then((res) => {
        if (active) setRows(res.transactions);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, plan.id, monthKey, categoryId, groupId]);

  const total = rows.reduce((acc, r) => acc + BigInt(r.amountMilliunits), 0n);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-full max-w-2xl -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <Dialog.Title className="text-base font-semibold text-slate-900">
                Activity — {title}
              </Dialog.Title>
              <p className="text-xs text-slate-500">
                {formatMonthLong(monthKey)}
              </p>
            </div>
            <Dialog.Close className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
              <X className="h-5 w-5" />
            </Dialog.Close>
          </div>

          <div className="max-h-96 overflow-y-auto rounded-xl border border-slate-200">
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
                {loading ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-3 py-8 text-center text-slate-400"
                    >
                      Loading transactions...
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-3 py-8 text-center text-slate-400"
                    >
                      No activity transactions in this month.
                    </td>
                  </tr>
                ) : (
                  rows.map((r) => {
                    const amt = BigInt(r.amountMilliunits);
                    return (
                      <tr key={r.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-medium text-slate-700">
                          {r.accountName}
                        </td>
                        <td className="px-3 py-2 tabular-nums text-slate-600">
                          {formatDate(r.date, plan.dateFormat)}
                        </td>
                        <td className="px-3 py-2 text-slate-900">
                          {r.payeeName || "—"}
                        </td>
                        <td className="max-w-[180px] truncate px-3 py-2 text-slate-500">
                          {r.memo || "—"}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-semibold tabular-nums ${
                            amt < 0n ? "text-slate-900" : "text-emerald-700"
                          }`}
                        >
                          {formatMoney(amt, plan)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex items-center justify-between text-sm">
            <span className="text-slate-500">
              {rows.length} {rows.length === 1 ? "transaction" : "transactions"}
            </span>
            <span className="font-semibold tabular-nums text-slate-900">
              Total: {formatMoney(total, plan)}
            </span>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
