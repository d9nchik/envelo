import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { userPasskeys } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import { handleRouteError, jsonOk } from "@/lib/http";

export async function GET() {
  try {
    const user = await requireUser();
    const rows = await db
      .select()
      .from(userPasskeys)
      .where(eq(userPasskeys.userId, user.id))
      .orderBy(desc(userPasskeys.createdAt));

    return jsonOk({
      passkeys: rows.map((p) => ({
        id: p.id,
        name: p.name,
        deviceType: p.deviceType,
        backedUp: p.backedUp,
        transports: p.transports,
        createdAt: p.createdAt.toISOString(),
        lastUsedAt: p.lastUsedAt ? p.lastUsedAt.toISOString() : null,
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
