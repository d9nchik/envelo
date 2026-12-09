import { redirect } from "next/navigation";
import {
  ReflectScreen,
  type ReportType,
} from "@/components/reflect/ReflectScreen";

const VALID_REPORTS = new Set<ReportType>([
  "spending-breakdown",
  "spending-trends",
  "net-worth",
  "income-expense",
  "age-of-money",
]);

export default async function ReflectReportPage({
  params,
}: {
  params: Promise<{ planId: string; report: string }>;
}) {
  const { planId, report } = await params;
  if (!VALID_REPORTS.has(report as ReportType)) {
    redirect(`/plans/${planId}/reflect/spending-breakdown`);
  }
  return <ReflectScreen reportType={report as ReportType} />;
}
