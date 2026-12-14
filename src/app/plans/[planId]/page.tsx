import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  getDefaultPlanPath,
  isMobileRequestHeaders,
} from "@/lib/plan-landing";

export default async function PlanRootRedirect({
  params,
}: {
  params: Promise<{ planId: string }>;
}) {
  const [{ planId }, headerList] = await Promise.all([params, headers()]);
  const isMobile = isMobileRequestHeaders(headerList);
  redirect(getDefaultPlanPath(planId, { isMobile }));
}
