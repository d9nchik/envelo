"use client";

import React, { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Archive, Download, Upload, X } from "lucide-react";
import type { PlanDTO } from "@/lib/types";
import { CURRENCIES } from "@/domain/currencies";
import {
  DATE_FORMATS,
  formatDate,
  formatMoney,
  NUMBER_FORMATS,
  type CurrencyPlacement,
  type DateFormatId,
  type NumberFormatId,
} from "@/domain/formatting";
import { apiFetch, ApiError } from "@/lib/client-api";
import { ImportRestoreModal, type ImportRestoreTab } from "./ImportRestoreModal";

export function PlanSettingsModal({
  open,
  onOpenChange,
  plan,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: PlanDTO;
  onSaved: (updated: PlanDTO) => void;
}) {
  const [name, setName] = useState(plan.name);
  const [currencyCode, setCurrencyCode] = useState(plan.currencyCode);
  const [currencyPlacement, setCurrencyPlacement] = useState<CurrencyPlacement>(
    plan.currencyPlacement,
  );
  const [numberFormat, setNumberFormat] = useState<NumberFormatId>(
    plan.numberFormat,
  );
  const [dateFormat, setDateFormat] = useState<DateFormatId>(plan.dateFormat);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importModalTab, setImportModalTab] = useState<ImportRestoreTab>("backup");

  useEffect(() => {
    if (open) {
      setName(plan.name);
      setCurrencyCode(plan.currencyCode);
      setCurrencyPlacement(plan.currencyPlacement);
      setNumberFormat(plan.numberFormat);
      setDateFormat(plan.dateFormat);
      setError(null);
    }
  }, [open, plan]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await apiFetch<{ plan: PlanDTO }>(`/api/plans/${plan.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name,
          currencyCode,
          currencyPlacement,
          numberFormat,
          dateFormat,
        }),
      });
      onSaved(res.plan);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-full max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
          <div className="mb-4 flex items-center justify-between">
            <Dialog.Title className="text-lg font-semibold text-slate-900">
              Plan Settings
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

          <form onSubmit={handleSave} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Plan Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Currency
                </label>
                <select
                  value={currencyCode}
                  onChange={(e) => setCurrencyCode(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                >
                  {CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} — {c.name} ({c.symbol})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Currency Placement
                </label>
                <select
                  value={currencyPlacement}
                  onChange={(e) =>
                    setCurrencyPlacement(e.target.value as CurrencyPlacement)
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                >
                  <option value="before">Before amount</option>
                  <option value="after">After amount</option>
                  <option value="hidden">Don&apos;t show</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Number Format
                </label>
                <select
                  value={numberFormat}
                  onChange={(e) =>
                    setNumberFormat(e.target.value as NumberFormatId)
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                >
                  {NUMBER_FORMATS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Date Format
                </label>
                <select
                  value={dateFormat}
                  onChange={(e) => setDateFormat(e.target.value as DateFormatId)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                >
                  {DATE_FORMATS.map((df) => (
                    <option key={df} value={df}>
                      {df}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
              Preview:{" "}
              <span className="font-semibold tabular-nums text-slate-900">
                {formatMoney(123456780n, {
                  currencyCode,
                  currencyPlacement,
                  numberFormat,
                })}
              </span>{" "}
              •{" "}
              <span className="font-semibold tabular-nums text-slate-900">
                {formatDate("2026-12-09", dateFormat)}
              </span>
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
                disabled={saving}
                className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
              >
                {saving ? "Applying..." : "Apply Settings"}
              </button>
            </div>
          </form>

          {/* Lossless Backup & YNAB Migration (FR-126, FR-116) */}
          <div className="mt-5 border-t border-slate-200 pt-4">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
              Backup &amp; Migration
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={`/api/plans/${plan.id}/backup`}
                download
                className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 transition hover:bg-teal-100"
              >
                <Download className="h-3.5 w-3.5 text-teal-600" />
                Full Backup (.envelo.json.gz)
              </a>
              <button
                type="button"
                onClick={() => {
                  setImportModalTab("backup");
                  onOpenChange(false);
                  setImportModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                <Upload className="h-3.5 w-3.5 text-slate-500" />
                Restore Backup
              </button>
              <button
                type="button"
                onClick={() => {
                  setImportModalTab("ynab");
                  onOpenChange(false);
                  setImportModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                <Archive className="h-3.5 w-3.5 text-slate-500" />
                Import YNAB ZIP
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
      </Dialog.Root>

      <ImportRestoreModal
        open={importModalOpen}
        onOpenChange={setImportModalOpen}
        initialTab={importModalTab}
      />
    </>
  );
}
