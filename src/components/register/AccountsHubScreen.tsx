"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  Archive,
  Banknote,
  ChevronDown,
  ChevronRight,
  CreditCard,
  Landmark,
  Pencil,
  Plus,
  PlusCircle,
  Star,
  TrendingUp,
} from "lucide-react";
import { usePlan } from "@/components/shell/PlanProvider";
import { MobileMoreMenu } from "@/components/shell/MobileNavShell";
import { formatMoney } from "@/domain/formatting";
import type { SidebarAccountDTO } from "@/lib/types";

function AccountIcon({ group }: { group: SidebarAccountDTO["accountGroup"] }) {
  switch (group) {
    case "credit":
      return (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300">
          <CreditCard className="h-4 w-4" />
        </span>
      );
    case "loan":
      return (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-300">
          <Landmark className="h-4 w-4" />
        </span>
      );
    case "tracking":
      return (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          <TrendingUp className="h-4 w-4" />
        </span>
      );
    default:
      return (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
          <Banknote className="h-4 w-4" />
        </span>
      );
  }
}

export function AccountsHubScreen() {
  const { plan, accounts, openAddAccount, openEditAccount } = usePlan();

  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    starred: true,
    cash: true,
    credit: true,
    loan: true,
    tracking: true,
    closed: false,
  });

  const toggleSection = (key: string) =>
    setOpenSections((prev) => ({ ...prev, [key]: !(prev[key] ?? true) }));

  const grouped = useMemo(() => {
    const open = accounts.filter((a) => !a.closed);
    const closed = accounts.filter((a) => a.closed);
    return {
      starred: open.filter((a) => a.starred),
      cash: open.filter((a) => a.accountGroup === "cash"),
      credit: open.filter((a) => a.accountGroup === "credit"),
      loan: open.filter((a) => a.accountGroup === "loan"),
      tracking: open.filter((a) => a.accountGroup === "tracking"),
      closed,
    };
  }, [accounts]);

  const sections: Array<{
    key: string;
    label: string;
    items: SidebarAccountDTO[];
    isStarred?: boolean;
  }> = [
    ...(grouped.starred.length > 0
      ? [
          {
            key: "starred",
            label: "Starred",
            items: grouped.starred,
            isStarred: true,
          },
        ]
      : []),
    { key: "cash", label: "Cash", items: grouped.cash },
    ...(grouped.credit.length > 0
      ? [{ key: "credit", label: "Credit", items: grouped.credit }]
      : []),
    ...(grouped.loan.length > 0
      ? [{ key: "loan", label: "Loans", items: grouped.loan }]
      : []),
    ...(grouped.tracking.length > 0
      ? [{ key: "tracking", label: "Tracking", items: grouped.tracking }]
      : []),
  ];

  const renderAccountRow = (acc: SidebarAccountDTO, keyPrefix: string) => {
    const bal = BigInt(acc.workingBalance);
    const attention = acc.attentionCount ?? 0;

    return (
      <div
        key={`${keyPrefix}-${acc.id}`}
        className="flex items-center gap-2 px-3.5 py-3 transition hover:bg-slate-50 active:bg-slate-100"
      >
        <Link
          href={`/plans/${plan.id}/accounts/${acc.id}`}
          className="flex min-w-0 flex-1 items-center gap-3"
        >
          <div className="relative flex items-center">
            {attention > 0 && (
              <span
                title={`${attention} transaction(s) need review`}
                className="mr-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-teal-600"
              />
            )}
            <AccountIcon group={acc.accountGroup} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="line-clamp-2 text-sm font-semibold leading-snug text-slate-900">
              {acc.name}
            </div>
            {attention > 0 && (
              <div className="mt-0.5 text-[11px] font-medium text-teal-700">
                {attention} to review
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <span
              data-money="true"
              className={`text-sm font-bold tabular-nums ${
                bal < 0n
                  ? "text-rose-600"
                  : bal > 0n
                    ? "text-emerald-700"
                    : "text-slate-600"
              }`}
            >
              {formatMoney(bal, plan)}
            </span>
            <ChevronRight className="h-4 w-4 text-slate-300" />
          </div>
        </Link>

        <button
          type="button"
          onClick={() => openEditAccount(acc)}
          aria-label={`Edit ${acc.name}`}
          title={`Edit ${acc.name}`}
          className="shrink-0 rounded-full p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-slate-50">
      {/* Crisp Opaque Top Header (no blur wash on iPad PWA) */}
      <header className="safe-pt-cozy shrink-0 border-b border-slate-200/80 bg-slate-50 px-4 pb-3 md:px-8">
        <div className="mx-auto max-w-5xl">
          <div className="flex items-center justify-end gap-2">
            <div className="inline-flex items-center rounded-full border border-slate-200 bg-white p-0.5 shadow-2xs">
              <button
                type="button"
                onClick={openAddAccount}
                aria-label="Add Account"
                className="flex h-8 w-9 items-center justify-center rounded-full text-slate-700 transition hover:bg-slate-100 active:scale-95"
              >
                <Plus className="h-4 w-4" />
              </button>
              <span className="h-4 w-px bg-slate-200" />
              <MobileMoreMenu buttonClassName="flex h-8 w-9 items-center justify-center rounded-full text-slate-700 transition hover:bg-slate-100 active:scale-95" />
            </div>
          </div>
          <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-slate-900">
            Accounts
          </h1>
        </div>
      </header>

      {/* Account Groups */}
      <div className="safe-pb-nav flex-1 overflow-y-auto px-4 pt-4 md:px-8 md:pt-6 lg:pb-10">
        <div className="mx-auto w-full max-w-5xl space-y-5">
        {accounts.length === 0 ? (
          <div className="rounded-3xl border border-slate-200 bg-white px-6 py-12 text-center shadow-2xs">
            <Landmark className="mx-auto h-10 w-10 text-teal-600" />
            <h2 className="mt-3 text-base font-bold text-slate-900">
              No accounts yet
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Add your checking, savings, cash, credit cards, or tracking
              accounts to start budgeting.
            </p>
            <button
              type="button"
              onClick={openAddAccount}
              className="mt-4 inline-flex items-center gap-2 rounded-full bg-teal-600 px-5 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-teal-700"
            >
              <PlusCircle className="h-4 w-4" />
              Add Account
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:items-start">
            {sections.map((section) => {
              const isOpen = openSections[section.key] ?? true;
              const subtotal = section.items.reduce(
                (acc, item) => acc + BigInt(item.workingBalance),
                0n,
              );
              return (
                <section key={section.key}>
                  <button
                    type="button"
                    onClick={() => toggleSection(section.key)}
                    className="mb-2 flex w-full items-center justify-between px-1 text-left"
                  >
                    <span className="flex items-center gap-1.5 text-base font-bold text-slate-900">
                      {isOpen ? (
                        <ChevronDown className="h-4 w-4 text-slate-500" />
                      ) : (
                        <ChevronRight className="h-4 w-4 text-slate-500" />
                      )}
                      {section.isStarred && (
                        <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                      )}
                      {section.label}
                    </span>
                    <span
                      data-money="true"
                      className={`text-sm font-bold tabular-nums ${
                        subtotal < 0n ? "text-rose-600" : "text-slate-700"
                      }`}
                    >
                      {formatMoney(subtotal, plan)}
                    </span>
                  </button>

                  {isOpen && (
                    <div className="divide-y divide-slate-100 overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-2xs">
                      {section.items.length === 0 ? (
                        <div className="px-4 py-4 text-xs italic text-slate-400">
                          No accounts in this group
                        </div>
                      ) : (
                        section.items.map((acc) =>
                          renderAccountRow(acc, section.key),
                        )
                      )}
                    </div>
                  )}
                </section>
              );
            })}

            {/* Closed Accounts Collapsible Card */}
            {grouped.closed.length > 0 && (
              <section className="md:col-span-2">
                <button
                  type="button"
                  onClick={() => toggleSection("closed")}
                  className="mb-2 flex w-full items-center justify-between px-1 text-left"
                >
                  <span className="flex items-center gap-1.5 text-base font-bold text-slate-900">
                    {openSections.closed ? (
                      <ChevronDown className="h-4 w-4 text-slate-500" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-slate-500" />
                    )}
                    Closed
                  </span>
                </button>

                {!openSections.closed ? (
                  <button
                    type="button"
                    onClick={() => toggleSection("closed")}
                    className="flex w-full items-center justify-between rounded-3xl border border-slate-200/80 bg-white px-4 py-4 text-sm font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50"
                  >
                    <span className="flex items-center gap-2.5">
                      <Archive className="h-4 w-4 text-slate-400" />
                      {grouped.closed.length} closed{" "}
                      {grouped.closed.length === 1 ? "account" : "accounts"}
                    </span>
                    <ChevronRight className="h-4 w-4 text-slate-400" />
                  </button>
                ) : (
                  <div className="divide-y divide-slate-100 overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-2xs">
                    {grouped.closed.map((acc) => renderAccountRow(acc, "closed"))}
                  </div>
                )}
              </section>
            )}
          </div>
        )}

        {/* Bottom Action Buttons (like IMG_1369) */}
        {accounts.length > 0 && (
          <div className="space-y-2.5 pt-2">
            <button
              type="button"
              onClick={openAddAccount}
              className="flex w-full items-center justify-center gap-2 rounded-full bg-slate-200/80 py-3.5 text-sm font-bold text-teal-700 transition hover:bg-slate-200 active:scale-[0.99] dark:bg-slate-800 dark:text-teal-300"
            >
              <PlusCircle className="h-4 w-4" />
              Add Account
            </button>
            <Link
              href={`/plans/${plan.id}/accounts`}
              className="flex w-full items-center justify-center gap-2 rounded-full border border-slate-200 bg-white py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <Banknote className="h-4 w-4 text-teal-600" />
              View All Transactions
            </Link>
          </div>
        )}
        </div>
      </div>
    </div>
  );
}
