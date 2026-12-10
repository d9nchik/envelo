"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ShieldAlert, UserCheck, Wallet } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { currentMonthKey } from "@/domain/formatting";

export default function InviteRedeemPage() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const token = params.token;

  const [loading, setLoading] = useState(true);
  const [invite, setInvite] = useState<{
    email: string;
    displayName: string;
    isAdmin: boolean;
  } | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{
      invite: { email: string; displayName: string; isAdmin: boolean };
    }>(`/api/auth/invite/${encodeURIComponent(token)}`)
      .then((res) => {
        setInvite(res.invite);
        setDisplayName(res.invite.displayName || "");
      })
      .catch(() => setInvite(null))
      .finally(() => setLoading(false));
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch<{ defaultPlanId?: string | null }>(
        `/api/auth/invite/${encodeURIComponent(token)}`,
        {
          method: "POST",
          body: JSON.stringify({ displayName, password }),
        },
      );
      if (res.defaultPlanId) {
        router.push(`/plans/${res.defaultPlanId}/budget/${currentMonthKey()}`);
      } else {
        router.push("/plans");
      }
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to accept invitation",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-white p-8 shadow-2xl">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-600 text-white shadow-sm">
            <Wallet className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              Envelo
            </h1>
            <p className="text-xs text-slate-500">Account Invitation</p>
          </div>
        </div>

        {loading ? (
          <div className="py-8 text-center text-sm text-slate-400">
            Validating invitation link...
          </div>
        ) : !invite ? (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
              <div>
                <div className="font-semibold">Invalid or expired invite</div>
                <p className="mt-1">
                  This one-time invitation link has already been used or has
                  expired. Ask your administrator for a fresh link.
                </p>
              </div>
            </div>
            <Link
              href="/login"
              className="block w-full rounded-lg bg-slate-900 py-2.5 text-center text-sm font-semibold text-white hover:bg-slate-800"
            >
              Back to Sign In
            </Link>
          </div>
        ) : (
          <>
            <div className="mb-4 flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-xs text-teal-900">
              <UserCheck className="h-4 w-4 shrink-0 text-teal-600" />
              <span>
                You&apos;ve been invited as <strong>{invite.email}</strong>
                {invite.isAdmin ? " (Administrator)" : ""}.
              </span>
            </div>

            <h2 className="mb-1 text-lg font-semibold text-slate-900">
              Set up your account
            </h2>
            <p className="mb-5 text-sm text-slate-500">
              Choose your name and password (you can add a Passkey right after
              signing in).
            </p>

            {error && (
              <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Name
                </label>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Your name"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Password (min. 8 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-teal-600 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
              >
                {submitting ? "Creating account..." : "Complete Setup"}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
