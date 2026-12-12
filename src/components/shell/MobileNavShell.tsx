"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  Banknote,
  BarChart3,
  Check,
  Download,
  Eye,
  EyeOff,
  Flag,
  FlaskConical,
  FolderOpen,
  Home,
  Landmark,
  LayoutGrid,
  LogOut,
  MoreHorizontal,
  Palette,
  Plus,
  Settings,
  Shield,
  Smartphone,
  Sparkles,
  UserCog,
  UserPlus,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { usePlan } from "./PlanProvider";
import { usePwaInstall } from "./PwaInstallPrompt";
import { AppSidebar } from "./AppSidebar";
import { OfflineStatusPill } from "./OfflineStatusPill";
import { useOfflineSync } from "./OfflineSyncProvider";
import { currentMonthKey } from "@/domain/formatting";
import { apiFetch } from "@/lib/client-api";
import { performClientLogout } from "@/lib/offline/logout";

/**
 * Floating iOS-inspired 5-tab glass navigation capsule + floating "+ Transaction" pill.
 * Shown on iPhone (<768px) and iPad Portrait (<1024px); desktop & iPad Landscape use AppSidebar.
 */
export function MobileBottomNav() {
  const { plan, accounts, openQuickAdd, mobileNavHidden } = usePlan();
  const { isOnline, outboxItems } = useOfflineSync();
  const pathname = usePathname();
  const curMonth = currentMonthKey();

  if (mobileNavHidden) return null;

  const showOfflinePill = !isOnline || outboxItems.length > 0;

  const isHome = pathname === `/plans/${plan.id}/home`;
  const isPlan = pathname.includes("/budget/");
  const isAccountsHub = pathname === `/plans/${plan.id}/accounts/overview`;
  const isSingleAccount =
    pathname.startsWith(`/plans/${plan.id}/accounts/`) && !isAccountsHub;
  const isSpending = pathname === `/plans/${plan.id}/accounts`;
  const isReflect = pathname.includes("/reflect");

  const attentionTotal = accounts.reduce(
    (sum, a) => sum + (a.closed ? 0 : (a.attentionCount ?? 0)),
    0,
  );

  // Show floating "+ Transaction" pill on Home, Plan, Spending, and Account Register (like iOS YNAB)
  const showQuickAddPill = isHome || isPlan || isSpending || isSingleAccount;

  const navItems = [
    {
      key: "home",
      label: "Home",
      href: `/plans/${plan.id}/home`,
      active: isHome,
      icon: Home,
      badge: attentionTotal,
    },
    {
      key: "plan",
      label: "Plan",
      href: `/plans/${plan.id}/budget/${curMonth}`,
      active: isPlan,
      icon: LayoutGrid,
      badge: 0,
    },
    {
      key: "spending",
      label: "Spending",
      href: `/plans/${plan.id}/accounts`,
      active: isSpending,
      icon: Banknote,
      badge: 0,
    },
    {
      key: "accounts",
      label: "Accounts",
      href: `/plans/${plan.id}/accounts/overview`,
      active: isAccountsHub || isSingleAccount,
      icon: Landmark,
      badge: 0,
    },
    {
      key: "reflect",
      label: "Reflect",
      href: `/plans/${plan.id}/reflect/spending-breakdown`,
      active: isReflect,
      icon: BarChart3,
      badge: 0,
    },
  ];

  return (
    <div
      className="pointer-events-none fixed right-0 bottom-0 left-0 z-40 flex flex-col items-center px-3 lg:hidden"
      style={{ paddingBottom: "max(0.625rem, env(safe-area-inset-bottom))" }}
    >
      {/* Floating Offline status & "+ Transaction" pill above the tab bar */}
      {(showQuickAddPill || showOfflinePill) && (
        <div className="mb-2.5 flex w-full max-w-lg items-center justify-between gap-2">
          <div>
            <OfflineStatusPill variant="mobile" />
          </div>
          {showQuickAddPill && (
            <button
              type="button"
              onClick={openQuickAdd}
              aria-label="Add Transaction"
              className="glass-pill pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-slate-200/90 px-4 py-2.5 text-sm font-semibold text-slate-900 shadow-[0_6px_22px_rgba(15,23,42,0.14)] transition active:scale-95 hover:border-teal-400 hover:text-teal-700"
            >
              <Plus className="h-4 w-4 stroke-[2.5] text-teal-600" />
              <span>Transaction</span>
            </button>
          )}
        </div>
      )}

      {/* Floating 5-tab glass capsule */}
      <nav
        aria-label="Mobile Navigation"
        className="glass-nav pointer-events-auto grid w-full max-w-lg grid-cols-5 items-center rounded-full border border-slate-200/80 p-1.5 shadow-[0_8px_30px_rgba(15,23,42,0.14)]"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.key}
              href={item.href}
              aria-current={item.active ? "page" : undefined}
              className={`relative flex flex-col items-center justify-center gap-0.5 rounded-full py-1.5 text-[10px] font-semibold transition ${
                item.active
                  ? "bg-teal-600/12 text-teal-700 dark:bg-teal-500/20 dark:text-teal-300"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <span className="relative">
                <Icon
                  className={`h-[19px] w-[19px] ${
                    item.active ? "stroke-[2.3]" : "stroke-[1.9]"
                  }`}
                />
                {item.badge > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold leading-none text-white shadow-xs">
                    {item.badge > 99 ? "99+" : item.badge}
                  </span>
                )}
              </span>
              <span className="leading-tight">{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

/**
 * iOS-inspired Recent Plans bottom sheet (mirrors IMG_1346).
 */
export function PlanSwitcherSheet() {
  const { plan, allPlans, planSwitcherOpen, setPlanSwitcherOpen } = usePlan();
  const router = useRouter();
  const pathname = usePathname();
  const [creatingSample, setCreatingSample] = useState(false);

  useEffect(() => {
    setPlanSwitcherOpen(false);
  }, [pathname, setPlanSwitcherOpen]);

  if (!planSwitcherOpen) return null;

  const curMonth = currentMonthKey();

  const handleCreateSamplePlan = async () => {
    if (creatingSample) return;
    setCreatingSample(true);
    try {
      const res = await apiFetch<{ plan: { id: string } }>("/api/plans/sample", {
        method: "POST",
      });
      setPlanSwitcherOpen(false);
      router.push(`/plans/${res.plan.id}/home`);
      router.refresh();
    } finally {
      setCreatingSample(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center lg:hidden">
      <div
        className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px]"
        onClick={() => setPlanSwitcherOpen(false)}
      />
      <div
        role="dialog"
        aria-label="Recent Plans"
        className="relative z-10 w-full max-w-lg rounded-t-3xl border-t border-slate-200 bg-slate-50 px-5 pt-4 shadow-2xl"
        style={{ paddingBottom: "max(1.25rem, env(safe-area-inset-bottom))" }}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-300" />
        <div className="mb-4 flex items-center justify-between">
          <button
            type="button"
            aria-label="Close plan switcher"
            onClick={() => setPlanSwitcherOpen(false)}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-2xs"
          >
            <X className="h-4 w-4" />
          </button>
          <span className="text-sm font-bold text-slate-900">Recent Plans</span>
          <span className="w-9" />
        </div>

        <div className="max-h-[45dvh] divide-y divide-slate-100 overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xs">
          {allPlans.map((p) => {
            const active = p.id === plan.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setPlanSwitcherOpen(false);
                  router.push(
                    pathname.endsWith("/home")
                      ? `/plans/${p.id}/home`
                      : `/plans/${p.id}/budget/${curMonth}`,
                  );
                }}
                className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50 active:bg-slate-100"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                      active
                        ? "bg-teal-600 text-white"
                        : "bg-teal-50 text-teal-700"
                    }`}
                  >
                    <Wallet className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-slate-900">
                      {p.name}
                    </div>
                    <div className="text-xs text-slate-500">
                      {p.currencyCode}
                      {p.isArchived ? " • Archived" : ""}
                    </div>
                  </div>
                </div>
                {active && (
                  <Check className="h-5 w-5 shrink-0 text-teal-600" />
                )}
              </button>
            );
          })}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={creatingSample}
            onClick={() => void handleCreateSamplePlan()}
            className="inline-flex items-center justify-center gap-2 rounded-full border border-slate-200 bg-white py-3 text-sm font-semibold text-teal-700 shadow-2xs transition hover:bg-teal-50 disabled:opacity-50"
          >
            <FlaskConical className="h-4 w-4" />
            {creatingSample ? "Creating..." : "Demo Plan"}
          </button>
          <button
            type="button"
            onClick={() => {
              setPlanSwitcherOpen(false);
              router.push("/plans");
            }}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-teal-600 py-3 text-sm font-semibold text-white shadow-2xs transition hover:bg-teal-700"
          >
            <FolderOpen className="h-4 w-4" />
            See All / New
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Reusable iOS-style "..." overflow menu for mobile/tablet screen headers (mirrors IMG_1347).
 */
