"use client";

import React, { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { CheckCircle2, FileUp, Link2, SkipForward, Upload, X } from "lucide-react";
import type { PlanDTO, SidebarAccountDTO } from "@/lib/types";
import { formatDate, formatMoney } from "@/domain/formatting";
import type { CsvMapping } from "@/domain/import-parsers";
import type { ImportPreviewResult } from "@/server/services/import.service";
import { apiFetch, ApiError } from "@/lib/client-api";

export function FileImportModal({
  open,
  onOpenChange,
  plan,
  accounts,
  defaultAccountId,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: PlanDTO;
  accounts: SidebarAccountDTO[];
  defaultAccountId: string;
  onImported: () => Promise<void>;
}) {
  const [accountId, setAccountId] = useState(defaultAccountId);
  const [fileName, setFileName] = useState("");
  const [fileContent, setFileContent] = useState("");
  const [preview, setPreview] = useState<ImportPreviewResult | null>(null);
  const [mapping, setMapping] = useState<CsvMapping | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // FR-140: Sync defaultAccountId and reset dirty import state on close
  useEffect(() => {
    setAccountId(defaultAccountId);
    if (!open) {
      setFileName("");
      setFileContent("");
      setPreview(null);
      setMapping(undefined);
      setError(null);
      setLoading(false);
      setCommitting(false);
    }
  }, [open, defaultAccountId]);

  const amountMode: "single" | "dual" =
    mapping &&
    (mapping.outflowCol !== undefined || mapping.inflowCol !== undefined)
      ? "dual"
      : "single";

  const runPreview = async (
    fName: string,
    content: string,
    targetAccId: string,
    csvMap?: CsvMapping,
  ) => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ preview: ImportPreviewResult }>(
        `/api/plans/${plan.id}/import`,
        {
          method: "POST",
          body: JSON.stringify({
            action: "preview",
            accountId: targetAccId,
            fileName: fName,
            content,
            ...(csvMap ? { csvMapping: csvMap } : {}),
          }),
        },
      );
      setPreview(res.preview);
      if (res.preview.csvMapping) {
        setMapping(res.preview.csvMapping);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to parse file");
    } finally {
      setLoading(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const text = await file.text();
    setFileName(file.name);
    setFileContent(text);
    const targetAcc = accountId || accounts[0]?.id || "";
    if (!targetAcc) {
      setError("Create an account before importing transactions.");
      return;
    }
    setAccountId(targetAcc);
    await runPreview(file.name, text, targetAcc);
  };

  const updateCsvMapping = async (next: CsvMapping) => {
    setMapping(next);
    await runPreview(fileName, fileContent, accountId, next);
  };

  const switchAmountMode = async (mode: "single" | "dual") => {
    if (!mapping || !preview?.csvHeaders) return;
    if (mode === "single") {
      const fallbackAmount =
        mapping.amountCol ??
        mapping.outflowCol ??
        mapping.inflowCol ??
        Math.min(2, Math.max(0, preview.csvHeaders.length - 1));
      await updateCsvMapping({
        ...mapping,
        amountCol: fallbackAmount,
        outflowCol: undefined,
        inflowCol: undefined,
      });
    } else {
      const fallbackOut =
        mapping.outflowCol ??
        mapping.amountCol ??
        Math.min(2, Math.max(0, preview.csvHeaders.length - 1));
      const fallbackIn =
        mapping.inflowCol ??
        (fallbackOut + 1 < preview.csvHeaders.length
          ? fallbackOut + 1
          : undefined);
      await updateCsvMapping({
        ...mapping,
        amountCol: undefined,
        outflowCol: fallbackOut,
        inflowCol: fallbackIn,
      });
    }
  };

  const handleCommit = async () => {
    if (!preview) return;
    setCommitting(true);
    setError(null);
    try {
      await apiFetch(`/api/plans/${plan.id}/import`, {
        method: "POST",
        body: JSON.stringify({
          action: "commit",
          accountId,
          items: preview.items.map((i) => ({
            date: i.date,
            resolvedPayeeId: i.resolvedPayeeId,
            resolvedPayeeName: i.resolvedPayeeName,
            categoryId: i.categoryId,
            memo: i.memo,
            amountMilliunits: i.amountMilliunits,
            importId: i.importId,
            cleared: i.cleared,
            status: i.status,
            matchedTransactionId: i.matchedTransactionId,
          })),
        }),
      });
      await onImported();
      setPreview(null);
      setFileName("");
      setFileContent("");
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Import commit failed");
    } finally {
      setCommitting(false);
    }
  };

  const renderColumnSelect = (
    label: string,
    key: keyof Omit<CsvMapping, "hasHeader">,
    allowNone = true,
  ) => {
    if (!mapping || !preview?.csvHeaders) return null;
    return (
      <div key={key}>
        <label className="mb-0.5 block text-[10px] font-semibold uppercase text-slate-500">
          {label}
        </label>
        <select
          value={mapping[key] ?? -1}
          onChange={async (e) => {
            const v = Number(e.target.value);
            const next: CsvMapping = {
              ...mapping,
              [key]: v >= 0 ? v : undefined,
            };
            await updateCsvMapping(next);
          }}
          className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
        >
          {allowNone && <option value={-1}>— None —</option>}
          {preview.csvHeaders.map((h, idx) => (
            <option key={idx} value={idx}>
              {h || `Column ${idx + 1}`}
            </option>
          ))}
        </select>
      </div>
    );
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[85vh] w-full max-w-3xl -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
            <div>
              <Dialog.Title className="flex items-center gap-2 text-lg font-semibold text-slate-900">
                <FileUp className="h-5 w-5 text-teal-600" />
                File Import (OFX, QFX, CSV, QIF)
              </Dialog.Title>
              <p className="text-xs text-slate-500">
                Automatically skips duplicates, applies Payee Renaming Rules,
                and matches manual transactions within ±10 days.
              </p>
            </div>
            <Dialog.Close className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
              <X className="h-5 w-5" />
            </Dialog.Close>
          </div>

          {error && (
            <div className="border-b border-red-200 bg-red-50 px-6 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-6">
            <div className="mb-4 flex flex-wrap items-end gap-4">
              <div className="w-60">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Target Account
                </label>
                <select
                  value={accountId}
                  onChange={async (e) => {
                    const nextAcc = e.target.value;
                    setAccountId(nextAcc);
                    if (fileContent && fileName) {
                      await runPreview(fileName, fileContent, nextAcc, mapping);
                    }
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  {accounts
                    .filter((a) => !a.closed)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                </select>
              </div>

              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700">
                <Upload className="h-4 w-4" />
                {fileName ? `Change File (${fileName})` : "Choose File"}
                <input
                  type="file"
                  accept=".ofx,.qfx,.csv,.qif,text/csv"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>
            </div>

            {/* CSV Column Mapping Controls (FR-104) */}
            {preview?.format === "csv" && preview.csvHeaders && mapping && (
              <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <span className="font-semibold text-slate-700">
                      CSV Column Mapping
                    </span>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-600">
                      <input
                        type="checkbox"
                        checked={mapping.hasHeader}
                        onChange={async (e) =>
                          updateCsvMapping({
                            ...mapping,
                            hasHeader: e.target.checked,
                          })
                        }
                      />
                      First row is header
                    </label>
                  </div>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => switchAmountMode("single")}
                      className={`rounded-md px-2 py-0.5 font-semibold transition ${
                        amountMode === "single"
                          ? "bg-teal-600 text-white"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      Single Amount
                    </button>
                    <button
                      type="button"
                      onClick={() => switchAmountMode("dual")}
                      className={`rounded-md px-2 py-0.5 font-semibold transition ${
                        amountMode === "dual"
                          ? "bg-teal-600 text-white"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      Outflow / Inflow
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                  {renderColumnSelect("Date", "dateCol", false)}
                  {renderColumnSelect("Payee", "payeeCol", false)}
                  {renderColumnSelect("Memo", "memoCol", true)}
                  {amountMode === "single" ? (
                    renderColumnSelect("Amount", "amountCol", true)
                  ) : (
                    <>
                      {renderColumnSelect("Outflow", "outflowCol", true)}
                      {renderColumnSelect("Inflow", "inflowCol", true)}
                    </>
                  )}
                  {renderColumnSelect("Category", "categoryCol", true)}
                  {renderColumnSelect("Cleared", "clearedCol", true)}
                </div>
              </div>
            )}

            {loading ? (
              <div className="py-12 text-center text-sm text-slate-400">
                Parsing statement...
              </div>
            ) : !preview ? (
              <div className="rounded-xl border border-dashed border-slate-300 py-14 text-center text-xs text-slate-500">
                Choose a bank statement file (<code>.ofx</code>, <code>.qfx</code>,{" "}
                <code>.csv</code>, or <code>.qif</code>) to preview transactions
                before importing.
              </div>
            ) : (
              <div>
                <div className="mb-3 flex flex-wrap gap-3 text-xs">
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 font-semibold text-emerald-800">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {preview.counts.newCount} New
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-3 py-1 font-semibold text-blue-800">
                    <Link2 className="h-3.5 w-3.5" />
                    {preview.counts.matchedCount} Matched
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 font-semibold text-slate-600">
                    <SkipForward className="h-3.5 w-3.5" />
                    {preview.counts.duplicateCount} Duplicates Skipped
                  </span>
                </div>

                <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Payee</th>
                        <th className="px-3 py-2">Category</th>
                        <th className="px-3 py-2 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {preview.items.map((item) => {
                        const amt = BigInt(item.amountMilliunits);
                        return (
                          <tr
                            key={item.index}
                            className={
                              item.status === "duplicate" ? "opacity-50" : ""
                            }
                          >
                            <td className="px-3 py-2">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                                  item.status === "new"
                                    ? "bg-emerald-100 text-emerald-800"
                                    : item.status === "matched"
                                      ? "bg-blue-100 text-blue-800"
                                      : "bg-slate-200 text-slate-600"
                                }`}
                              >
                                {item.status}
                              </span>
                            </td>
                            <td className="px-3 py-2 tabular-nums">
                              {formatDate(item.date, plan.dateFormat)}
                            </td>
                            <td className="px-3 py-2 font-medium text-slate-900">
                              {item.resolvedPayeeName || "—"}
                            </td>
                            <td className="px-3 py-2 text-slate-600">
                              {item.categoryName ?? "—"}
                            </td>
                            <td
                              className={`px-3 py-2 text-right font-semibold tabular-nums ${
                                amt >= 0n ? "text-emerald-700" : "text-slate-900"
                              }`}
                            >
                              {formatMoney(amt, plan)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 px-6 py-3">
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
            </Dialog.Close>
            <button
              type="button"
              disabled={
                !preview ||
                committing ||
                preview.counts.newCount + preview.counts.matchedCount === 0
              }
              onClick={handleCommit}
              className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              {committing
                ? "Importing..."
                : `Import ${
                    preview
                      ? preview.counts.newCount + preview.counts.matchedCount
                      : 0
                  } Transactions`}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
