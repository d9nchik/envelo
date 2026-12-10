import { requireUser } from "@/lib/auth/session";
import { handleRouteError, HttpError, jsonOk } from "@/lib/http";
import {
  previewPlanBackup,
  restorePlanBackup,
} from "@/server/services/backup.service";

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const url = new URL(request.url);
    const contentType = request.headers.get("content-type") ?? "";

    let bytes: Uint8Array;
    let dryRun = url.searchParams.get("dryRun") === "true";
    let newPlanName: string | undefined;

    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const file = form.get("file");
      if (!(file instanceof File)) {
        throw new HttpError(400, "Please upload a backup file (.envelo.json or .envelo.json.gz)");
      }
      if (file.size > 25 * 1024 * 1024) {
        throw new HttpError(400, "Backup file exceeds 25 MB upload limit");
      }
      bytes = new Uint8Array(await file.arrayBuffer());
      if (form.get("dryRun") === "true") dryRun = true;
      const rawName = form.get("newPlanName");
      if (typeof rawName === "string" && rawName.trim()) {
        newPlanName = rawName.trim();
      }
    } else {
      const body = (await request.json()) as {
        backup?: unknown;
        dryRun?: boolean;
        newPlanName?: string;
      };
      if (typeof body.dryRun === "boolean") dryRun = body.dryRun;
      if (typeof body.newPlanName === "string" && body.newPlanName.trim()) {
        newPlanName = body.newPlanName.trim();
      }
      const payload = body.backup !== undefined ? body.backup : body;
      bytes = new TextEncoder().encode(JSON.stringify(payload));
    }

    if (dryRun) {
      const summary = previewPlanBackup(bytes);
      return jsonOk({ summary });
    }

    const { plan, summary } = await restorePlanBackup(user.id, bytes, {
      newPlanName,
    });
    return jsonOk({ plan, summary }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
