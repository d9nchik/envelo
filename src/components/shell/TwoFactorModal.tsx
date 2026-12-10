"use client";

import React, { useCallback, useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, Copy, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";

export function TwoFactorModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [backupRemaining, setBackupRemaining] = useState(0);

  // Setup state
  const [setupData, setSetupData] = useState<{
    secret: string;
    qrDataUrl: string;
  } | null>(null);
  const [verifyCode, setVerifyCode] = useState("");
  const [newBackupCodes, setNewBackupCodes] = useState<string[] | null>(null);

  // Disable state
  const [disablePassword, setDisablePassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{
        enabled: boolean;
        backupCodesRemaining: number;
      }>("/api/auth/2fa");
      setEnabled(res.enabled);
      setBackupRemaining(res.backupCodesRemaining);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setError(null);
      setSetupData(null);
      setVerifyCode("");
      setNewBackupCodes(null);
      setDisablePassword("");
      void load();
    }
  }, [open, load]);

  const handleStartSetup = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{
        secret: string;
        qrDataUrl: string;
      }>("/api/auth/2fa", {
        method: "POST",
        body: JSON.stringify({ action: "setup" }),
      });
      setSetupData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to start 2FA setup");
    } finally {
      setBusy(false);
    }
  };

  const handleEnable = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{
        enabled: boolean;
        backupCodes: string[];
        backupCodesRemaining: number;
      }>("/api/auth/2fa", {
        method: "POST",
        body: JSON.stringify({ action: "enable", code: verifyCode }),
      });
      setEnabled(res.enabled);
      setNewBackupCodes(res.backupCodes);
      setBackupRemaining(res.backupCodesRemaining);
      setSetupData(null);
      setVerifyCode("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Verification failed");
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch("/api/auth/2fa", {
        method: "POST",
        body: JSON.stringify({ action: "disable", password: disablePassword }),
      });
      setEnabled(false);
      setBackupRemaining(0);
      setDisablePassword("");
      setNewBackupCodes(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to disable 2FA");
    } finally {
      setBusy(false);
    }
  };

  const copyText = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[88vh] w-[95vw] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-teal-600" />
              <div>
                <Dialog.Title className="text-base font-bold text-slate-900">
                  Two-Factor Authentication (2FA)
                </Dialog.Title>
                <p className="text-xs text-slate-500">
                  Protect your account with an authenticator app (TOTP)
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

          {loading ? (
            <div className="py-8 text-center text-xs text-slate-400">
              Loading 2FA status...
            </div>
          ) : newBackupCodes ? (
            <div className="space-y-4 text-xs">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-emerald-900">
                <div className="font-bold">2FA is now enabled!</div>
                <p className="mt-1">
                  Save these 8 one-time recovery codes in a safe place. Each
                  code can be used once if you lose access to your authenticator
                  device.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs font-semibold text-slate-800">
                {newBackupCodes.map((c) => (
                  <div key={c} className="rounded bg-white px-2.5 py-1.5 text-center">
                    {c}
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() => copyText(newBackupCodes.join("\n"))}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white py-2 font-semibold text-slate-800 hover:bg-slate-50"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" /> Copied
                    Backup Codes
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" /> Copy All Backup Codes
                  </>
                )}
              </button>
            </div>
          ) : enabled ? (
            <div className="space-y-4 text-xs">
              <div className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-emerald-900">
                <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-600" />
                <div>
                  <div className="font-bold">Two-Factor Auth is Active</div>
                  <div className="text-[11px] text-emerald-800">
                    {backupRemaining} backup recovery code(s) remaining.
                  </div>
                </div>
              </div>

              <form
                onSubmit={handleDisable}
                className="space-y-3 rounded-xl border border-red-200 bg-red-50/50 p-3.5"
              >
                <div className="flex items-center gap-1.5 font-semibold text-red-800">
                  <ShieldAlert className="h-4 w-4" />
                  Disable Two-Factor Authentication
                </div>
                <input
                  type="password"
                  required
                  value={disablePassword}
                  onChange={(e) => setDisablePassword(e.target.value)}
                  placeholder="Confirm your current password"
                  className="w-full rounded-lg border border-red-200 bg-white px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-lg bg-red-600 py-2 font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {busy ? "Disabling..." : "Disable 2FA"}
                </button>
              </form>
            </div>
          ) : setupData ? (
            <form onSubmit={handleEnable} className="space-y-4 text-xs">
              <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-slate-50 p-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={setupData.qrDataUrl}
                  alt="Scan QR code with authenticator app"
                  className="h-48 w-48 rounded-lg border border-slate-200 bg-white p-2"
                />
                <p className="mt-2 text-center text-[11px] text-slate-500">
                  Scan with 1Password, Google Authenticator, Apple Passwords, or
                  Bitwarden
                </p>
                <div className="mt-2 flex items-center gap-1.5">
                  <code className="rounded bg-white px-2 py-1 font-mono text-[11px] text-slate-800">
                    {setupData.secret}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyText(setupData.secret)}
                    className="rounded p-1 text-slate-500 hover:bg-slate-200"
                    title="Copy secret"
                  >
                    {copied ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Enter 6-digit code to verify
                </label>
                <input
                  type="text"
                  required
                  value={verifyCode}
                  onChange={(e) => setVerifyCode(e.target.value)}
                  placeholder="123456"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-center font-mono text-base tracking-widest"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-teal-600 py-2.5 font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                {busy ? "Verifying..." : "Verify & Enable 2FA"}
              </button>
            </form>
          ) : (
            <div className="space-y-4 text-xs">
              <p className="text-slate-600">
                Add an extra layer of security to your Envelo account. When
                enabled, signing in requires both your password and a 6-digit
                code from your authenticator app.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={handleStartSetup}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-600 py-2.5 font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                <ShieldCheck className="h-4 w-4" />
                {busy ? "Generating secret..." : "Set Up Two-Factor Auth"}
              </button>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
