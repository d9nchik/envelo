import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { getBudgetMonthView } from "@/server/services/budget.service";
import { currentMonthKey } from "@/domain/formatting";
import { HomeScreen } from "@/components/home/HomeScreen";

export default async function PlanHomePage({
  params,
}: {
  params: Promise<{ planId: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { planId } = await params;
  await requirePlanAccess(user.id, planId);

  const initialBudget = await getBudgetMonthView(planId, currentMonthKey());
  return <HomeScreen initialBudget={initialBudget} />;
}
