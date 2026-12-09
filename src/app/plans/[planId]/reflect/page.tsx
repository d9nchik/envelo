import { redirect } from "next/navigation";

export default async function ReflectIndexPage({
  params,
}: {
  params: Promise<{ planId: string }>;
}) {
  const { planId } = await params;
  redirect(`/plans/${planId}/reflect/spending-breakdown`);
}
