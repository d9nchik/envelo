"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Lock, Shield, Wallet } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { currentMonthKey } from "@/domain/formatting";
import { TurnstileWidget } from "@/components/auth/TurnstileWidget";

export default function SignupPage() {
  const router = useRouter();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [statusLoading, setStatusLoading] = useState(true);
  const [regStatus, setRegStatus] = useState<{
    allowed: boolean;
    mode: "initial_setup" | "open" | "closed";
    reason?: string;
    setupWindowSecondsRemaining?: number | null;
    turnstileSiteKey?: string | null;
  } | null>(null);

  useEffect(() => {
    apiFetch<{
      allowed: boolean;
      mode: "initial_setup" | "open" | "closed";
      reason?: string;
      setupWindowSecondsRemaining?: number | null;
      turnstileSiteKey?: string | null;
    }>("/api/auth/registration-status")
      .then(setRegStatus)
      .catch(() => setRegStatus({ allowed: false, mode: "closed" }))
      .finally(() => setStatusLoading(false));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ defaultPlanId: string }>("/api/auth/signup", {
        method: "POST",
        body: JSON.stringify({
          displayName,
          email,
          password,
          ...(turnstileToken ? { turnstileToken } : {}),
        }),
      });
      router.push(`/plans/${res.defaultPlanId}/budget/${currentMonthKey()}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to create account");
      setTurnstileReset((v) => v + 1);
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
            <p className="text-xs text-slate-500">
              Zero-Based Envelope Budgeting
            </p>
          </div>
        </div>

        {statusLoading ? (
          <div className="py-10 text-center text-sm text-slate-400">
            Checking server setup status...
          </div>
        ) : !regStatus?.allowed ? (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <Lock className="mt-0.5 h-5 w-5 shrink-0 text-slate-500" />
              <div className="text-sm text-slate-700">
                <div className="font-semibold text-slate-900">
                  {regStatus?.reason === "SETUP_WINDOW_EXPIRED"
                    ? "Initial setup window expired"
                    : "Registration is closed"}
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  {regStatus?.reason === "SETUP_WINDOW_EXPIRED"
                    ? "Restart the Envelo server to reopen the initial Super Admin setup window."
                    : "This self-hosted Envelo instance is invite-only. Ask an administrator to send you a one-time invitation link."}
                </p>
              </div>
            </div>

            <Link
              href="/login"
              className="block w-full rounded-lg bg-teal-600 px-4 py-2.5 text-center text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700"
            >
              Go to Sign In
            </Link>
          </div>
        ) : (
          <>
            {regStatus.mode === "initial_setup" && (
              <div className="mb-4 flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-xs font-medium text-teal-900">
                <Shield className="h-4 w-4 shrink-0 text-teal-600" />
                <span>
                  Initial Setup — this first account becomes the{" "}
                  <strong>Super Admin</strong> and automatically locks public
                  registration.
                </span>
              </div>
            )}

            <h2 className="mb-1 text-lg font-semibold text-slate-900">
              {regStatus.mode === "initial_setup"
                ? "Create Super Admin Account"
                : "Create your account"}
            </h2>
            <p className="mb-6 text-sm text-slate-500">
              Start budgeting with exact milliunit precision.
            </p>

            {error && (
              <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="displayName"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Name
                </label>
                <input
                  id="displayName"
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                  placeholder="Alex Morgan"
                />
              </div>

              <div>
                <label
                  htmlFor="email"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Email
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                  placeholder="you@example.com"
                />
              </div>

              <div>
                <label
                  htmlFor="password"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Password (min. 8 characters)
                </label>
                <input
                  id="password"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                  placeholder="••••••••"
                />
              </div>

              <TurnstileWidget
                siteKey={regStatus?.turnstileSiteKey}
                resetSignal={turnstileReset}
                onToken={setTurnstileToken}
              />

              <button
                type="submit"
                disabled={
                  submitting ||
                  Boolean(regStatus?.turnstileSiteKey && !turnstileToken)
                }
                className="w-full rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700 disabled:opacity-60"
              >
                {submitting
                  ? "Creating account..."
                  : regStatus.mode === "initial_setup"
                    ? "Create Super Admin Account"
                    : "Create Account"}
              </button>
            </form>

            <p className="mt-6 text-center text-sm text-slate-600">
              Already have an account?{" "}
              <Link
                href="/login"
                className="font-semibold text-teal-700 hover:underline"
              >
                Sign in
              </Link>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
