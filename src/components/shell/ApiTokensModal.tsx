"use client";

import React, { useCallback, useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, Copy, KeyRound, Plus, Trash2, X } from "lucide-react";
import type { ApiTokenDTO, PlanDTO } from "@/lib/types";
import { apiFetch, ApiError } from "@/lib/client-api";

export function ApiTokensModal({
  open,
  onOpenChange,
  plan,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: PlanDTO;
}) {
  const [tokens, setTokens] = useState<ApiTokenDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [name, setName] = useState("");
  const [expiresInDays, setExpiresInDays] = useState<string>("");
  const [creating, setCreating] = useState(false);
  const [newRawToken, setNewRawToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    if (open) {
      setNewRawToken(null);
      setError(null);
      void load();
    }
  }, [open, load]);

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
      setError(err instanceof ApiError ? err.message : "Failed to create token");
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (tokenId: string) => {
    if (!window.confirm("Revoke this Personal Access Token?")) return;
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
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[88vh] w-[95vw] max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-teal-600" />
              <div>
                <Dialog.Title className="text-base font-bold text-slate-900">
                  Personal Access Tokens &amp; REST API
                </Dialog.Title>
                <p className="text-xs text-slate-500">
                  Authenticate scripts, Apple Shortcuts, or webhooks against{" "}
                  <code className="font-mono">/api/v1/*</code>
                </p>
              </div>
            </div>
            <Dialog.Close className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>

          {error && (
            <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          {newRawToken && (
            <div className="mb-4 rounded-xl border border-emerald-300 bg-emerald-50 p-3.5 text-xs">
              <div className="mb-1 font-bold text-emerald-900">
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
            className="mb-5 rounded-xl border border-slate-200 bg-slate-50 p-3.5"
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
                className="min-w-[180px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
              <select
                value={expiresInDays}
                onChange={(e) => setExpiresInDays(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">No expiration</option>
                <option value="30">30 days</option>
                <option value="90">90 days</option>
                <option value="365">1 year</option>
              </select>
              <button
                type="submit"
                disabled={creating}
                className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                {creating ? "Creating..." : "Create Token"}
              </button>
            </div>
          </form>

          <div className="mb-5">
            <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Your Tokens
            </h4>
            {loading ? (
              <div className="py-4 text-center text-xs text-slate-400">
                Loading tokens...
              </div>
            ) : tokens.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 py-5 text-center text-xs text-slate-400">
                No personal access tokens yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {tokens.map((t) => {
                  const isRevoked = Boolean(t.revokedAt);
                  return (
                    <div
                      key={t.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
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
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-red-600 hover:bg-red-50"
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

          {/* Built-in Quick API Reference */}
          <div className="rounded-xl border border-slate-200 bg-slate-900 p-4 text-[11px] text-slate-200">
            <div className="mb-2 font-semibold text-teal-300">
              Quick REST API Reference (Plan ID: {plan.id})
            </div>
            <pre className="overflow-x-auto font-mono leading-relaxed text-slate-300">
{`# List accounts & live balances
curl -H "Authorization: Bearer YOUR_TOKEN" \\
  ${origin}/api/v1/plans/${plan.id}/accounts

# Push a transaction (supports idempotent importId)
curl -X POST -H "Authorization: Bearer YOUR_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"accountId":"...","date":"2026-12-10","payeeName":"Coffee","amountMilliunits":"-5500","importId":"ext-123"}' \\
  ${origin}/api/v1/plans/${plan.id}/transactions`}
            </pre>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
