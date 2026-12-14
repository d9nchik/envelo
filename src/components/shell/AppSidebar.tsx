"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  BarChart3,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  Flag,
  FlaskConical,
  GripVertical,
  Home,
  Keyboard,
  Landmark,
  LayoutGrid,
  LogOut,
  Palette,
  Pencil,
  Plus,
  Settings,
  Shield,
  Smartphone,
  Sparkles,
  Star,
  UserCog,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import { usePlan } from "./PlanProvider";
import { usePwaInstall } from "./PwaInstallPrompt";
import { OfflineStatusPill } from "./OfflineStatusPill";
import { currentMonthKey, formatMoney } from "@/domain/formatting";
import type { PlanDTO, SidebarAccountDTO } from "@/lib/types";
import { apiFetch } from "@/lib/client-api";
import { performClientLogout } from "@/lib/offline/logout";
import { useMediaQuery } from "@/lib/use-media-query";

const SortableSidebarAccountRow = React.memo(function SortableSidebarAccountRow({
  acc,
  plan,
  active,
  sortable,
  onEdit,
  onNavigate,
}: {
  acc: SidebarAccountDTO;
  plan: PlanDTO;
  active: boolean;
  sortable: boolean;
  onEdit: () => void;
  onNavigate?: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: acc.id,
    disabled: !sortable,
  });

  const bal = BigInt(acc.workingBalance);
  const attention = acc.attentionCount ?? 0;

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.5 : 1,
      }}
      className={`group flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs transition ${
        active
          ? "bg-teal-700/80 font-semibold text-white"
          : "text-slate-300 hover:bg-slate-800 hover:text-white"
      }`}
    >
      {sortable ? (
        <button
          type="button"
          aria-label={`Reorder ${acc.name}`}
          {...attributes}
          {...listeners}
          className="shrink-0 cursor-grab text-slate-600 opacity-0 transition group-hover:opacity-100 hover:text-slate-300 active:cursor-grabbing"
        >
          <GripVertical className="h-3 w-3" />
        </button>
      ) : (
        <span aria-hidden="true" className="h-3 w-3 shrink-0" />
      )}

      <Link
        href={`/plans/${plan.id}/accounts/${acc.id}`}
        onClick={onNavigate}
        className="flex min-w-0 flex-1 items-center justify-between gap-1.5"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {acc.accountGroup === "credit" && (
            <CreditCard className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          )}
          <span className="truncate">{acc.name}</span>
          {attention > 0 && (
            <span
              title={`${attention} transaction(s) need approval or categorization`}
              className="shrink-0 rounded-full bg-amber-400/90 px-1.5 py-0.2 text-[10px] font-bold text-slate-950"
            >
              {attention}
            </span>
          )}
        </span>
        <span
          data-money="true"
          className={`shrink-0 tabular-nums ${
            bal < 0n
              ? "text-rose-300"
              : active
                ? "text-white"
                : "text-slate-300"
          }`}
        >
          {formatMoney(bal, plan)}
        </span>
      </Link>

      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onEdit();
        }}
        title={`Edit ${acc.name}`}
        aria-label={`Edit ${acc.name}`}
        className="shrink-0 rounded p-0.5 text-slate-400 opacity-0 transition group-hover:opacity-100 hover:bg-slate-700 hover:text-white"
      >
        <Pencil className="h-3 w-3" />
      </button>
    </div>
  );
});

export function AppSidebar({
  inDrawer = false,
  onNavigate,
}: {
  inDrawer?: boolean;
  onNavigate?: () => void;
} = {}) {
  const isLgUp = useMediaQuery("(min-width: 1024px)", true);
  if (!inDrawer && !isLgUp) {
    return null;
  }
  return <AppSidebarInner inDrawer={inDrawer} onNavigate={onNavigate} />;
}

