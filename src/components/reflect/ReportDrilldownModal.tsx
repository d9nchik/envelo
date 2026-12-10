"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import * as Dialog from "@radix-ui/react-dialog";
import { ExternalLink, X } from "lucide-react";
import type { PlanDTO } from "@/lib/types";
import { apiFetch } from "@/lib/client-api";
import { formatDate, formatMoney } from "@/domain/formatting";

export interface ReportDrilldownRequest {
  title: string;
  subtitle?: string;
  startDate?: string;
  endDate?: string;
  allDates?: boolean;
  accountIds?: string[];
  categoryIds?: string[];
  filterCategoryId?: string;
  filterGroupId?: string;
  filterPayeeId?: string;
  kind: "expense" | "income" | "all";
  /** Optional friendly name for building a register search link */
  registerSearchTerm?: string;
}

interface DrilldownRowDTO {
  transactionId: string;
  accountId: string;
  accountName: string;
  date: string;
  payeeName: string | null;
  categoryName: string | null;
  memo: string;
  amountMilliunits: string;
}

interface DrilldownResponseDTO {
  startDate: string;
  endDate: string;
  totalMilliunits: string;
  rows: DrilldownRowDTO[];
}

export function ReportDrilldownModal({
  plan,
  request,
  onClose,
}: {
  plan: PlanDTO;
  request: ReportDrilldownRequest | null;
  onClose: () => void;
}) {
  const [data, setData] = useState<DrilldownResponseDTO | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!request) {
      setData(null);
      return;
    }
    let active = true;
    setLoading(true);
    const params = new URLSearchParams();
    params.set("type", "drilldown");
    params.set("kind", request.kind);
    if (request.allDates) {
      params.set("allDates", "true");
    } else {
      if (request.startDate) params.set("startDate", request.startDate);
      if (request.endDate) params.set("endDate", request.endDate);
    }
    if (request.accountIds && request.accountIds.length > 0) {
      params.set("accountIds", request.accountIds.join(","));
    }
    if (request.categoryIds && request.categoryIds.length > 0) {
      params.set("categoryIds", request.categoryIds.join(","));
    }
    if (request.filterCategoryId) {
      params.set("filterCategoryId", request.filterCategoryId);
    }
    if (request.filterGroupId) {
      params.set("filterGroupId", request.filterGroupId);
    }
    if (request.filterPayeeId) {
      params.set("filterPayeeId", request.filterPayeeId);
    }

    apiFetch<{ drilldown: DrilldownResponseDTO }>(
      `/api/plans/${plan.id}/reports?${params.toString()}`,
    )
      .then((res) => {
        if (active) setData(res.drilldown);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [plan.id, request]);

  const registerHref = (() => {
    if (!request) return `/plans/${plan.id}/accounts`;
    const qp = new URLSearchParams();
    if (request.registerSearchTerm) {
      qp.set("search", request.registerSearchTerm);
    }
    const sd = data?.startDate ?? request.startDate;
    const ed = data?.endDate ?? request.endDate;
    if (sd) qp.set("from", sd);
    if (ed) qp.set("to", ed);
    const qs = qp.toString();
    return `/plans/${plan.id}/accounts${qs ? `?${qs}` : ""}`;
  })();

  const totalBig = data ? BigInt(data.totalMilliunits) : 0n;

  return (
    <Dialog.Root
      open={Boolean(request)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[82vh] w-[95vw] max-w-4xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
            <div className="min-w-0">
              <Dialog.Title className="truncate text-base font-bold text-slate-900">
                {request?.title ?? "Transactions"}
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-xs text-slate-500">
                {request?.subtitle
                  ? `${request.subtitle} • `
                  : ""}
                {data
                  ? `${formatDate(data.startDate, plan.dateFormat)} – ${formatDate(data.endDate, plan.dateFormat)} • ${data.rows.length} transaction${data.rows.length === 1 ? "" : "s"}`
                  : "Loading matching transactions..."}
              </Dialog.Description>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Link
                href={registerHref}
                onClick={onClose}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open in Register
              </Link>
              <Dialog.Close className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                <X className="h-4 w-4" />
              </Dialog.Close>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto">
            {loading ? (
              <div className="py-12 text-center text-sm text-slate-400">
                Loading transactions...
              </div>
            ) : !data || data.rows.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-400">
                No matching transactions in this range.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Account</th>
                    <th className="px-3 py-2.5">Date</th>
                    <th className="px-3 py-2.5">Payee</th>
                    <th className="px-3 py-2.5">Category</th>
                    <th className="px-3 py-2.5">Memo</th>
                    <th className="px-4 py-2.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.rows.map((row, idx) => {
                    const amt = BigInt(row.amountMilliunits);
                    return (
                      <tr
                        key={`${row.transactionId}-${idx}`}
                        className="hover:bg-slate-50"
                      >
                        <td className="px-4 py-2 font-medium text-slate-800">
                          <Link
                            href={`/plans/${plan.id}/accounts/${row.accountId}`}
                            onClick={onClose}
                            className="hover:text-teal-700 hover:underline"
                          >
                            {row.accountName}
                          </Link>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 tabular-nums text-slate-600">
                          {formatDate(row.date, plan.dateFormat)}
                        </td>
                        <td className="px-3 py-2 font-medium text-slate-900">
                          {row.payeeName ?? "—"}
                        </td>
                        <td className="px-3 py-2 text-slate-700">
                          {row.categoryName ?? "—"}
                        </td>
                        <td className="max-w-[200px] truncate px-3 py-2 text-slate-500">
                          {row.memo || "—"}
                        </td>
                        <td
                          data-money="true"
                          className={`whitespace-nowrap px-4 py-2 text-right font-semibold tabular-nums ${
                            amt > 0n
                              ? "text-emerald-700"
                              : amt < 0n
                                ? "text-slate-900"
                                : "text-slate-400"
                          }`}
                        >
                          {formatMoney(amt, plan)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs">
            <span className="font-semibold text-slate-600">
              {data ? `${data.rows.length} matching item${data.rows.length === 1 ? "" : "s"}` : ""}
            </span>
            <div className="flex items-center gap-2">
              <span className="text-slate-500">Net Total:</span>
              <span
                data-money="true"
                className={`text-sm font-bold tabular-nums ${
                  totalBig > 0n
                    ? "text-emerald-700"
                    : totalBig < 0n
                      ? "text-slate-900"
                      : "text-slate-500"
                }`}
              >
                {formatMoney(totalBig, plan)}
              </span>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
