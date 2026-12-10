"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Check, Copy, KeyRound, Plus, Trash2 } from "lucide-react";
import type { ApiTokenDTO, PlanDTO } from "@/lib/types";
import { apiFetch, ApiError } from "@/lib/client-api";
import { useConfirm } from "@/components/ui/UiFeedbackProvider";

export function ApiTokensPanel({ plans }: { plans: PlanDTO[] }) {
  const { confirm } = useConfirm();
  const [tokens, setTokens] = useState<ApiTokenDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [expiresInDays, setExpiresInDays] = useState<string>("");
  const [creating, setCreating] = useState(false);
  const [newRawToken, setNewRawToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<string>(
    plans[0]?.id ?? "YOUR_PLAN_ID",
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{ tokens: ApiTokenDTO[] }>("/api/tokens");
      setTokens(data.tokens);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const days = expiresInDays ? Number(expiresInDays) : null;
      const res = await apiFetch<{ token: ApiTokenDTO; rawToken: string }>(
        "/api/tokens",
        {
          method: "POST",
          body: JSON.stringify({ name: name.trim(), expiresInDays: days }),
        },
      );
      setNewRawToken(res.rawToken);
      setName("");
      setExpiresInDays("");
      await load();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to create token",
      );
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (tokenId: string) => {
    const ok = await confirm({
      title: "Revoke Personal Access Token?",
      description:
        "Any scripts or integrations using this token will immediately lose API access.",
      confirmLabel: "Revoke Token",
      tone: "danger",
    });
    if (!ok) return;
    await apiFetch(`/api/tokens/${tokenId}`, { method: "DELETE" });
    await load();
  };

  const copyToken = async () => {
    if (!newRawToken) return;
    await navigator.clipboard.writeText(newRawToken);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://envelo.app";

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-5 flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-600">
          <KeyRound className="h-5 w-5" />
        </div>
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Personal Access Tokens &amp; REST API
          </h2>
          <p className="text-xs text-slate-500">
            Authenticate scripts, Apple Shortcuts, or webhooks against{" "}
            <code className="font-mono">/api/v1/*</code>.
          </p>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
          {error}
        </div>
      )}

      {newRawToken && (
        <div className="mb-5 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-xs">
          <div className="mb-1.5 font-bold text-emerald-900">
            Copy your new token now — it won&apos;t be shown again
          </div>
          <div className="flex items-center gap-2">
            <code className="flex-1 overflow-x-auto rounded-lg border border-emerald-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900">
              {newRawToken}
            </code>
            <button
              type="button"
              onClick={copyToken}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" /> Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" /> Copy
                </>
              )}
            </button>
          </div>
        </div>
      )}

      <form
        onSubmit={handleCreate}
        className="mb-6 rounded-xl border border-slate-200 bg-slate-50 p-4"
      >
        <div className="mb-2 text-xs font-semibold text-slate-700">
          Generate New Token
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Apple Shortcut, Monobank Webhook"
            className="min-w-[200px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-teal-600 focus:outline-none"
          />
          <select
            value={expiresInDays}
            onChange={(e) => setExpiresInDays(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            <option value="">No expiration</option>
            <option value="30">30 days</option>
            <option value="90">90 days</option>
            <option value="365">1 year</option>
          </select>
          <button
            type="submit"
            disabled={creating}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            {creating ? "Creating..." : "Create Token"}
          </button>
        </div>
      </form>

      <div className="mb-6">
        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Your Tokens ({tokens.length})
        </h3>
        {loading ? (
          <div className="py-6 text-center text-xs text-slate-400">
            Loading tokens...
          </div>
        ) : tokens.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
            No personal access tokens yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {tokens.map((t) => {
              const isRevoked = Boolean(t.revokedAt);
              return (
                <div
                  key={t.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900">
                        {t.name}
                      </span>
                      <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                        {t.tokenPrefix}...
                      </code>
                      {isRevoked && (
                        <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">
                          Revoked
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-400">
                      Created {new Date(t.createdAt).toLocaleDateString()}
                      {t.lastUsedAt
                        ? ` • Last used ${new Date(t.lastUsedAt).toLocaleDateString()}`
                        : " • Never used"}
                      {t.expiresAt
                        ? ` • Expires ${new Date(t.expiresAt).toLocaleDateString()}`
                        : ""}
                    </div>
                  </div>
                  {!isRevoked && (
                    <button
                      type="button"
                      onClick={() => handleRevoke(t.id)}
                      className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-3 w-3" /> Revoke
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Quick API Reference */}
      <div className="rounded-xl border border-slate-200 bg-slate-900 p-4 text-[11px] text-slate-200">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-teal-300">
            Quick REST API Reference
          </span>
          {plans.length > 0 && (
            <select
              value={selectedPlanId}
              onChange={(e) => setSelectedPlanId(e.target.value)}
              className="rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-100"
            >
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  Plan: {p.name} ({p.id.slice(0, 8)}…)
                </option>
              ))}
            </select>
          )}
        </div>
        <pre className="overflow-x-auto font-mono leading-relaxed text-slate-300">
{`# List accounts & live balances
curl -H "Authorization: Bearer YOUR_TOKEN" \\
  ${origin}/api/v1/plans/${selectedPlanId}/accounts

# Push a transaction (supports idempotent importId)
curl -X POST -H "Authorization: Bearer YOUR_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"accountId":"...","date":"2026-12-10","payeeName":"Coffee","amountMilliunits":"-5500","importId":"ext-123"}' \\
  ${origin}/api/v1/plans/${selectedPlanId}/transactions`}
        </pre>
      </div>
    </section>
  );
}
