"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Wallet } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { TurnstileWidget } from "@/components/auth/TurnstileWidget";

function ResetPasswordInner() {
  const searchParams = useSearchParams();
  const initialToken = searchParams.get("token") ?? "";
  const [token, setToken] = useState(initialToken);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiFetch<{ turnstileSiteKey?: string | null }>(
      "/api/auth/registration-status",
    )
      .then((res) => setTurnstileSiteKey(res.turnstileSiteKey ?? null))
      .catch(() => {});
  }, []);

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ message: string; devToken?: string }>(
        "/api/auth/reset-password",
        {
          method: "POST",
          body: JSON.stringify({
            email,
            ...(turnstileToken ? { turnstileToken } : {}),
          }),
        },
      );
      setMessage(res.message);
      if (res.devToken) {
        setToken(res.devToken);
      }
      setTurnstileReset((v) => v + 1);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Request failed");
      setTurnstileReset((v) => v + 1);
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setSubmitting(true);
    try {
      await apiFetch("/api/auth/reset-password", {
        method: "PUT",
        body: JSON.stringify({ token, password }),
      });
      setMessage("Password updated. You can now sign in with your new password.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Reset failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-white p-8 shadow-2xl">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-600 text-white">
            <Wallet className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Reset Password</h1>
            <p className="text-xs text-slate-500">Envelo Account Recovery</p>
          </div>
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </div>
        )}
        {message && (
          <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
            {message}
          </div>
        )}

        {!token ? (
          <form onSubmit={handleRequest} className="space-y-4">
            <div>
              <label
                htmlFor="reset-email"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Account Email
              </label>
              <input
                id="reset-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                placeholder="you@example.com"
              />
            </div>
            <TurnstileWidget
              siteKey={turnstileSiteKey}
              resetSignal={turnstileReset}
              onToken={setTurnstileToken}
            />
            <button
              type="submit"
              disabled={submitting || Boolean(turnstileSiteKey && !turnstileToken)}
              className="w-full rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
            >
              {submitting ? "Sending..." : "Request Reset Token"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleConfirm} className="space-y-4">
            <div>
              <label
                htmlFor="new-password"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                New Password (min. 8 characters)
              </label>
              <input
                id="new-password"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
            >
              {submitting ? "Updating..." : "Set New Password"}
            </button>
          </form>
        )}

        <p className="mt-6 text-center text-sm text-slate-600">
          <Link href="/login" className="font-semibold text-teal-700 hover:underline">
            Back to Sign In
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-slate-950" />}>
      <ResetPasswordInner />
    </Suspense>
  );
}
