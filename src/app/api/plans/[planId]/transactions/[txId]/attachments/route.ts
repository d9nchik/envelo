import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, HttpError, jsonOk } from "@/lib/http";
import {
  listTransactionAttachments,
  saveTransactionAttachment,
} from "@/server/services/attachment.service";

export async function GET(
  _request: Request,
  context: { params: Promise<{ planId: string; txId: string }> },
) {
  try {
    const user = await requireUser();
    const { planId, txId } = await context.params;
    await requirePlanAccess(user.id, planId);
    const attachments = await listTransactionAttachments(planId, txId);
    return jsonOk({ attachments });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ planId: string; txId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, txId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });

    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      throw new HttpError(400, "Missing file in multipart upload");
    }

    const arrayBuffer = await file.arrayBuffer();
    const attachment = await saveTransactionAttachment(planId, txId, {
      fileName: file.name,
      mimeType: file.type,
      bytes: new Uint8Array(arrayBuffer),
    });

    return jsonOk({ attachment }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
