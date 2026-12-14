import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { listUserPlans } from "@/server/services/plan.service";
import {
  getDefaultPlanPath,
  isMobileRequestHeaders,
} from "@/lib/plan-landing";

export default async function HomePage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }
  const [plans, headerList] = await Promise.all([
    listUserPlans(user.id),
    headers(),
  ]);
  if (plans.length > 0) {
    const isMobile = isMobileRequestHeaders(headerList);
    redirect(getDefaultPlanPath(plans[0]!.id, { isMobile }));
  }
  redirect("/plans");
}
