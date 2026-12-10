"use client";

import React, { useCallback, useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  browserSupportsWebAuthn,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
} from "@simplewebauthn/browser";
import { Fingerprint, Plus, Trash2, X } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";

interface PasskeyRow {
  id: string;
  name: string;
  deviceType: string;
  backedUp: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

export function PasskeysModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [passkeys, setPasskeys] = useState<PasskeyRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [deviceName, setDeviceName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const supported =
    typeof window !== "undefined" ? browserSupportsWebAuthn() : true;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ passkeys: PasskeyRow[] }>(
        "/api/auth/passkeys",
      );
      setPasskeys(res.passkeys);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setError(null);
      setMessage(null);
      setDeviceName("");
      void load();
    }
  }, [open, load]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const { options } = await apiFetch<{
        options: PublicKeyCredentialCreationOptionsJSON;
      }>("/api/auth/passkeys/register/options", {
        method: "POST",
        body: JSON.stringify({}),
      });

      const attestation = await startRegistration({ optionsJSON: options });
      await apiFetch("/api/auth/passkeys/register/verify", {
        method: "POST",
        body: JSON.stringify({
          name: deviceName.trim() || "Passkey",
          response: attestation,
        }),
      });
      setDeviceName("");
      setMessage("Passkey registered! You can now sign in passwordlessly.");
      await load();
    } catch (err) {
      if (err instanceof Error && err.name === "NotAllowedError") {
        setError("Passkey registration was cancelled.");
      } else {
        setError(
          err instanceof ApiError
            ? err.message
            : err instanceof Error
              ? err.message
              : "Failed to register passkey",
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm("Remove this passkey from your account?")) return;
    setError(null);
    try {
      await apiFetch(`/api/auth/passkeys/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to remove passkey");
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[85vh] w-[95vw] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Fingerprint className="h-5 w-5 text-teal-600" />
              <div>
                <Dialog.Title className="text-base font-bold text-slate-900">
                  Passkeys (WebAuthn)
                </Dialog.Title>
                <p className="text-xs text-slate-500">
                  Sign in instantly with Touch ID, Face ID, 1Password, or a
                  security key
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
          {message && (
            <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              {message}
            </div>
          )}

          {!supported ? (
            <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              Your current browser does not support WebAuthn Passkeys.
            </div>
          ) : (
            <form
              onSubmit={handleRegister}
              className="mb-5 rounded-xl border border-slate-200 bg-slate-50 p-3.5"
            >
              <div className="mb-2 text-xs font-semibold text-slate-700">
                Add a Passkey
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={deviceName}
                  onChange={(e) => setDeviceName(e.target.value)}
                  placeholder="e.g. MacBook Touch ID, iPhone Face ID"
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {busy ? "Waiting..." : "Add Passkey"}
                </button>
              </div>
            </form>
          )}

          <div>
            <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Registered Passkeys ({passkeys.length})
            </h4>
            {loading ? (
              <div className="py-4 text-center text-xs text-slate-400">
                Loading passkeys...
              </div>
            ) : passkeys.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 py-5 text-center text-xs text-slate-400">
                No passkeys registered yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {passkeys.map((pk) => (
                  <div
                    key={pk.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                        <Fingerprint className="h-3.5 w-3.5 text-teal-600" />
                        <span className="truncate">{pk.name}</span>
                        {pk.backedUp && (
                          <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-medium text-teal-700">
                            Synced
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        Added {new Date(pk.createdAt).toLocaleDateString()}
                        {pk.lastUsedAt
                          ? ` • Last used ${new Date(pk.lastUsedAt).toLocaleDateString()}`
                          : " • Never used"}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDelete(pk.id)}
                      title="Remove passkey"
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
