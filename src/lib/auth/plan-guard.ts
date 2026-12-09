import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { planMembers, plans } from "@/db/schema";
import { HttpError } from "@/lib/http";

export type PlanRecord = typeof plans.$inferSelect;

export async function requirePlanAccess(
  userId: string,
  planId: string,
): Promise<{ plan: PlanRecord; role: "owner" | "editor" | "viewer" }> {
  const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(planId)) {
    throw new HttpError(404, "Plan not found", "PLAN_NOT_FOUND");
  }

  const rows = await db
    .select({
      plan: plans,
      role: planMembers.role,
    })
    .from(planMembers)
    .innerJoin(plans, eq(planMembers.planId, plans.id))
    .where(and(eq(planMembers.planId, planId), eq(planMembers.userId, userId)))
    .limit(1);

  const row = rows[0];
  if (!row) {
    throw new HttpError(404, "Plan not found", "PLAN_NOT_FOUND");
  }

  return row;
}
