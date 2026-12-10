"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  Copy,
  Fingerprint,
  Link2,
  Shield,
  ShieldCheck,
  Trash2,
  UserPlus,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { useConfirm, usePrompt } from "@/components/ui/UiFeedbackProvider";

interface AdminUserRow {
  id: string;
  email: string;
  displayName: string;
  isAdmin: boolean;
  totpEnabled: boolean;
  passkeyCount: number;
  createdAt: string;
}

interface AdminInviteRow {
  id: string;
  email: string;
  displayName: string;
  isAdmin: boolean;
  expiresAt: string;
  createdAt: string;
}

export function AdminUsersPanel({ currentUserId }: { currentUserId: string }) {
  const { confirm } = useConfirm();
  const prompt = usePrompt();
  const [usersList, setUsersList] = useState<AdminUserRow[]>([]);
  const [invitesList, setInvitesList] = useState<AdminInviteRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [mode, setMode] = useState<"invite" | "direct">("invite");
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [makeAdmin, setMakeAdmin] = useState(false);
  const [busy, setBusy] = useState(false);

  const [generatedLink, setGeneratedLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{
        users: AdminUserRow[];
        invitations: AdminInviteRow[];
      }>("/api/admin/users");
      setUsersList(res.users);
      setInvitesList(res.invitations);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    setGeneratedLink(null);
    try {
      const payload =
        mode === "invite"
          ? {
              mode: "invite",
              email: email.trim(),
              displayName: displayName.trim(),
              isAdmin: makeAdmin,
              expiresInDays: 7,
            }
          : {
              mode: "direct",
              email: email.trim(),
              displayName: displayName.trim(),
              password,
              isAdmin: makeAdmin,
            };

      const res = await apiFetch<{
        inviteUrlPath?: string;
        users: AdminUserRow[];
        invitations: AdminInviteRow[];
      }>("/api/admin/users", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      setUsersList(res.users);
      setInvitesList(res.invitations);
      setEmail("");
      setDisplayName("");
      setPassword("");
      setMakeAdmin(false);

      if (res.inviteUrlPath && typeof window !== "undefined") {
        setGeneratedLink(`${window.location.origin}${res.inviteUrlPath}`);
      } else {
        setStatusMessage("User account created successfully.");
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Action failed");
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAdmin = async (u: AdminUserRow) => {
    setError(null);
    setStatusMessage(null);
    try {
      await apiFetch(`/api/admin/users/${u.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isAdmin: !u.isAdmin }),
      });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update role");
    }
  };

  const handleReset2fa = async (u: AdminUserRow) => {
    const ok = await confirm({
      title: "Reset Two-Factor Authentication?",
      description: `Disable 2FA for ${u.email}? They will be able to sign in with just their password until they re-enroll.`,
      confirmLabel: "Reset 2FA",
      tone: "danger",
    });
    if (!ok) return;
    setError(null);
    setStatusMessage(null);
    await apiFetch(`/api/admin/users/${u.id}`, {
      method: "PATCH",
      body: JSON.stringify({ resetTwoFactor: true }),
    });
    setStatusMessage(`Two-factor authentication reset for ${u.email}.`);
    await load();
  };

  const handleResetPassword = async (u: AdminUserRow) => {
    const newPassword = await prompt({
      title: `Reset Password for ${u.email}`,
      description:
        "Enter a new temporary password (minimum 8 characters). Their active sessions will be revoked immediately.",
      placeholder: "Minimum 8 characters",
      inputType: "password",
      confirmLabel: "Update Password",
    });
    if (!newPassword) return;
    if (newPassword.length < 8) {
      setError("Temporary password must be at least 8 characters.");
      return;
    }
    setError(null);
    setStatusMessage(null);
    try {
      await apiFetch(`/api/admin/users/${u.id}`, {
        method: "PATCH",
        body: JSON.stringify({ newPassword }),
      });
      setStatusMessage(
        `Password updated for ${u.email} and their active sessions were revoked.`,
      );
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to reset password",
      );
    }
  };

  const handleDeleteUser = async (u: AdminUserRow) => {
    const ok = await confirm({
      title: `Delete ${u.email}?`,
      description: `Permanently delete user ${u.email} and all of their owned plans? This action cannot be undone.`,
      confirmLabel: "Delete User",
      tone: "danger",
    });
    if (!ok) return;
    setError(null);
    setStatusMessage(null);
    try {
      await apiFetch(`/api/admin/users/${u.id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to delete user");
    }
  };

  const handleRevokeInvite = async (id: string) => {
    await apiFetch(`/api/admin/invites/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    await load();
  };

  const copyLink = async () => {
    if (!generatedLink) return;
    await navigator.clipboard.writeText(generatedLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-5 flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-600">
          <Shield className="h-5 w-5" />
        </div>
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Manage Users (Administrator)
          </h2>
          <p className="text-xs text-slate-500">
            Public registration is closed — generate one-time invite links or
            create user accounts directly.
          </p>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
          {error}
        </div>
      )}
      {statusMessage && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
          <Check className="h-4 w-4 shrink-0" />
          {statusMessage}
        </div>
      )}

      {generatedLink && (
        <div className="mb-5 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-xs">
          <div className="mb-1.5 font-bold text-emerald-900">
            One-Time Invite Link Ready (expires in 7 days)
          </div>
          <div className="flex items-center gap-2">
            <code className="flex-1 overflow-x-auto rounded-lg border border-emerald-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900">
              {generatedLink}
            </code>
            <button
              type="button"
              onClick={copyLink}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" /> Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" /> Copy Link
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Add User Form */}
      <div className="mb-6 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="mb-3 flex gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => setMode("invite")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold ${
              mode === "invite"
                ? "bg-teal-600 text-white"
                : "bg-white text-slate-600 hover:bg-slate-100"
            }`}
          >
            <Link2 className="h-3.5 w-3.5" />
            One-Time Invite Link
          </button>
          <button
            type="button"
            onClick={() => setMode("direct")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold ${
              mode === "direct"
                ? "bg-teal-600 text-white"
                : "bg-white text-slate-600 hover:bg-slate-100"
            }`}
          >
            <UserPlus className="h-3.5 w-3.5" />
            Create with Password
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div className="grid gap-2.5 sm:grid-cols-2">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="user@example.com"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 focus:border-teal-600 focus:outline-none"
            />
            <input
              type="text"
              required={mode === "direct"}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Display name"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 focus:border-teal-600 focus:outline-none"
            />
          </div>

          {mode === "direct" && (
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Initial password (min. 8 characters)"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 focus:border-teal-600 focus:outline-none"
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={makeAdmin}
                onChange={(e) => setMakeAdmin(e.target.checked)}
              />
              Grant Administrator role
            </label>

            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-teal-600 px-4 py-2 font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              {busy
                ? "Working..."
                : mode === "invite"
                  ? "Generate Invite Link"
                  : "Create User"}
            </button>
          </div>
        </form>
      </div>

      {/* Users List */}
      <div className="space-y-5">
        <div>
          <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Registered Users ({usersList.length})
          </h3>
          {loading ? (
            <div className="py-6 text-center text-xs text-slate-400">
              Loading users...
            </div>
          ) : (
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {usersList.map((u) => {
                const isSelf = u.id === currentUserId;
                return (
                  <div
                    key={u.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                        <span className="truncate">{u.displayName}</span>
                        {isSelf && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                            You
                          </span>
                        )}
                        {u.isAdmin && (
                          <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-700">
                            Admin
                          </span>
                        )}
                        {u.totpEnabled && (
                          <span
                            title="2FA enabled"
                            className="inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] text-emerald-700"
                          >
                            <ShieldCheck className="h-2.5 w-2.5" /> 2FA
                          </span>
                        )}
                        {u.passkeyCount > 0 && (
                          <span
                            title={`${u.passkeyCount} passkey(s)`}
                            className="inline-flex items-center gap-0.5 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] text-blue-700"
                          >
                            <Fingerprint className="h-2.5 w-2.5" />{" "}
                            {u.passkeyCount}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {u.email}
                      </div>
                    </div>

                    {!isSelf && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleToggleAdmin(u)}
                          className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                        >
                          {u.isAdmin ? "Remove Admin" : "Make Admin"}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleResetPassword(u)}
                          className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                        >
                          Reset Password
                        </button>
                        {u.totpEnabled && (
                          <button
                            type="button"
                            onClick={() => handleReset2fa(u)}
                            className="rounded-md border border-amber-200 px-2.5 py-1 text-[11px] font-medium text-amber-700 hover:bg-amber-50"
                          >
                            Reset 2FA
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteUser(u)}
                          title="Delete user"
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

        {invitesList.length > 0 && (
          <div>
            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Pending Invite Links ({invitesList.length})
            </h3>
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {invitesList.map((inv) => (
                <div
                  key={inv.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-slate-800">
                      {inv.email}
                    </span>
                    {inv.isAdmin && (
                      <span className="ml-1.5 rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-700">
                        Admin
                      </span>
                    )}
                    <span className="ml-2 text-[11px] text-slate-400">
                      Expires {new Date(inv.expiresAt).toLocaleDateString()}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRevokeInvite(inv.id)}
                    className="text-[11px] font-semibold text-red-600 hover:underline"
                  >
                    Revoke
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
