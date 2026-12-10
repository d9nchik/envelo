import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { planMembers, plans } from "@/db/schema";
import { HttpError } from "@/lib/http";
import type { PlanRole } from "@/lib/types";

export type PlanRecord = typeof plans.$inferSelect;

const ROLE_RANK: Record<PlanRole, number> = {
  viewer: 1,
  editor: 2,
  owner: 3,
};

export async function requirePlanAccess(
  userId: string,
  planId: string,
  options?: { minRole?: PlanRole },
): Promise<{ plan: PlanRecord; role: PlanRole }> {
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

  const minRole = options?.minRole ?? "viewer";
  if (ROLE_RANK[row.role] < ROLE_RANK[minRole]) {
    throw new HttpError(
      403,
      `This action requires at least "${minRole}" access to the plan`,
      "INSUFFICIENT_ROLE",
    );
  }

  return row;
}
