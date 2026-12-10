"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Landmark,
  LayoutGrid,
  Menu,
  Plus,
  Wallet,
  X,
} from "lucide-react";
import { usePlan } from "./PlanProvider";
import { AppSidebar } from "./AppSidebar";
import { currentMonthKey } from "@/domain/formatting";

export function MobileTopBar() {
  const { plan, setMobileDrawerOpen, openQuickAdd } = usePlan();
  return (
    <div className="flex h-12 shrink-0 items-center justify-between border-b border-slate-800 bg-slate-900 px-3 text-white md:hidden">
      <button
        type="button"
        aria-label="Open navigation menu"
        onClick={() => setMobileDrawerOpen(true)}
        className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
      >
        <Menu className="h-5 w-5" />
      </button>

      <div className="flex min-w-0 items-center gap-2">
        <div className="flex h-6 w-6 items-center justify-center rounded-md bg-teal-600 text-white">
          <Wallet className="h-3.5 w-3.5" />
        </div>
        <span className="truncate text-sm font-bold">{plan.name}</span>
      </div>

      <button
        type="button"
        aria-label="Quick add transaction"
        onClick={openQuickAdd}
        className="rounded-lg bg-teal-600 p-1.5 text-white hover:bg-teal-500"
      >
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );
}

export function MobileBottomNav() {
  const { plan, openQuickAdd, setMobileDrawerOpen } = usePlan();
  const pathname = usePathname();
  const curMonth = currentMonthKey();

  const isPlan = pathname.includes("/budget/");
  const isAccounts = pathname.includes("/accounts");
  const isReflect = pathname.includes("/reflect");

  return (
    <nav
      aria-label="Mobile Navigation"
      className="fixed right-0 bottom-0 left-0 z-40 flex h-14 items-center justify-around border-t border-slate-200 bg-white px-2 pb-[env(safe-area-inset-bottom)] shadow-lg md:hidden"
    >
      <Link
        href={`/plans/${plan.id}/budget/${curMonth}`}
        className={`flex flex-col items-center gap-0.5 px-3 py-1 text-[10px] font-semibold ${
          isPlan ? "text-teal-700" : "text-slate-500"
        }`}
      >
        <LayoutGrid className="h-5 w-5" />
        Plan
      </Link>

      <Link
        href={`/plans/${plan.id}/accounts`}
        className={`flex flex-col items-center gap-0.5 px-3 py-1 text-[10px] font-semibold ${
          isAccounts ? "text-teal-700" : "text-slate-500"
        }`}
      >
        <Landmark className="h-5 w-5" />
        Accounts
      </Link>

      <button
        type="button"
        onClick={openQuickAdd}
        aria-label="Add Transaction"
        className="-mt-4 flex h-11 w-11 items-center justify-center rounded-full bg-teal-600 text-white shadow-md transition active:scale-95"
      >
        <Plus className="h-5 w-5" />
      </button>

      <Link
        href={`/plans/${plan.id}/reflect/spending-breakdown`}
        className={`flex flex-col items-center gap-0.5 px-3 py-1 text-[10px] font-semibold ${
          isReflect ? "text-teal-700" : "text-slate-500"
        }`}
      >
        <BarChart3 className="h-5 w-5" />
        Reflect
      </Link>

      <button
        type="button"
        onClick={() => setMobileDrawerOpen(true)}
        className="flex flex-col items-center gap-0.5 px-3 py-1 text-[10px] font-semibold text-slate-500"
      >
        <Menu className="h-5 w-5" />
        Menu
      </button>
    </nav>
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
    <div className="fixed inset-0 z-50 flex md:hidden">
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
          className="absolute top-2.5 -right-10 flex h-8 w-8 items-center justify-center rounded-full bg-slate-900/90 text-white shadow"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
