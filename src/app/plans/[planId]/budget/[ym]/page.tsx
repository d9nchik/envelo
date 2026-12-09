import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { getBudgetMonthView } from "@/server/services/budget.service";
import { currentMonthKey } from "@/domain/formatting";
import { BudgetScreen } from "@/components/budget/BudgetScreen";

export default async function BudgetMonthPage({
  params,
}: {
  params: Promise<{ planId: string; ym: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { planId, ym } = await params;
  await requirePlanAccess(user.id, planId);

  if (!/^\d{4}-\d{2}$/.test(ym)) {
    redirect(`/plans/${planId}/budget/${currentMonthKey()}`);
  }

  const initialBudget = await getBudgetMonthView(planId, ym);
  return <BudgetScreen initialBudget={initialBudget} />;
}
