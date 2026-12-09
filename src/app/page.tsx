import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { listUserPlans } from "@/server/services/plan.service";
import { currentMonthKey } from "@/domain/formatting";

export default async function HomePage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }
  const plans = await listUserPlans(user.id);
  if (plans.length > 0) {
    redirect(`/plans/${plans[0]!.id}/budget/${currentMonthKey()}`);
  }
  redirect("/plans");
}
