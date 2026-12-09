import { redirect } from "next/navigation";
import { currentMonthKey } from "@/domain/formatting";

export default async function PlanRootRedirect({
  params,
}: {
  params: Promise<{ planId: string }>;
}) {
  const { planId } = await params;
  redirect(`/plans/${planId}/budget/${currentMonthKey()}`);
}
