import { NextResponse } from "next/server";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { handleRouteError } from "@/lib/http";
import { exportPlanBackup } from "@/server/services/backup.service";

export async function GET(
  request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    const user = await requireUser();
    const { planId } = await context.params;
    await requirePlanAccess(user.id, planId);

    const url = new URL(request.url);
    const format = url.searchParams.get("format");
    const { fileName, jsonFileName, gzipBytes, backup } =
      await exportPlanBackup(planId);

    if (format === "json") {
      return new NextResponse(JSON.stringify(backup, null, 2), {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="${jsonFileName}"`,
        },
      });
    }

    return new NextResponse(Buffer.from(gzipBytes), {
      headers: {
        "Content-Type": "application/gzip",
        "Content-Disposition": `attachment; filename="${fileName}"`,
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
