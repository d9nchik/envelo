"use client";

import React, { useState } from "react";
import { Check, KeyRound, Mail, User } from "lucide-react";
import type { AuthUser } from "@/lib/auth/session";
import { apiFetch, ApiError } from "@/lib/client-api";

export function ProfilePasswordPanel({
  user,
  onUserUpdated,
}: {
  user: AuthUser;
  onUserUpdated: (updated: AuthUser) => void;
}) {
  // Profile state
  const [displayName, setDisplayName] = useState(user.displayName);
  const [email, setEmail] = useState(user.email);
  const [emailConfirmPassword, setEmailConfirmPassword] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSaved, setProfileSaved] = useState<string | null>(null);

  // Password state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [revokeOtherSessions, setRevokeOtherSessions] = useState(true);
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSaved, setPasswordSaved] = useState<string | null>(null);

  const normalizedEmail = email.trim().toLowerCase();
  const emailChanged = normalizedEmail !== user.email.toLowerCase();
  const profileDirty =
    displayName.trim() !== user.displayName || emailChanged;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setProfileSaved(null);

    if (emailChanged && !emailConfirmPassword) {
      setProfileError(
        "Please enter your current password to confirm your email change.",
      );
      return;
    }

    setSavingProfile(true);
    try {
      const res = await apiFetch<{ user: AuthUser }>("/api/auth/me", {
        method: "PATCH",
        body: JSON.stringify({
          displayName: displayName.trim(),
          email: normalizedEmail,
          ...(emailChanged ? { currentPassword: emailConfirmPassword } : {}),
        }),
      });
      onUserUpdated(res.user);
      setDisplayName(res.user.displayName);
      setEmail(res.user.email);
      setEmailConfirmPassword("");
      setProfileSaved(
        emailChanged
          ? "Profile and email address updated."
          : "Display name updated.",
      );
    } catch (err) {
      setProfileError(
        err instanceof ApiError ? err.message : "Failed to update profile",
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSaved(null);

    if (newPassword.length < 8) {
      setPasswordError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError("New password and confirmation do not match.");
      return;
    }

    setSavingPassword(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        revokedSessionsCount: number;
      }>("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword,
          newPassword,
          revokeOtherSessions,
        }),
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      setPasswordSaved(
        res.revokedSessionsCount > 0
          ? `Password updated and ${res.revokedSessionsCount} other session(s) signed out.`
          : "Password updated successfully.",
      );
    } catch (err) {
      setPasswordError(
        err instanceof ApiError ? err.message : "Failed to change password",
      );
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Profile Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-5 flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-600">
            <User className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Profile Information
            </h2>
            <p className="text-xs text-slate-500">
              Update your display name and login email address.
            </p>
          </div>
        </div>

        {profileError && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
            {profileError}
          </div>
        )}
        {profileSaved && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
            <Check className="h-4 w-4 shrink-0" />
            {profileSaved}
          </div>
        )}

        <form onSubmit={handleSaveProfile} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="profile-display-name"
                className="mb-1.5 block text-xs font-semibold text-slate-700"
              >
                Display Name
              </label>
              <input
                id="profile-display-name"
                type="text"
                required
                maxLength={100}
                value={displayName}
                onChange={(e) => {
                  setDisplayName(e.target.value);
                  setProfileSaved(null);
                }}
                placeholder="Your name"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="profile-email"
                className="mb-1.5 block text-xs font-semibold text-slate-700"
              >
                Email Address
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="profile-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setProfileSaved(null);
                  }}
                  placeholder="you@example.com"
                  className="w-full rounded-lg border border-slate-300 py-2 pr-3 pl-9 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {emailChanged && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
              <label
                htmlFor="email-confirm-password"
                className="mb-1.5 block text-xs font-semibold text-amber-900"
              >
                Confirm Current Password to Change Email
              </label>
              <input
                id="email-confirm-password"
                type="password"
                required
                autoComplete="current-password"
                value={emailConfirmPassword}
                onChange={(e) => setEmailConfirmPassword(e.target.value)}
                placeholder="Enter your current password"
                className="w-full max-w-sm rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>
          )}

          <div className="flex items-center justify-end border-t border-slate-100 pt-4">
            <button
              type="submit"
              disabled={savingProfile || !profileDirty}
              className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {savingProfile ? "Saving..." : "Save Profile"}
            </button>
          </div>
        </form>
      </section>

      {/* Change Password Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-5 flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-600">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Change Password
            </h2>
            <p className="text-xs text-slate-500">
              Use a strong password of at least 8 characters. Your current
              device stays signed in.
            </p>
          </div>
        </div>

        {passwordError && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
            {passwordError}
          </div>
        )}
        {passwordSaved && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
            <Check className="h-4 w-4 shrink-0" />
            {passwordSaved}
          </div>
        )}

        <form onSubmit={handleChangePassword} className="space-y-4">
          <div>
            <label
              htmlFor="current-password"
              className="mb-1.5 block text-xs font-semibold text-slate-700"
            >
              Current Password
            </label>
            <input
              id="current-password"
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Enter your current password"
              className="w-full max-w-md rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="new-password"
                className="mb-1.5 block text-xs font-semibold text-slate-700"
              >
                New Password
              </label>
              <input
                id="new-password"
                type="password"
                required
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Min. 8 characters"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="confirm-new-password"
                className="mb-1.5 block text-xs font-semibold text-slate-700"
              >
                Confirm New Password
              </label>
              <input
                id="confirm-new-password"
                type="password"
                required
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                placeholder="Re-enter new password"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={revokeOtherSessions}
              onChange={(e) => setRevokeOtherSessions(e.target.checked)}
              className="rounded border-slate-300"
            />
            Sign out all other active devices &amp; browser sessions
          </label>

          <div className="flex items-center justify-end border-t border-slate-100 pt-4">
            <button
              type="submit"
              disabled={savingPassword}
              className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700 disabled:opacity-50"
            >
              {savingPassword ? "Updating..." : "Update Password"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
