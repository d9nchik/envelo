"use client";

import React, { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArchiveRestore,
  CheckCircle2,
  FileArchive,
  Upload,
  X,
} from "lucide-react";
import { CURRENCIES } from "@/domain/currencies";
import {
  DATE_FORMATS,
  formatMoney,
  type DateFormatId,
} from "@/domain/formatting";
import { getClientDefaultPlanPath } from "@/lib/plan-landing";
import type { PlanBackupSummary } from "@/domain/plan-backup";
import type {
  YnabFutureTransactionsMode,
  YnabImportPreviewDTO,
} from "@/domain/ynab-import";
import type { AccountGroup, AccountType, PlanDTO } from "@/lib/types";

export type ImportRestoreTab = "backup" | "ynab";

const ACCOUNT_TYPE_CHOICES: Array<{
  label: string;
  group: AccountGroup;
  type: AccountType;
}> = [
  { label: "Checking (Budget)", group: "cash", type: "checking" },
  { label: "Savings (Budget)", group: "cash", type: "savings" },
  { label: "Cash (Budget)", group: "cash", type: "cash" },
  { label: "Credit Card (Budget)", group: "credit", type: "credit_card" },
  { label: "Line of Credit (Budget)", group: "credit", type: "line_of_credit" },
  { label: "Tracking Asset", group: "tracking", type: "asset" },
  { label: "Tracking Liability", group: "tracking", type: "liability" },
];

