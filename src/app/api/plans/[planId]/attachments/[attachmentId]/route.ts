import { NextResponse } from "next/server";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import {
  deleteTransactionAttachment,
  getAttachmentFile,
} from "@/server/services/attachment.service";

export async function GET(
  _request: Request,
  context: { params: Promise<{ planId: string; attachmentId: string }> },
) {
  try {
    const user = await requireUser();
    const { planId, attachmentId } = await context.params;
    await requirePlanAccess(user.id, planId);
    const file = await getAttachmentFile(planId, attachmentId);

    return new NextResponse(new Uint8Array(file.bytes), {
      status: 200,
      headers: {
        "Content-Type": file.mimeType,
        "Content-Disposition": `inline; filename="${file.fileName.replace(/"/g, "")}"`,
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ planId: string; attachmentId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, attachmentId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    await deleteTransactionAttachment(planId, attachmentId);
    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
