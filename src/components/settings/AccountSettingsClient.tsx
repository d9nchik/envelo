"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowLeft,
  Bell,
  Fingerprint,
  KeyRound,
  LogOut,
  Shield,
  ShieldCheck,
  User,
  Wallet,
} from "lucide-react";
import type { AuthUser } from "@/lib/auth/session";
import type { PlanDTO } from "@/lib/types";
import { performClientLogout } from "@/lib/offline/logout";
import { ProfilePasswordPanel } from "./ProfilePasswordPanel";
import { TwoFactorPanel } from "./TwoFactorPanel";
import { PasskeysPanel } from "./PasskeysPanel";
import { ApiTokensPanel } from "./ApiTokensPanel";
import { AdminUsersPanel } from "./AdminUsersPanel";
import { AdminPerfPanel } from "./AdminPerfPanel";
import { NotificationsPanel } from "./NotificationsPanel";

export type SettingsTab =
  | "profile"
  | "notifications"
  | "security"
  | "passkeys"
  | "tokens"
  | "admin"
  | "perf";

const THEME_LS_KEY = "envelo_display_prefs_v1";

export function AccountSettingsClient({
  initialUser,
  plans,
  initialTab,
  returnTo,
}: {
  initialUser: AuthUser;
  plans: PlanDTO[];
  initialTab: SettingsTab;
  returnTo: string;
}) {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser>(initialUser);
  const [activeTab, setActiveTab] = useState<SettingsTab>(
    (initialTab === "admin" || initialTab === "perf") && !initialUser.isAdmin
      ? "profile"
      : initialTab,
  );

  // Respect saved light/dark/system theme on standalone /settings page
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(THEME_LS_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { theme?: "light" | "dark" | "system" };
      const wantsDark =
        parsed.theme === "dark" ||
        (parsed.theme === "system" &&
          window.matchMedia("(prefers-color-scheme: dark)").matches);
      document.documentElement.classList.toggle("dark", wantsDark);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleSelectTab = (tab: SettingsTab) => {
    setActiveTab(tab);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", tab);
      window.history.replaceState(null, "", url.toString());
    }
  };

  const handleLogout = async () => {
    await performClientLogout();
    router.push("/login");
    router.refresh();
  };

  const navItems: Array<{
    id: SettingsTab;
    label: string;
    description: string;
    icon: React.ReactNode;
  }> = [
    {
      id: "profile",
      label: "Profile & Password",
      description: "Name, email, password",
      icon: <User className="h-4 w-4" />,
    },
    {
      id: "notifications",
      label: "Notifications & Badges",
      description: "Push alerts & icon badge",
      icon: <Bell className="h-4 w-4" />,
    },
    {
      id: "security",
      label: "Two-Factor Auth (2FA)",
      description: "Authenticator & recovery codes",
      icon: <ShieldCheck className="h-4 w-4" />,
    },
    {
      id: "passkeys",
      label: "Passkeys",
      description: "Touch ID, Face ID, WebAuthn",
      icon: <Fingerprint className="h-4 w-4" />,
    },
    {
      id: "tokens",
      label: "API Tokens",
      description: "REST API personal access tokens",
      icon: <KeyRound className="h-4 w-4" />,
    },
    ...(user.isAdmin
      ? [
          {
            id: "admin" as const,
            label: "Users & Invites",
            description: "Super Admin user directory",
            icon: <Shield className="h-4 w-4" />,
          },
          {
            id: "perf" as const,
            label: "Performance",
            description: "Client telemetry & metrics",
            icon: <Activity className="h-4 w-4" />,
          },
        ]
      : []),
  ];

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Top Header */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href={returnTo}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Back to Envelo</span>
              <span className="sm:hidden">Back</span>
            </Link>
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-600 text-white">
                <Wallet className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <h1 className="truncate text-sm font-bold text-slate-900 sm:text-base">
                  Account Settings
                </h1>
                <p className="truncate text-[11px] text-slate-500">
                  {user.displayName} • {user.email}
                </p>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Link
              href="/plans"
              className="hidden rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 sm:inline-flex"
            >
              All Plans
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Log Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
        <div className="grid gap-6 md:grid-cols-[240px_1fr]">
          {/* Sidebar Navigation (horizontal pills on mobile, vertical menu on desktop) */}
          <nav
            aria-label="Account Settings Sections"
            className="flex gap-1.5 overflow-x-auto pb-1 md:flex-col md:overflow-visible md:pb-0"
          >
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition md:w-full ${
                    isActive
                      ? "bg-teal-600 text-white shadow-sm"
                      : "bg-white text-slate-700 hover:bg-slate-100 md:bg-transparent"
                  }`}
                >
                  <span
                    className={
                      isActive ? "text-white" : "text-slate-500"
                    }
                  >
                    {item.icon}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold sm:text-sm">
                      {item.label}
                    </div>
                    <div
                      className={`hidden truncate text-[11px] md:block ${
                        isActive ? "text-teal-100" : "text-slate-400"
                      }`}
                    >
                      {item.description}
                    </div>
                  </div>
                </button>
              );
            })}
          </nav>

          {/* Active Panel */}
          <div className="min-w-0">
            {activeTab === "profile" && (
              <ProfilePasswordPanel
                user={user}
                onUserUpdated={(updated) => {
                  setUser(updated);
                  router.refresh();
                }}
              />
            )}
            {activeTab === "notifications" && <NotificationsPanel />}
            {activeTab === "security" && <TwoFactorPanel />}
            {activeTab === "passkeys" && <PasskeysPanel />}
            {activeTab === "tokens" && <ApiTokensPanel plans={plans} />}
            {activeTab === "admin" && user.isAdmin && (
              <AdminUsersPanel currentUserId={user.id} />
            )}
            {activeTab === "perf" && user.isAdmin && <AdminPerfPanel />}
          </div>
        </div>
      </main>
    </div>
  );
}