export function MobileMoreMenu({
  extraItems,
  buttonClassName,
}: {
  extraItems?: React.ReactNode;
  buttonClassName?: string;
}) {
  const {
    user,
    plan,
    hideAmounts,
    toggleHideAmounts,
    setPlanSwitcherOpen,
    openPlanSettings,
    openSharePlan,
    openManagePayees,
    openEditFlags,
    openDisplayOptions,
    openFreshStart,
  } = usePlan();
  const router = useRouter();
  const pathname = usePathname();
  const { canInstall, triggerInstall } = usePwaInstall();

  const handleLogout = async () => {
    await performClientLogout();
    router.push("/login");
    router.refresh();
  };

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label="More options"
          className={
            buttonClassName ??
            "flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-2xs transition hover:bg-slate-50 active:scale-95"
          }
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          sideOffset={8}
          align="end"
          className="z-50 max-h-[75dvh] w-64 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-1.5 text-slate-900 shadow-2xl"
        >
          {extraItems && (
            <>
              {extraItems}
              <DropdownMenu.Separator className="my-1.5 h-px bg-slate-200" />
            </>
          )}

          <DropdownMenu.Item
            onSelect={() => setPlanSwitcherOpen(true)}
            className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium outline-none hover:bg-slate-100"
          >
            <FolderOpen className="h-4 w-4 text-slate-500" />
            Switch / Open Plan
          </DropdownMenu.Item>

          {canInstall && (
            <DropdownMenu.Item
              onSelect={() => void triggerInstall()}
              className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold text-teal-700 outline-none hover:bg-teal-50"
            >
              <Smartphone className="h-4 w-4 text-teal-600" />
              Install App
            </DropdownMenu.Item>
          )}

          <DropdownMenu.Item
            onSelect={toggleHideAmounts}
            className="flex cursor-pointer items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium outline-none hover:bg-slate-100"
          >
            <span className="flex items-center gap-2.5">
              {hideAmounts ? (
                <Eye className="h-4 w-4 text-teal-600" />
              ) : (
                <EyeOff className="h-4 w-4 text-slate-500" />
              )}
              Hide Amounts
            </span>
            <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-bold uppercase text-teal-700">
              {hideAmounts ? "On" : "Off"}
            </span>
          </DropdownMenu.Item>

          <DropdownMenu.Item
            onSelect={openDisplayOptions}
            className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium outline-none hover:bg-slate-100"
          >
            <Palette className="h-4 w-4 text-slate-500" />
            Display Options
          </DropdownMenu.Item>

          <DropdownMenu.Separator className="my-1.5 h-px bg-slate-200" />

          <DropdownMenu.Item
            onSelect={openPlanSettings}
            className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium outline-none hover:bg-slate-100"
          >
            <Settings className="h-4 w-4 text-slate-500" />
            Plan Settings
          </DropdownMenu.Item>

          <DropdownMenu.Item
            onSelect={openSharePlan}
            className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium outline-none hover:bg-slate-100"
          >
            <UserPlus className="h-4 w-4 text-teal-600" />
            Share Plan
          </DropdownMenu.Item>

          <DropdownMenu.Item
            onSelect={openManagePayees}
            className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium outline-none hover:bg-slate-100"
          >
            <Users className="h-4 w-4 text-slate-500" />
            Manage Payees
          </DropdownMenu.Item>

          <DropdownMenu.Item
            onSelect={openEditFlags}
            className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium outline-none hover:bg-slate-100"
          >
            <Flag className="h-4 w-4 text-slate-500" />
            Edit Flags
          </DropdownMenu.Item>

          <DropdownMenu.Item asChild>
            <a
              href={`/api/plans/${plan.id}/export`}
              download
              className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium outline-none hover:bg-slate-100"
            >
              <Download className="h-4 w-4 text-slate-500" />
              Export CSV (ZIP)
            </a>
          </DropdownMenu.Item>

          <DropdownMenu.Item asChild>
            <a
              href={`/api/plans/${plan.id}/backup`}
              download
              className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium outline-none hover:bg-slate-100"
            >
              <Download className="h-4 w-4 text-teal-600" />
              Export Full Backup
            </a>
          </DropdownMenu.Item>

          <DropdownMenu.Item
            onSelect={openFreshStart}
            className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium outline-none hover:bg-slate-100"
          >
            <Sparkles className="h-4 w-4 text-teal-600" />
            Make a Fresh Start
          </DropdownMenu.Item>

          <DropdownMenu.Separator className="my-1.5 h-px bg-slate-200" />

          <DropdownMenu.Item
            onSelect={() =>
              router.push(`/settings?returnTo=${encodeURIComponent(pathname)}`)
            }
            className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 outline-none hover:bg-slate-100"
          >
            <UserCog className="h-4 w-4 text-teal-600" />
            Account Settings
          </DropdownMenu.Item>

          {user.isAdmin && (
            <DropdownMenu.Item
              onSelect={() =>
                router.push(
                  `/settings?tab=admin&returnTo=${encodeURIComponent(pathname)}`,
                )
              }
              className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-teal-700 outline-none hover:bg-teal-50"
            >
              <Shield className="h-4 w-4 text-teal-600" />
              Manage Users (Admin)
            </DropdownMenu.Item>
          )}

          <DropdownMenu.Item
            onSelect={() => void handleLogout()}
            className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-rose-600 outline-none hover:bg-rose-50"
          >
            <LogOut className="h-4 w-4" />
            Log Out
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function MobileDrawer() {
  const { mobileDrawerOpen, setMobileDrawerOpen } = usePlan();
  const pathname = usePathname();

  useEffect(() => {
    setMobileDrawerOpen(false);
  }, [pathname, setMobileDrawerOpen]);

  if (!mobileDrawerOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex lg:hidden">
      <div
        className="fixed inset-0 bg-slate-950/60 backdrop-blur-[1px]"
        onClick={() => setMobileDrawerOpen(false)}
      />
      <div className="relative z-10 flex h-full w-72 max-w-[85vw]">
        <AppSidebar inDrawer onNavigate={() => setMobileDrawerOpen(false)} />
        <button
          type="button"
          aria-label="Close navigation menu"
          onClick={() => setMobileDrawerOpen(false)}
          className="absolute top-3 -right-10 flex h-8 w-8 items-center justify-center rounded-full bg-slate-900/90 text-white shadow"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
