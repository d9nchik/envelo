import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { userPasskeys } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, HttpError, jsonOk } from "@/lib/http";

const renameSchema = z.object({
  name: z.string().min(1).max(80),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ credentialId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { credentialId } = await context.params;
    const body = renameSchema.parse(await request.json());

    const [updated] = await db
      .update(userPasskeys)
      .set({ name: body.name.trim() })
      .where(
        and(
          eq(userPasskeys.id, decodeURIComponent(credentialId)),
          eq(userPasskeys.userId, user.id),
        ),
      )
      .returning({ id: userPasskeys.id });

    if (!updated) throw new HttpError(404, "Passkey not found");
    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ credentialId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { credentialId } = await context.params;

    const [deleted] = await db
      .delete(userPasskeys)
      .where(
        and(
          eq(userPasskeys.id, decodeURIComponent(credentialId)),
          eq(userPasskeys.userId, user.id),
        ),
      )
      .returning({ id: userPasskeys.id });

    if (!deleted) throw new HttpError(404, "Passkey not found");
    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
