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
import { PlanProvider } from "@/components/shell/PlanProvider";
import { AppSidebar } from "@/components/shell/AppSidebar";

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

  const [allPlans, accounts, flagLabels] = await Promise.all([
    listUserPlans(user.id),
    listAccountsWithBalances(planId),
    getFlagLabels(planId),
  ]);

  return (
    <PlanProvider
      user={user}
      initialPlan={plan}
      initialAllPlans={allPlans}
      initialAccounts={accounts}
      initialFlagLabels={flagLabels}
    >
      <div className="flex h-screen w-screen overflow-hidden bg-slate-50">
        <AppSidebar />
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {children}
        </div>
      </div>
    </PlanProvider>
  );
}
