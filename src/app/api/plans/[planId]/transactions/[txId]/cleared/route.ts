import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { toggleTransactionCleared } from "@/server/services/transaction.service";

const bodySchema = z
  .object({ confirmReconciledEdit: z.boolean().optional() })
  .optional();

export async function POST(
  request: Request,
  context: { params: Promise<{ planId: string; txId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, txId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    let parsed: { confirmReconciledEdit?: boolean } | undefined;
    try {
      parsed = bodySchema.parse(await request.json());
    } catch {
      parsed = undefined;
    }

    const res = await toggleTransactionCleared(
      planId,
      txId,
      parsed?.confirmReconciledEdit,
    );
    return jsonOk(res);
  } catch (err) {
    return handleRouteError(err);
  }
}
