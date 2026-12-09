import { redirect } from "next/navigation";
import {
  ReflectScreen,
  type ReportType,
} from "@/components/reflect/ReflectScreen";

const VALID_REPORTS = new Set<ReportType>([
  "spending-breakdown",
  "net-worth",
  "income-expense",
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
