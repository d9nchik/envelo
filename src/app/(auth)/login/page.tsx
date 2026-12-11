"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  browserSupportsWebAuthn,
  startAuthentication,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";
import { Fingerprint, ShieldCheck, Wallet } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { currentMonthKey } from "@/domain/formatting";
import { TurnstileWidget } from "@/components/auth/TurnstileWidget";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpStep, setTotpStep] = useState(false);
  const [totpCode, setTotpCode] = useState("");
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [supportsPasskey, setSupportsPasskey] = useState(false);
  const [regStatus, setRegStatus] = useState<{
    allowed: boolean;
    mode: "initial_setup" | "open" | "closed";
    turnstileSiteKey?: string | null;
  } | null>(null);

  useEffect(() => {
    setSupportsPasskey(browserSupportsWebAuthn());
    apiFetch<{
      allowed: boolean;
      mode: "initial_setup" | "open" | "closed";
      turnstileSiteKey?: string | null;
    }>("/api/auth/registration-status")
      .then(setRegStatus)
      .catch(() => {});
  }, []);

  const redirectAfterLogin = (defaultPlanId?: string | null) => {
    if (defaultPlanId) {
      router.push(`/plans/${defaultPlanId}/budget/${currentMonthKey()}`);
    } else {
      router.push("/plans");
    }
    router.refresh();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        requiresTotp?: boolean;
        defaultPlanId?: string | null;
      }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email,
          password,
          ...(totpStep ? { totpCode } : {}),
          ...(turnstileToken ? { turnstileToken } : {}),
        }),
      });

      if (res.requiresTotp) {
        setTotpStep(true);
        setTotpCode("");
        setTurnstileReset((v) => v + 1);
        return;
      }

      redirectAfterLogin(res.defaultPlanId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to sign in");
      setTurnstileReset((v) => v + 1);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasskeyLogin = async () => {
    setError(null);
    setPasskeyBusy(true);
    try {
      const { options } = await apiFetch<{
        options: PublicKeyCredentialRequestOptionsJSON;
      }>("/api/auth/passkeys/login/options", {
        method: "POST",
        body: JSON.stringify(email.trim() ? { email: email.trim() } : {}),
      });

      const assertion = await startAuthentication({ optionsJSON: options });
      const res = await apiFetch<{ defaultPlanId?: string | null }>(
        "/api/auth/passkeys/login/verify",
        {
          method: "POST",
          body: JSON.stringify({ response: assertion }),
        },
      );
      redirectAfterLogin(res.defaultPlanId);
    } catch (err) {
      if (err instanceof Error && err.name === "NotAllowedError") {
        setError("Passkey sign-in was cancelled.");
      } else {
        setError(
          err instanceof ApiError
            ? err.message
            : err instanceof Error
              ? err.message
              : "Passkey sign-in failed",
        );
      }
    } finally {
      setPasskeyBusy(false);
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

        <h2 className="mb-1 text-lg font-semibold text-slate-900">
          {totpStep ? "Two-Factor Verification" : "Sign in to your account"}
        </h2>
        <p className="mb-6 text-sm text-slate-500">
          {totpStep
            ? "Enter the 6-digit code from your authenticator app or a backup code."
            : "Give every unit of money a job."}
        </p>

        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {!totpStep ? (
            <>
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
                  autoComplete="email webauthn"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                  placeholder="you@example.com"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label
                    htmlFor="password"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Password
                  </label>
                  <Link
                    href="/reset-password"
                    className="text-xs font-medium text-teal-700 hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>
                <input
                  id="password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                  placeholder="••••••••"
                />
              </div>
            </>
          ) : (
            <div>
              <label
                htmlFor="totpCode"
                className="mb-1 flex items-center gap-1.5 text-xs font-medium text-slate-700"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-teal-600" />
                Authenticator or Backup Code
              </label>
              <input
                id="totpCode"
                type="text"
                required
                autoFocus
                autoComplete="one-time-code"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-center font-mono text-lg tracking-widest text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                placeholder="123456"
              />
            </div>
          )}

          <TurnstileWidget
            siteKey={regStatus?.turnstileSiteKey}
            resetSignal={turnstileReset}
            onToken={setTurnstileToken}
          />

          <button
            type="submit"
            disabled={
              submitting ||
              passkeyBusy ||
              Boolean(regStatus?.turnstileSiteKey && !turnstileToken)
            }
            className="w-full rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700 disabled:opacity-60"
          >
            {submitting
              ? "Verifying..."
              : totpStep
                ? "Verify & Sign In"
                : "Sign In"}
          </button>

          {!totpStep && supportsPasskey && (
            <>
              <div className="relative my-2 flex items-center justify-center">
                <span className="h-px w-full bg-slate-200" />
                <span className="bg-white px-2.5 text-[11px] font-medium uppercase text-slate-400">
                  or
                </span>
                <span className="h-px w-full bg-slate-200" />
              </div>

              <button
                type="button"
                disabled={passkeyBusy || submitting}
                onClick={handlePasskeyLogin}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 shadow-2xs transition hover:border-teal-600 hover:bg-teal-50/40 disabled:opacity-60"
              >
                <Fingerprint className="h-4 w-4 text-teal-600" />
                {passkeyBusy ? "Waiting for Passkey..." : "Sign in with Passkey"}
              </button>
            </>
          )}

          {totpStep && (
            <button
              type="button"
              onClick={() => {
                setTotpStep(false);
                setTotpCode("");
                setError(null);
              }}
              className="w-full text-center text-xs font-medium text-slate-500 hover:text-slate-800"
            >
              Back to email &amp; password
            </button>
          )}
        </form>

        {!totpStep && regStatus?.allowed && (
          <p className="mt-6 text-center text-sm text-slate-600">
            {regStatus.mode === "initial_setup" ? (
              <>
                First-time setup?{" "}
                <Link
                  href="/signup"
                  className="font-semibold text-teal-700 hover:underline"
                >
                  Create Super Admin account
                </Link>
              </>
            ) : (
              <>
                Don&apos;t have an account?{" "}
                <Link
                  href="/signup"
                  className="font-semibold text-teal-700 hover:underline"
                >
                  Create one
                </Link>
              </>
            )}
          </p>
        )}
      </div>
    </div>
  );
}
