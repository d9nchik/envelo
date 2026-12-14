import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { listUserPlans } from "@/server/services/plan.service";
import { isMobileRequestHeaders } from "@/lib/plan-landing";
import { PlansDirectoryClient } from "@/components/shell/PlansDirectoryClient";

export default async function PlansPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const [plans, headerList] = await Promise.all([
    listUserPlans(user.id),
    headers(),
  ]);

  return (
    <PlansDirectoryClient
      user={user}
      initialPlans={plans}
      initialIsMobile={isMobileRequestHeaders(headerList)}
    />
  );
}