const AppSidebarInner = React.memo(function AppSidebarInner({
  inDrawer = false,
  onNavigate,
}: {
  inDrawer?: boolean;
  onNavigate?: () => void;
}) {
  const {
    user,
    plan,
    allPlans,
    accounts,
    hideAmounts,
    toggleHideAmounts,
    setAccounts,
    refreshAccounts,
    openPlanSettings,
    openAddAccount,
    openEditAccount,
    openManagePayees,
    openEditFlags,
    openDisplayOptions,
    openFreshStart,
    openShortcuts,
    openSharePlan,
  } = usePlan();
  const pathname = usePathname();
  const router = useRouter();
  const { canInstall, triggerInstall } = usePwaInstall();

  const [collapsed, setCollapsed] = useState(false);

  // On iPad landscape (1024px–1279px), default to compact rail so main content has full breathing room
  useEffect(() => {
    if (inDrawer) return;
    if (window.innerWidth >= 1024 && window.innerWidth < 1280) {
      setCollapsed(true);
    }
  }, [inDrawer]);
  const [creatingSample, setCreatingSample] = useState(false);
  const [sectionOpen, setSectionOpen] = useState<Record<string, boolean>>({
    STARRED: true,
    CASH: true,
    CREDIT: true,
    LOANS: true,
    TRACKING: true,
    CLOSED: false,
  });

  useEffect(() => {
    if (inDrawer) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (
        e.shiftKey &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        (e.code === "Period" || e.key === ">")
      ) {
        e.preventDefault();
        setCollapsed((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [inDrawer]);

  const curMonth = currentMonthKey();

  const openAccounts = accounts.filter((a) => !a.closed);
  const closedAccounts = accounts.filter((a) => a.closed);
  const starredAccounts = openAccounts.filter((a) => a.starred);
  const cashAccounts = openAccounts.filter((a) => a.accountGroup === "cash");
  const creditAccounts = openAccounts.filter((a) => a.accountGroup === "credit");
  const loanAccounts = openAccounts.filter((a) => a.accountGroup === "loan");
  const trackingAccounts = openAccounts.filter(
    (a) => a.accountGroup === "tracking",
  );

  const sections: Array<{
    key: string;
    label: string;
    items: SidebarAccountDTO[];
  }> = [
    ...(starredAccounts.length > 0
      ? [{ key: "STARRED", label: "STARRED", items: starredAccounts }]
      : []),
    { key: "CASH", label: "CASH", items: cashAccounts },
    ...(creditAccounts.length > 0
      ? [{ key: "CREDIT", label: "CREDIT", items: creditAccounts }]
      : []),
    ...(loanAccounts.length > 0
      ? [{ key: "LOANS", label: "LOANS", items: loanAccounts }]
      : []),
    ...(trackingAccounts.length > 0
      ? [{ key: "TRACKING", label: "TRACKING", items: trackingAccounts }]
      : []),
    ...(closedAccounts.length > 0
      ? [{ key: "CLOSED", label: "CLOSED", items: closedAccounts }]
      : []),
  ];

  const handleCreateSamplePlan = async () => {
    if (creatingSample) return;
    setCreatingSample(true);
    try {
      const res = await apiFetch<{ plan: { id: string } }>("/api/plans/sample", {
        method: "POST",
      });
      onNavigate?.();
      router.push(`/plans/${res.plan.id}/budget/${curMonth}`);
      router.refresh();
    } finally {
      setCreatingSample(false);
    }
  };

  const handleLogout = async () => {
    await performClientLogout();
    router.push("/login");
    router.refresh();
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );

  const handleReorderSection = async (
    sectionItems: SidebarAccountDTO[],
    event: DragEndEvent,
  ) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIdx = sectionItems.findIndex((a) => a.id === active.id);
    const newIdx = sectionItems.findIndex((a) => a.id === over.id);
    if (oldIdx < 0 || newIdx < 0) return;

    const prevAccounts = accounts;
    const reordered = arrayMove(sectionItems, oldIdx, newIdx);
    const sectionIdSet = new Set(sectionItems.map((a) => a.id));
    let cursor = 0;
    const optimisticAccounts = prevAccounts.map((acc) => {
      if (!sectionIdSet.has(acc.id)) return acc;
      const next = reordered[cursor++]!;
      return { ...next, sortOrder: cursor * 10 };
    });
    setAccounts(optimisticAccounts);

    try {
      const res = await apiFetch<{ accounts?: SidebarAccountDTO[] }>(
        `/api/plans/${plan.id}/accounts`,
        {
          method: "PATCH",
          body: JSON.stringify({ accountOrder: reordered.map((a) => a.id) }),
        },
      );
      if (res.accounts) {
        setAccounts(res.accounts);
      } else {
        await refreshAccounts();
      }
    } catch {
      setAccounts(prevAccounts);
    }
  };

  const isHomeActive = pathname === `/plans/${plan.id}/home`;
  const isPlanActive = pathname.includes("/budget/");
  const isReflectActive = pathname.includes("/reflect");
  const isAllAccountsActive = pathname === `/plans/${plan.id}/accounts`;

  if (collapsed && !inDrawer) {
    return (
      <aside className="safe-pt hidden h-dvh w-14 shrink-0 flex-col items-center justify-between border-r border-slate-800 bg-slate-900 pb-3 text-slate-200 lg:flex">
        <div className="flex flex-col items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-600 text-white">
            <Wallet className="h-5 w-5" />
          </div>
          <Link
            href={`/plans/${plan.id}/home`}
            title="Home"
            className={`rounded-lg p-2 transition ${
              isHomeActive ? "bg-teal-700 text-white" : "hover:bg-slate-800"
            }`}
          >
            <Home className="h-5 w-5" />
          </Link>
          <Link
            href={`/plans/${plan.id}/budget/${curMonth}`}
            title="Plan"
            className={`rounded-lg p-2 transition ${
              isPlanActive ? "bg-teal-700 text-white" : "hover:bg-slate-800"
            }`}
          >
            <LayoutGrid className="h-5 w-5" />
          </Link>
          <Link
            href={`/plans/${plan.id}/reflect/spending-breakdown`}
            title="Reflect"
            className={`rounded-lg p-2 transition ${
              isReflectActive ? "bg-teal-700 text-white" : "hover:bg-slate-800"
            }`}
          >
            <BarChart3 className="h-5 w-5" />
          </Link>
          <Link
            href={`/plans/${plan.id}/accounts`}
            title="All Accounts"
            className={`rounded-lg p-2 transition ${
              isAllAccountsActive ? "bg-teal-700 text-white" : "hover:bg-slate-800"
            }`}
          >
            <Landmark className="h-5 w-5" />
          </Link>
        </div>

        <button
          type="button"
          onClick={() => setCollapsed(false)}
          title="Expand Sidebar (Shift+.)"
          className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </aside>
    );
  }

  return (
    <aside
      className={
        inDrawer
          ? "flex h-full w-full flex-col border-r border-slate-800 bg-slate-900 text-slate-100"
          : "hidden h-dvh w-64 shrink-0 flex-col border-r border-slate-800 bg-slate-900 text-slate-100 lg:flex"
      }
    >
      {/* Top Plan Switcher + Full Settings Menu */}
      <div className="safe-pt flex items-center justify-between gap-1 border-b border-slate-800 px-3 pb-3">
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left transition hover:bg-slate-800"
            >
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-teal-600 text-white">
                <Wallet className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-white">
                  {plan.name}
                </div>
                <div className="truncate text-[11px] text-slate-400">
                  {plan.currencyCode}
                  {plan.isArchived ? " • Archived" : ""}
                </div>
              </div>
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              sideOffset={6}
              align="start"
              className="z-50 w-64 rounded-xl border border-slate-200 bg-white p-1.5 text-slate-900 shadow-xl"
            >
              <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Recent Plans
              </div>
              {allPlans.map((p) => (
                <DropdownMenu.Item
                  key={p.id}
                  onSelect={() => {
                    onNavigate?.();
                    router.push(`/plans/${p.id}/budget/${curMonth}`);
                  }}
                  className={`flex cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-sm outline-none hover:bg-slate-100 ${
                    p.id === plan.id
                      ? "bg-teal-50 font-semibold text-teal-800"
                      : ""
                  }`}
                >
                  <span className="truncate">
                    {p.name}
                    {p.isArchived ? " (Archived)" : ""}
                  </span>
                  <span className="text-xs text-slate-400">{p.currencyCode}</span>
                </DropdownMenu.Item>
              ))}
              <DropdownMenu.Separator className="my-1.5 h-px bg-slate-200" />
              <DropdownMenu.Item
                disabled={creatingSample}
                onSelect={() => {
                  void handleCreateSamplePlan();
                }}
                className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium text-slate-700 outline-none hover:bg-slate-100 disabled:opacity-50"
              >
                <FlaskConical className="h-4 w-4 text-teal-600" />
                {creatingSample
                  ? "Creating Test Plan..."
                  : "Create Test Plan (Demo)"}
              </DropdownMenu.Item>
              <DropdownMenu.Item
                onSelect={() => {
                  onNavigate?.();
                  router.push("/plans");
                }}
                className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium text-teal-700 outline-none hover:bg-slate-100"
              >
                <Plus className="h-4 w-4" />
                New Plan / View All Plans
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>

        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              aria-label="Settings"
              className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-800 hover:text-white"
            >
              <Settings className="h-4 w-4" />
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              sideOffset={6}
              align="end"
              className="z-50 w-60 rounded-xl border border-slate-200 bg-white p-1.5 text-slate-900 shadow-xl"
            >
              <div className="border-b border-slate-100 px-2.5 py-2">
                <div className="truncate text-xs font-semibold text-slate-900">
                  {user.displayName}
                </div>
                <div className="truncate text-[11px] text-slate-500">
                  {user.email}
                </div>
              </div>

              <DropdownMenu.Item
                onSelect={() => {
                  onNavigate?.();
                  openPlanSettings();
                }}
                className="mt-1 flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none hover:bg-slate-100"
              >
                <Settings className="h-3.5 w-3.5 text-slate-500" />
                Plan Settings
              </DropdownMenu.Item>
              <DropdownMenu.Item
                onSelect={() => {
                  onNavigate?.();
                  openSharePlan();
                }}
                className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none hover:bg-slate-100"
              >
                <UserPlus className="h-3.5 w-3.5 text-teal-600" />
                Share Plan
              </DropdownMenu.Item>
              <DropdownMenu.Item
                onSelect={() => {
                  onNavigate?.();
                  openManagePayees();
                }}
                className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none hover:bg-slate-100"
              >
                <Users className="h-3.5 w-3.5 text-slate-500" />
                Manage Payees
              </DropdownMenu.Item>
              <DropdownMenu.Item
                onSelect={() => {
                  onNavigate?.();
                  openEditFlags();
                }}
                className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none hover:bg-slate-100"
              >
                <Flag className="h-3.5 w-3.5 text-slate-500" />
                Edit Flags
              </DropdownMenu.Item>
              <DropdownMenu.Item
                onSelect={() => {
                  onNavigate?.();
                  openDisplayOptions();
                }}
                className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none hover:bg-slate-100"
              >
                <Palette className="h-3.5 w-3.5 text-slate-500" />
                Display Options
              </DropdownMenu.Item>
              <DropdownMenu.Item asChild>
                <a
                  href={`/api/plans/${plan.id}/export`}
                  download
                  onClick={() => onNavigate?.()}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none hover:bg-slate-100"
                >
                  <Download className="h-3.5 w-3.5 text-slate-500" />
                  Export Plan (CSV ZIP)
                </a>
              </DropdownMenu.Item>
              <DropdownMenu.Item asChild>
                <a
                  href={`/api/plans/${plan.id}/backup`}
                  download
                  onClick={() => onNavigate?.()}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none hover:bg-slate-100"
                >
                  <Download className="h-3.5 w-3.5 text-teal-600" />
                  Export Full Backup (.json.gz)
                </a>
              </DropdownMenu.Item>
              <DropdownMenu.Item
                onSelect={() => {
                  onNavigate?.();
                  openFreshStart();
                }}
                className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none hover:bg-slate-100"
              >
                <Sparkles className="h-3.5 w-3.5 text-teal-600" />
                Make a Fresh Start
              </DropdownMenu.Item>

              <DropdownMenu.Separator className="my-1 h-px bg-slate-200" />

              <DropdownMenu.Item
                onSelect={() => {
                  onNavigate?.();
                  router.push(
                    `/settings?returnTo=${encodeURIComponent(pathname)}`,
                  );
                }}
                className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 outline-none hover:bg-slate-100"
              >
                <UserCog className="h-3.5 w-3.5 text-teal-600" />
                Account Settings
              </DropdownMenu.Item>
              {user.isAdmin && (
                <DropdownMenu.Item
                  onSelect={() => {
                    onNavigate?.();
                    router.push(
                      `/settings?tab=admin&returnTo=${encodeURIComponent(pathname)}`,
                    );
                  }}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-teal-700 outline-none hover:bg-teal-50"
                >
                  <Shield className="h-3.5 w-3.5 text-teal-600" />
                  Manage Users (Admin)
                </DropdownMenu.Item>
              )}

              <DropdownMenu.Separator className="my-1 h-px bg-slate-200" />

              <DropdownMenu.Item
                onSelect={toggleHideAmounts}
                className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none hover:bg-slate-100"
              >
                <span className="flex items-center gap-2">
                  {hideAmounts ? (
                    <Eye className="h-3.5 w-3.5 text-teal-600" />
                  ) : (
                    <EyeOff className="h-3.5 w-3.5 text-slate-500" />
                  )}
                  Hide Amounts
                </span>
                <span className="text-[10px] font-bold uppercase text-teal-700">
                  {hideAmounts ? "On" : "Off"}
                </span>
              </DropdownMenu.Item>

              <DropdownMenu.Item
                onSelect={() => {
                  onNavigate?.();
                  openShortcuts();
                }}
                className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none hover:bg-slate-100"
              >
                <span className="flex items-center gap-2">
                  <Keyboard className="h-3.5 w-3.5 text-slate-500" />
                  Keyboard Shortcuts
                </span>
                <kbd className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px]">
                  ?
                </kbd>
              </DropdownMenu.Item>

              <DropdownMenu.Item
                onSelect={() => {
                  onNavigate?.();
                  router.push("/plans");
                }}
                className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none hover:bg-slate-100"
              >
                <Wallet className="h-3.5 w-3.5 text-slate-500" />
                View All Plans
              </DropdownMenu.Item>

              {canInstall && (
                <DropdownMenu.Item
                  onSelect={() => {
                    onNavigate?.();
                    void triggerInstall();
                  }}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-teal-700 outline-none hover:bg-teal-50"
                >
                  <Smartphone className="h-3.5 w-3.5 text-teal-600" />
                  Install App
                </DropdownMenu.Item>
              )}

              <DropdownMenu.Separator className="my-1 h-px bg-slate-200" />

              <DropdownMenu.Item
                onSelect={handleLogout}
                className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-red-600 outline-none hover:bg-red-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                Log Out
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>

      {/* Primary Navigation */}
      <nav className="space-y-0.5 px-2.5 py-3">
        <Link
          href={`/plans/${plan.id}/home`}
          onClick={() => onNavigate?.()}
          className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
            isHomeActive
              ? "bg-teal-600 text-white shadow-sm"
              : "text-slate-300 hover:bg-slate-800 hover:text-white"
          }`}
        >
          <Home className="h-4 w-4" />
          Home
        </Link>
        <Link
          href={`/plans/${plan.id}/budget/${curMonth}`}
          onClick={() => onNavigate?.()}
          className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
            isPlanActive
              ? "bg-teal-600 text-white shadow-sm"
              : "text-slate-300 hover:bg-slate-800 hover:text-white"
          }`}
        >
          <LayoutGrid className="h-4 w-4" />
          Plan
        </Link>
        <Link
          href={`/plans/${plan.id}/reflect/spending-breakdown`}
          onClick={() => onNavigate?.()}
          className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
            isReflectActive
              ? "bg-teal-600 text-white shadow-sm"
              : "text-slate-300 hover:bg-slate-800 hover:text-white"
          }`}
        >
          <BarChart3 className="h-4 w-4" />
          Reflect
        </Link>
        <Link
          href={`/plans/${plan.id}/accounts`}
          onClick={() => onNavigate?.()}
          className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
            isAllAccountsActive
              ? "bg-teal-600 text-white shadow-sm"
              : "text-slate-300 hover:bg-slate-800 hover:text-white"
          }`}
        >
          <Landmark className="h-4 w-4" />
          All Accounts
        </Link>
      </nav>

      {/* Account Groups */}
      <div className="flex-1 overflow-y-auto px-2.5 pb-4">
        {sections.map((section) => {
          const isOpen = sectionOpen[section.key] ?? true;
          const subtotal = section.items.reduce(
            (acc, item) => acc + BigInt(item.workingBalance),
            0n,
          );
          return (
            <div key={section.key} className="mt-3">
              <button
                type="button"
                onClick={() =>
                  setSectionOpen((prev) => ({
                    ...prev,
                    [section.key]: !isOpen,
                  }))
                }
                className="flex w-full items-center justify-between rounded-md px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400 hover:bg-slate-800/70 hover:text-slate-200"
              >
                <span className="flex items-center gap-1">
                  {isOpen ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                  {section.key === "STARRED" && (
                    <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                  )}
                  {section.label}
                </span>
                <span
                  data-money="true"
                  className={`tabular-nums ${
                    subtotal < 0n ? "text-rose-400" : "text-slate-300"
                  }`}
                >
                  {formatMoney(subtotal, plan)}
                </span>
              </button>

              {isOpen && (
                <div className="mt-1 space-y-0.5">
                  {section.items.length === 0 ? (
                    <div className="px-3 py-1.5 text-xs italic text-slate-500">
                      No accounts yet
                    </div>
                  ) : (
                    <DndContext
                      sensors={sensors}
                      collisionDetection={closestCenter}
                      onDragEnd={(evt) =>
                        handleReorderSection(section.items, evt)
                      }
                    >
                      <SortableContext
                        items={section.items.map((a) => a.id)}
                        strategy={verticalListSortingStrategy}
                      >
                        {section.items.map((acc) => (
                          <SortableSidebarAccountRow
                            key={`${section.key}-${acc.id}`}
                            acc={acc}
                            plan={plan}
                            active={
                              pathname === `/plans/${plan.id}/accounts/${acc.id}`
                            }
                            sortable={
                              section.key !== "STARRED" &&
                              section.key !== "CLOSED"
                            }
                            onEdit={() => {
                              onNavigate?.();
                              openEditAccount(acc);
                            }}
                            onNavigate={onNavigate}
                          />
                        ))}
                      </SortableContext>
                    </DndContext>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Offline & Pending Sync Indicator */}
      <OfflineStatusPill variant="sidebar" />

      {/* Footer Actions */}
      <div className="flex items-center justify-between border-t border-slate-800 px-3 py-2.5">
        <button
          type="button"
          onClick={() => {
            onNavigate?.();
            openAddAccount();
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-700"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Account
        </button>

        <button
          type="button"
          onClick={() => setCollapsed(true)}
          title="Collapse Sidebar (Shift+.)"
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
      </div>
    </aside>
  );
});
