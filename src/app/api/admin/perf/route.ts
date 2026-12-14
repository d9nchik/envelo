import { z } from "zod";
import { requireAdmin } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import {
  clearClientPerfReports,
  getAdminPerfDashboard,
  setClientPerfTelemetryEnabled,
} from "@/server/services/perf.service";

const patchSchema = z.object({
  enabled: z.boolean(),
});

export async function GET() {
  try {
    await requireAdmin();
    const dashboard = await getAdminPerfDashboard();
    return jsonOk(dashboard);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    await requireAdmin();
    const body = patchSchema.parse(await request.json());
    await setClientPerfTelemetryEnabled(body.enabled);
    const dashboard = await getAdminPerfDashboard();
    return jsonOk(dashboard);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    await requireAdmin();
    const cleared = await clearClientPerfReports();
    const dashboard = await getAdminPerfDashboard();
    return jsonOk({ ...dashboard, deletedCount: cleared.deletedCount });
  } catch (err) {
    return handleRouteError(err);
  }
}
