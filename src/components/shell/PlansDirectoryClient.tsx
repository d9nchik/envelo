"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Plus,
  Trash2,
  Wallet,
  LogOut,
  ArrowRight,
  UserCog,
  FlaskConical,
  Upload,
} from "lucide-react";
import type { PlanDTO } from "@/lib/types";
import type { AuthUser } from "@/lib/auth/session";
import { CURRENCIES } from "@/domain/currencies";
import {
  currentMonthKey,
  DATE_FORMATS,
  formatDate,
  formatMoney,
  NUMBER_FORMATS,
  type CurrencyPlacement,
  type DateFormatId,
  type NumberFormatId,
} from "@/domain/formatting";
import { apiFetch, ApiError } from "@/lib/client-api";
import {
  getClientDefaultPlanPath,
  getDefaultPlanPath,
  isMobileClient,
} from "@/lib/plan-landing";
import { performClientLogout } from "@/lib/offline/logout";
import { useConfirm } from "@/components/ui/UiFeedbackProvider";
import { ImportRestoreModal } from "./ImportRestoreModal";

export function PlansDirectoryClient({
  user,
  initialPlans,
  initialIsMobile = false,
}: {
  user: AuthUser;
  initialPlans: PlanDTO[];
  initialIsMobile?: boolean;
}) {
  const router = useRouter();
  const { confirm } = useConfirm();
  const [plans, setPlans] = useState<PlanDTO[]>(initialPlans);
  const [isMobile, setIsMobile] = useState(initialIsMobile);
  const [showNew, setShowNew] = useState(initialPlans.length === 0);
  const [name, setName] = useState("");
  const [currencyCode, setCurrencyCode] = useState("USD");
  const [currencyPlacement, setCurrencyPlacement] =
    useState<CurrencyPlacement>("before");
  const [numberFormat, setNumberFormat] = useState<NumberFormatId>("comma_dot");
  const [dateFormat, setDateFormat] = useState<DateFormatId>("MM/DD/YYYY");
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [creatingSample, setCreatingSample] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);

  const curMonth = currentMonthKey();

  useEffect(() => {
    setIsMobile(isMobileClient());
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-width: 1023px)");
    const onChange = () => setIsMobile(isMobileClient());
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setCreating(true);
    try {
      const res = await apiFetch<{ plan: PlanDTO }>("/api/plans", {
        method: "POST",
        body: JSON.stringify({
          name,
          currencyCode,
          currencyPlacement,
          numberFormat,
          dateFormat,
        }),
      });
      router.push(getClientDefaultPlanPath(res.plan.id, curMonth));
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create plan");
    } finally {
      setCreating(false);
    }
  };

  const handleCreateSample = async () => {
    setError(null);
    setCreatingSample(true);
    try {
      const res = await apiFetch<{ plan: PlanDTO }>("/api/plans/sample", {
        method: "POST",
      });
      router.push(getClientDefaultPlanPath(res.plan.id, curMonth));
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not create test plan",
      );
    } finally {
      setCreatingSample(false);
    }
  };

  const handleDelete = async (plan: PlanDTO) => {
    const ok = await confirm({
      title: `Delete "${plan.name}"?`,
      description:
        "All accounts, categories, targets, and transactions in this plan will be permanently deleted. This cannot be undone.",
      confirmLabel: "Delete Plan",
      tone: "danger",
    });
    if (!ok) return;
    setDeletingId(plan.id);
    try {
      await apiFetch(`/api/plans/${plan.id}`, { method: "DELETE" });
      setPlans((prev) => prev.filter((p) => p.id !== plan.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete plan");
    } finally {
      setDeletingId(null);
    }
  };

  const handleLogout = async () => {
    await performClientLogout();
    router.push("/login");
    router.refresh();
  };

  const previewAmount = formatMoney(123456780n, {
    currencyCode,
    currencyPlacement,
    numberFormat,
  });
  const previewDate = formatDate("2026-12-09", dateFormat);

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-600 text-white">
              <Wallet className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">Envelo</h1>
              <p className="text-xs text-slate-500">{user.email}</p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Upload className="h-4 w-4 text-teal-600" />
              <span className="hidden sm:inline">Import / Restore</span>
            </button>
            <button
              type="button"
              onClick={handleCreateSample}
              disabled={creatingSample}
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-sm font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-60"
            >
              <FlaskConical className="h-4 w-4 text-teal-600" />
              <span className="hidden sm:inline">
                {creatingSample ? "Creating..." : "Create Test Plan"}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setShowNew((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-teal-700"
            >
              <Plus className="h-4 w-4" />
              New Plan
            </button>
            <Link
              href="/settings?returnTo=/plans"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              <UserCog className="h-4 w-4 text-teal-600" />
              <span className="hidden sm:inline">Account Settings</span>
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Log Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-8">
        {error && (
          <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {showNew && (
          <section className="mb-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="mb-1 text-base font-semibold text-slate-900">
              Create a New Plan
            </h2>
            <p className="mb-5 text-sm text-slate-500">
              Configure your currency, number, and date formatting. You can change
              these anytime in Plan Settings.
            </p>

            <form onSubmit={handleCreate} className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Plan Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Household Budget"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Currency (ISO 4217)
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
                  <option value="before">Before amount ($123.45)</option>
                  <option value="after">After amount (123.45 $)</option>
                  <option value="hidden">Don&apos;t show (123.45)</option>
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

              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 sm:col-span-2">
                <div className="text-xs text-slate-600">
                  Live preview:{" "}
                  <span className="font-semibold tabular-nums text-slate-900">
                    {previewAmount}
                  </span>{" "}
                  •{" "}
                  <span className="font-semibold tabular-nums text-slate-900">
                    {previewDate}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {plans.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowNew(false)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={creating}
                    className="rounded-lg bg-teal-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
                  >
                    {creating ? "Creating..." : "Create Plan"}
                  </button>
                </div>
              </div>
            </form>
          </section>
        )}

        <section>
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-slate-500">
            Your Plans ({plans.length})
          </h2>

          {plans.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center text-sm text-slate-500">
              No plans yet. Create your first plan above to start zero-based
              budgeting.
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {plans.map((p) => (
                <div
                  key={p.id}
                  className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-teal-300 hover:shadow-md"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-base font-semibold text-slate-900">
                        {p.name}
                      </h3>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                        {p.currencyCode}
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-slate-500">
                      Format:{" "}
                      <span className="tabular-nums font-medium text-slate-700">
                        {formatMoney(1234560n, p)}
                      </span>{" "}
                      • {p.dateFormat}
                    </p>
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3">
                    <Link
                      href={getDefaultPlanPath(p.id, {
                        isMobile,
                        monthKey: curMonth,
                      })}
                      className="inline-flex items-center gap-1 text-sm font-semibold text-teal-700 hover:text-teal-800"
                    >
                      Open Plan
                      <ArrowRight className="h-4 w-4" />
                    </Link>

                    <button
                      type="button"
                      disabled={deletingId === p.id}
                      onClick={() => handleDelete(p)}
                      aria-label={`Delete ${p.name}`}
                      className="rounded-md p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      <ImportRestoreModal
        open={importModalOpen}
        onOpenChange={setImportModalOpen}
        onCreated={(created) => {
          setPlans((prev) => [created, ...prev]);
        }}
      />
    </div>
  );
}