export function ImportRestoreModal({
  open,
  onOpenChange,
  initialTab = "backup",
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTab?: ImportRestoreTab;
  onCreated?: (plan: PlanDTO) => void;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<ImportRestoreTab>(initialTab);
  const [file, setFile] = useState<File | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Backup restore state (FR-126)
  const [backupSummary, setBackupSummary] = useState<PlanBackupSummary | null>(
    null,
  );
  const [restorePlanName, setRestorePlanName] = useState("");

  // YNAB ZIP import state (FR-116)
  const [ynabPreview, setYnabPreview] = useState<YnabImportPreviewDTO | null>(
    null,
  );
  const [ynabPlanName, setYnabPlanName] = useState("");
  const [ynabCurrency, setYnabCurrency] = useState("USD");
  const [ynabDateFormat, setYnabDateFormat] =
    useState<DateFormatId>("MM/DD/YYYY");
  const [ynabFutureMode, setYnabFutureMode] =
    useState<YnabFutureTransactionsMode>("scheduled");
  const [accountOverrides, setAccountOverrides] = useState<
    Record<string, { accountGroup: AccountGroup; accountType: AccountType }>
  >({});

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setFile(null);
      setError(null);
      setBackupSummary(null);
      setRestorePlanName("");
      setYnabPreview(null);
      setYnabPlanName("");
      setYnabFutureMode("scheduled");
      setAccountOverrides({});
    }
  }, [open, initialTab]);

  const switchTab = (next: ImportRestoreTab) => {
    setTab(next);
    setFile(null);
    setError(null);
    setBackupSummary(null);
    setYnabPreview(null);
    setYnabFutureMode("scheduled");
    setAccountOverrides({});
  };

  const runPreview = async (
    pickedFile: File,
    activeTab: ImportRestoreTab,
    ynabOverrides?: {
      dateFormat?: DateFormatId;
      futureTransactionsMode?: YnabFutureTransactionsMode;
    },
  ) => {
    setLoadingPreview(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", pickedFile);
      form.append("dryRun", "true");
      if (activeTab === "ynab" && ynabOverrides) {
        form.append("options", JSON.stringify(ynabOverrides));
      }

      const url =
        activeTab === "backup"
          ? "/api/plans/restore?dryRun=true"
          : "/api/plans/import-ynab?dryRun=true";

      const res = await fetch(url, {
        method: "POST",
        body: form,
        credentials: "same-origin",
      });
      const json = (await res.json()) as {
        error?: string;
        summary?: PlanBackupSummary;
        preview?: YnabImportPreviewDTO;
      };
      if (!res.ok) {
        throw new Error(json.error || `Preview failed (${res.status})`);
      }

      if (activeTab === "backup" && json.summary) {
        setBackupSummary(json.summary);
        setRestorePlanName(`${json.summary.planName} (Restored)`);
      } else if (activeTab === "ynab" && json.preview) {
        setYnabPreview(json.preview);
        setYnabPlanName(json.preview.planName);
        setYnabCurrency(json.preview.currencyCode);
        setYnabDateFormat(json.preview.dateFormat);
        setYnabFutureMode(json.preview.futureTransactionsMode);
        const initOverrides: Record<
          string,
          { accountGroup: AccountGroup; accountType: AccountType }
        > = {};
        for (const acc of json.preview.accounts) {
          initOverrides[acc.name] = {
            accountGroup: acc.inferredGroup,
            accountType: acc.inferredType,
          };
        }
        setAccountOverrides(initOverrides);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read file");
      setBackupSummary(null);
      setYnabPreview(null);
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0] ?? null;
    setFile(picked);
    if (picked) {
      await runPreview(picked, tab);
    }
  };

  const handleCommit = async () => {
    if (!file) return;
    setCommitting(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("dryRun", "false");

      let url: string;
      if (tab === "backup") {
        url = "/api/plans/restore";
        if (restorePlanName.trim()) {
          form.append("newPlanName", restorePlanName.trim());
        }
      } else {
        url = "/api/plans/import-ynab";
        form.append(
          "options",
          JSON.stringify({
            planName: ynabPlanName.trim() || undefined,
            currencyCode: ynabCurrency,
            dateFormat: ynabDateFormat,
            futureTransactionsMode: ynabFutureMode,
            accountOverrides,
          }),
        );
      }

      const res = await fetch(url, {
        method: "POST",
        body: form,
        credentials: "same-origin",
      });
      const json = (await res.json()) as { error?: string; plan?: PlanDTO };
      if (!res.ok || !json.plan) {
        throw new Error(json.error || `Import failed (${res.status})`);
      }

      onCreated?.(json.plan);
      onOpenChange(false);
      router.push(getClientDefaultPlanPath(json.plan.id));
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to import plan");
    } finally {
      setCommitting(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[90vh] w-full max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
          <div className="mb-4 flex items-center justify-between">
            <Dialog.Title className="text-lg font-semibold text-slate-900">
              Restore Backup or Migrate from YNAB
            </Dialog.Title>
            <Dialog.Close className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
              <X className="h-5 w-5" />
            </Dialog.Close>
          </div>

          {/* Mode Tabs */}
          <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => switchTab("backup")}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 transition ${
                tab === "backup"
                  ? "bg-white text-teal-700 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <ArchiveRestore className="h-4 w-4" />
              Restore Envelo Backup (.json.gz)
            </button>
            <button
              type="button"
              onClick={() => switchTab("ynab")}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 transition ${
                tab === "ynab"
                  ? "bg-white text-teal-700 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <FileArchive className="h-4 w-4" />
              Import YNAB Export (.zip)
            </button>
          </div>

          {error && (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* File Upload Dropzone */}
          <label className="mb-4 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/60 px-4 py-6 text-center transition hover:border-teal-500 hover:bg-teal-50/30">
            <Upload className="mb-2 h-6 w-6 text-teal-600" />
            <span className="text-sm font-semibold text-slate-800">
              {file
                ? file.name
                : tab === "backup"
                  ? "Choose an Envelo backup (.envelo.json.gz or .json)"
                  : "Choose a YNAB Export Plan archive (.zip)"}
            </span>
            <span className="mt-1 text-xs text-slate-500">
              {tab === "backup"
                ? "Restores into a brand-new Plan without overwriting existing plans."
                : "Export from YNAB via Plan Menu → Export Plan (contains *-Plan.csv/.tsv & *-Register.csv/.tsv)."}
            </span>
            <input
              type="file"
              accept={
                tab === "backup"
                  ? ".json,.gz,.envelo.json,.envelo.json.gz,application/json,application/gzip"
                  : ".zip,application/zip"
              }
              onChange={handleFileChange}
              className="hidden"
            />
          </label>

          {loadingPreview && (
            <div className="py-6 text-center text-xs text-slate-500">
              Validating &amp; analyzing archive...
            </div>
          )}

          {/* Backup Dry-Run Preview (FR-126) */}
          {tab === "backup" && backupSummary && !loadingPreview && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>
                  Valid Envelo v{backupSummary.schemaVersion} backup (
                  {backupSummary.currencyCode}
                  {backupSummary.dateRange.minDate
                    ? ` · ${backupSummary.dateRange.minDate} to ${backupSummary.dateRange.maxDate}`
                    : ""}
                  )
                </span>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  New Plan Name
                </label>
                <input
                  type="text"
                  value={restorePlanName}
                  onChange={(e) => setRestorePlanName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs sm:grid-cols-4">
                {[
                  ["Accounts", backupSummary.accountCount],
                  ["Categories", backupSummary.categoryCount],
                  ["Targets", backupSummary.targetCount],
                  ["Assignments", backupSummary.assignmentCount],
                  ["Transactions", backupSummary.transactionCount],
                  ["Splits", backupSummary.subTransactionCount],
                  ["Scheduled", backupSummary.scheduledCount],
                  ["Payees / Rules", `${backupSummary.payeeCount} / ${backupSummary.renamingRuleCount}`],
                ].map(([label, val]) => (
                  <div
                    key={String(label)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
                  >
                    <div className="text-[11px] text-slate-500">{label}</div>
                    <div className="mt-0.5 text-sm font-bold tabular-nums text-slate-900">
                      {val}
                    </div>
                  </div>
                ))}
              </div>

              {backupSummary.warnings.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                  {backupSummary.warnings.map((w, i) => (
                    <div key={i}>• {w}</div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* YNAB ZIP Dry-Run Preview (FR-116) */}
          {tab === "ynab" && ynabPreview && !loadingPreview && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>
                  Ready to import {ynabPreview.transactionCount} posted
                  transactions ({ynabPreview.splitCount} splits,{" "}
                  {ynabPreview.transferPairCount} paired transfers)
                  {ynabPreview.scheduledCount > 0
                    ? `, ${ynabPreview.scheduledCount} scheduled (future)`
                    : ""}
                  , and {ynabPreview.assignmentCount} monthly assignments
                  {ynabPreview.dateRange.minDate
                    ? ` (${ynabPreview.dateRange.minDate} – ${ynabPreview.dateRange.maxDate})`
                    : ""}
                  .
                </span>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    New Plan Name
                  </label>
                  <input
                    type="text"
                    value={ynabPlanName}
                    onChange={(e) => setYnabPlanName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Currency
                  </label>
                  <select
                    value={ynabCurrency}
                    onChange={(e) => setYnabCurrency(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} ({c.symbol})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    CSV/TSV Date Format
                  </label>
                  <select
                    value={ynabDateFormat}
                    onChange={(e) => {
                      const nextFmt = e.target.value as DateFormatId;
                      setYnabDateFormat(nextFmt);
                      if (file) {
                        void runPreview(file, "ynab", {
                          dateFormat: nextFmt,
                          futureTransactionsMode: ynabFutureMode,
                        });
                      }
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                  >
                    {DATE_FORMATS.map((df) => (
                      <option key={df} value={df}>
                        {df}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Future / Scheduled Rows (after {ynabPreview.exportAsOfDate})
                  </label>
                  <select
                    value={ynabFutureMode}
                    onChange={(e) => {
                      const nextMode = e.target.value as YnabFutureTransactionsMode;
                      setYnabFutureMode(nextMode);
                      if (file) {
                        void runPreview(file, "ynab", {
                          dateFormat: ynabDateFormat,
                          futureTransactionsMode: nextMode,
                        });
                      }
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                  >
                    <option value="scheduled">
                      Import as Scheduled Transactions (Recommended)
                    </option>
                    <option value="skip">Skip future rows</option>
                    <option value="regular">Import as Regular Transactions</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
                {[
                  ["Accounts", ynabPreview.accounts.length],
                  [
                    "Categories",
                    `${ynabPreview.categoryCount}${ynabPreview.hiddenCategoryCount > 0 ? ` (+${ynabPreview.hiddenCategoryCount} hidden)` : ""}`,
                  ],
                  ["Scheduled", ynabPreview.scheduledCount],
                  ["Assignments", ynabPreview.assignmentCount],
                  ["Payees", ynabPreview.payeeCount],
                ].map(([label, val]) => (
                  <div
                    key={String(label)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
                  >
                    <div className="text-[11px] text-slate-500">{label}</div>
                    <div className="mt-0.5 text-sm font-bold tabular-nums text-slate-900">
                      {val}
                    </div>
                  </div>
                ))}
              </div>

              {ynabPreview.accounts.length > 0 && (
                <div>
                  <div className="mb-1.5 text-xs font-semibold text-slate-700">
                    Review Inferred Account Types
                  </div>
                  <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-slate-50 text-[11px] text-slate-500">
                        <tr className="border-b border-slate-200">
                          <th className="px-3 py-1.5">Account</th>
                          <th className="px-3 py-1.5 text-right">Rows</th>
                          <th className="px-3 py-1.5 text-right">Balance</th>
                          <th className="px-3 py-1.5">Account Type</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {ynabPreview.accounts.map((acc) => {
                          const ov = accountOverrides[acc.name] ?? {
                            accountGroup: acc.inferredGroup,
                            accountType: acc.inferredType,
                          };
                          const selVal = `${ov.accountGroup}:${ov.accountType}`;
                          return (
                            <tr key={acc.name}>
                              <td className="px-3 py-1.5 font-medium text-slate-900">
                                {acc.name}
                              </td>
                              <td className="px-3 py-1.5 text-right tabular-nums text-slate-500">
                                {acc.transactionCount}
                              </td>
                              <td className="px-3 py-1.5 text-right tabular-nums font-medium text-slate-700">
                                {formatMoney(BigInt(acc.netBalanceMilliunits), {
                                  currencyCode: ynabCurrency,
                                  currencyPlacement:
                                    ynabPreview.currencyPlacement,
                                  numberFormat: ynabPreview.numberFormat,
                                })}
                              </td>
                              <td className="px-3 py-1.5">
                                <select
                                  value={selVal}
                                  onChange={(e) => {
                                    const [grp, typ] = e.target.value.split(
                                      ":",
                                    ) as [AccountGroup, AccountType];
                                    setAccountOverrides((prev) => ({
                                      ...prev,
                                      [acc.name]: {
                                        accountGroup: grp,
                                        accountType: typ,
                                      },
                                    }));
                                  }}
                                  className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs focus:border-teal-600 focus:outline-none"
                                >
                                  {ACCOUNT_TYPE_CHOICES.map((ch) => (
                                    <option
                                      key={`${ch.group}:${ch.type}`}
                                      value={`${ch.group}:${ch.type}`}
                                    >
                                      {ch.label}
                                    </option>
                                  ))}
                                </select>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {ynabPreview.warnings.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                  {ynabPreview.warnings.map((w, i) => (
                    <div key={i}>• {w}</div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Footer Buttons */}
          <div className="mt-6 flex justify-end gap-2 border-t border-slate-100 pt-4">
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
            </Dialog.Close>
            <button
              type="button"
              disabled={
                committing ||
                loadingPreview ||
                (tab === "backup" ? !backupSummary : !ynabPreview)
              }
              onClick={handleCommit}
              className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              {committing
                ? tab === "backup"
                  ? "Restoring..."
                  : "Importing..."
                : tab === "backup"
                  ? "Restore into New Plan"
                  : "Create Plan from YNAB"}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
