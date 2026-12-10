import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { planInvitations, planMembers, plans, users } from "@/db/schema";
import { HttpError } from "@/lib/http";
import type { PlanInvitationDTO, PlanMemberDTO, PlanRole } from "@/lib/types";

export async function listPlanMembersAndInvites(planId: string): Promise<{
  members: PlanMemberDTO[];
  invitations: PlanInvitationDTO[];
}> {
  const [planRow] = await db
    .select({ ownerId: plans.ownerId })
    .from(plans)
    .where(eq(plans.id, planId))
    .limit(1);
  if (!planRow) throw new HttpError(404, "Plan not found");

  const [memberRows, inviteRows] = await Promise.all([
    db
      .select({
        userId: users.id,
        email: users.email,
        displayName: users.displayName,
        role: planMembers.role,
        joinedAt: planMembers.createdAt,
      })
      .from(planMembers)
      .innerJoin(users, eq(planMembers.userId, users.id))
      .where(eq(planMembers.planId, planId))
      .orderBy(asc(planMembers.createdAt)),
    db
      .select()
      .from(planInvitations)
      .where(eq(planInvitations.planId, planId))
      .orderBy(asc(planInvitations.createdAt)),
  ]);

  return {
    members: memberRows.map((m) => ({
      userId: m.userId,
      email: m.email,
      displayName: m.displayName,
      role: m.role,
      isPlanOwner: m.userId === planRow.ownerId,
      joinedAt: m.joinedAt.toISOString(),
    })),
    invitations: inviteRows.map((inv) => ({
      id: inv.id,
      email: inv.email,
      role: inv.role,
      createdAt: inv.createdAt.toISOString(),
    })),
  };
}

/**
 * Invites a user by email to collaborate on a Plan.
 * - If the email already belongs to a registered Envelo user, adds them immediately to `plan_members`.
 * - Otherwise creates a pending `plan_invitations` record that auto-activates when they sign up.
 */
export async function invitePlanMember(
  planId: string,
  invitedByUserId: string,
  input: { email: string; role: Exclude<PlanRole, "owner"> | "owner" },
): Promise<{ status: "added" | "invited"; email: string }> {
  const email = input.email.trim().toLowerCase();
  const role: PlanRole = input.role;

  return db.transaction(async (tx) => {
    const [existingUser] = await tx
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (existingUser) {
      const [alreadyMember] = await tx
        .select({ userId: planMembers.userId })
        .from(planMembers)
        .where(
          and(
            eq(planMembers.planId, planId),
            eq(planMembers.userId, existingUser.id),
          ),
        )
        .limit(1);

      if (alreadyMember) {
        throw new HttpError(409, "This user is already a member of the plan");
      }

      await tx.insert(planMembers).values({
        planId,
        userId: existingUser.id,
        role,
      });

      // Clean up any stale pending invite for this email
      await tx
        .delete(planInvitations)
        .where(
          and(
            eq(planInvitations.planId, planId),
            eq(planInvitations.email, email),
          ),
        );

      return { status: "added", email };
    }

    await tx
      .insert(planInvitations)
      .values({
        planId,
        email,
        role,
        invitedByUserId,
      })
      .onConflictDoUpdate({
        target: [planInvitations.planId, planInvitations.email],
        set: { role, invitedByUserId },
      });

    return { status: "invited", email };
  });
}

export async function updatePlanMemberRole(
  planId: string,
  targetUserId: string,
  role: PlanRole,
): Promise<void> {
  const [planRow] = await db
    .select({ ownerId: plans.ownerId })
    .from(plans)
    .where(eq(plans.id, planId))
    .limit(1);
  if (!planRow) throw new HttpError(404, "Plan not found");
  if (planRow.ownerId === targetUserId && role !== "owner") {
    throw new HttpError(400, "Cannot downgrade the primary plan owner");
  }

  const [updated] = await db
    .update(planMembers)
    .set({ role })
    .where(
      and(eq(planMembers.planId, planId), eq(planMembers.userId, targetUserId)),
    )
    .returning({ userId: planMembers.userId });

  if (!updated) throw new HttpError(404, "Member not found");
}

export async function removePlanMember(
  planId: string,
  targetUserId: string,
): Promise<void> {
  const [planRow] = await db
    .select({ ownerId: plans.ownerId })
    .from(plans)
    .where(eq(plans.id, planId))
    .limit(1);
  if (!planRow) throw new HttpError(404, "Plan not found");
  if (planRow.ownerId === targetUserId) {
    throw new HttpError(400, "Cannot remove the primary plan owner");
  }

  const [deleted] = await db
    .delete(planMembers)
    .where(
      and(eq(planMembers.planId, planId), eq(planMembers.userId, targetUserId)),
    )
    .returning({ userId: planMembers.userId });

  if (!deleted) throw new HttpError(404, "Member not found");
}

export async function revokePlanInvitation(
  planId: string,
  invitationId: string,
): Promise<void> {
  const [deleted] = await db
    .delete(planInvitations)
    .where(
      and(
        eq(planInvitations.id, invitationId),
        eq(planInvitations.planId, planId),
      ),
    )
    .returning({ id: planInvitations.id });

  if (!deleted) throw new HttpError(404, "Invitation not found");
}

/**
 * Automatically accepts any pending plan invitations matching a user's email
 * on signup or login so shared plans appear immediately.
 */
export async function acceptPendingInvitationsForUser(
  userId: string,
  email: string,
): Promise<number> {
  const normalized = email.trim().toLowerCase();
  return db.transaction(async (tx) => {
    const pending = await tx
      .select()
      .from(planInvitations)
      .where(eq(planInvitations.email, normalized));

    if (pending.length === 0) return 0;

    for (const inv of pending) {
      await tx
        .insert(planMembers)
        .values({
          planId: inv.planId,
          userId,
          role: inv.role,
        })
        .onConflictDoNothing();
    }

    await tx
      .delete(planInvitations)
      .where(eq(planInvitations.email, normalized));

    return pending.length;
  });
}
