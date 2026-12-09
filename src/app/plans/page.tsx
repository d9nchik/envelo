import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { listUserPlans } from "@/server/services/plan.service";
import { PlansDirectoryClient } from "@/components/shell/PlansDirectoryClient";

export default async function PlansPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const plans = await listUserPlans(user.id);

  return <PlansDirectoryClient user={user} initialPlans={plans} />;
}
