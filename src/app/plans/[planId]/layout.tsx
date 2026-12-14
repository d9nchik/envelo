import React from "react";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import {
  getFlagLabels,
  listUserPlans,
  toPlanDTO,
} from "@/server/services/plan.service";
import { listAccountsWithBalances } from "@/server/services/account.service";
import { isClientPerfTelemetryEnabled } from "@/server/services/perf.service";
import { PlanProvider } from "@/components/shell/PlanProvider";
import { PerfTelemetryBridge } from "@/components/shell/PerfTelemetryBridge";
import { AppSidebar } from "@/components/shell/AppSidebar";
import {
  MobileBottomNav,
  MobileDrawer,
  PlanSwitcherSheet,
} from "@/components/shell/MobileNavShell";

export default async function PlanShellLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ planId: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { planId } = await params;

  let plan;
  try {
    const access = await requirePlanAccess(user.id, planId);
    plan = toPlanDTO(access.plan);
  } catch {
    redirect("/plans");
  }

  const [allPlans, accounts, flagLabels, remotePerfEnabled] = await Promise.all([
    listUserPlans(user.id),
    listAccountsWithBalances(planId),
    getFlagLabels(planId),
    isClientPerfTelemetryEnabled(),
  ]);

  return (
    <PlanProvider
      user={user}
      initialPlan={plan}
      initialAllPlans={allPlans}
      initialAccounts={accounts}
      initialFlagLabels={flagLabels}
    >
      <PerfTelemetryBridge enabled={remotePerfEnabled} />
      <div className="flex h-dvh w-screen flex-col overflow-hidden bg-slate-50 lg:flex-row">
        <AppSidebar />
        <MobileDrawer />
        <PlanSwitcherSheet />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {children}
        </div>
        <MobileBottomNav />
      </div>
    </PlanProvider>
  );
}
