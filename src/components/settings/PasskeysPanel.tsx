"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  browserSupportsWebAuthn,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
} from "@simplewebauthn/browser";
import { Check, Fingerprint, Pencil, Plus, Trash2, X } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { useConfirm } from "@/components/ui/UiFeedbackProvider";

interface PasskeyRow {
  id: string;
  name: string;
  deviceType: string;
  backedUp: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

export function PasskeysPanel() {
  const { confirm } = useConfirm();
  const [passkeys, setPasskeys] = useState<PasskeyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [deviceName, setDeviceName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // Inline rename state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [renaming, setRenaming] = useState(false);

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
    void load();
  }, [load]);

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

  const handleRename = async (id: string) => {
    const trimmed = editingName.trim();
    if (!trimmed) return;
    setRenaming(true);
    setError(null);
    try {
      await apiFetch(`/api/auth/passkeys/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify({ name: trimmed }),
      });
      setEditingId(null);
      setEditingName("");
      await load();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to rename passkey",
      );
    } finally {
      setRenaming(false);
    }
  };

  const handleDelete = async (id: string) => {
    const ok = await confirm({
      title: "Remove Passkey?",
      description:
        "Remove this passkey from your account? You will no longer be able to sign in with it.",
      confirmLabel: "Remove Passkey",
      tone: "danger",
    });
    if (!ok) return;
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/api/auth/passkeys/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      await load();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to remove passkey",
      );
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-5 flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-600">
          <Fingerprint className="h-5 w-5" />
        </div>
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Passkeys (WebAuthn / FIDO2)
          </h2>
          <p className="text-xs text-slate-500">
            Sign in instantly with Touch ID, Face ID, Windows Hello, 1Password,
            or a hardware security key.
          </p>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
          {error}
        </div>
      )}
      {message && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
          {message}
        </div>
      )}

      {!supported ? (
        <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800">
          Your current browser does not support WebAuthn Passkeys.
        </div>
      ) : (
        <form
          onSubmit={handleRegister}
          className="mb-6 rounded-xl border border-slate-200 bg-slate-50 p-4"
        >
          <div className="mb-2 text-xs font-semibold text-slate-700">
            Register a New Passkey
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              placeholder="e.g. MacBook Touch ID, iPhone Face ID, YubiKey"
              className="min-w-[220px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-teal-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              {busy ? "Waiting for authenticator..." : "Add Passkey"}
            </button>
          </div>
        </form>
      )}

      <div>
        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Registered Passkeys ({passkeys.length})
        </h3>
        {loading ? (
          <div className="py-6 text-center text-xs text-slate-400">
            Loading passkeys...
          </div>
        ) : passkeys.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
            No passkeys registered yet. Add one above for passwordless sign-in.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {passkeys.map((pk) => {
              const isEditing = editingId === pk.id;
              return (
                <div
                  key={pk.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    {isEditing ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void handleRename(pk.id);
                            } else if (e.key === "Escape") {
                              setEditingId(null);
                            }
                          }}
                          autoFocus
                          className="w-full max-w-xs rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs focus:border-teal-600 focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={renaming}
                          onClick={() => handleRename(pk.id)}
                          className="rounded-md bg-teal-600 p-1 text-white hover:bg-teal-700 disabled:opacity-50"
                          title="Save name"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          title="Cancel"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                        <Fingerprint className="h-4 w-4 text-teal-600" />
                        <span className="truncate">{pk.name}</span>
                        {pk.backedUp && (
                          <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-medium text-teal-700">
                            Synced
                          </span>
                        )}
                      </div>
                    )}
                    <div className="mt-0.5 text-[11px] text-slate-400">
                      Added {new Date(pk.createdAt).toLocaleDateString()}
                      {pk.lastUsedAt
                        ? ` • Last used ${new Date(pk.lastUsedAt).toLocaleDateString()}`
                        : " • Never used"}
                    </div>
                  </div>
                  {!isEditing && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(pk.id);
                          setEditingName(pk.name);
                        }}
                        title="Rename passkey"
                        className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(pk.id)}
                        title="Remove passkey"
                        className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
