import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { hashPassword } from "@/lib/auth/password";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireApiTokenUser } from "@/lib/auth/api-token";
import { createPlan, listUserPlans } from "@/server/services/plan.service";
import {
  createAccount,
  listAccountsWithBalances,
  updateAccount,
} from "@/server/services/account.service";
import {
  createTransaction,
  listTransactions,
} from "@/server/services/transaction.service";
import {
  acceptPendingInvitationsForUser,
  invitePlanMember,
  listPlanMembersAndInvites,
  removePlanMember,
  updatePlanMemberRole,
} from "@/server/services/member.service";
import {
  createUserApiToken,
  listUserApiTokens,
  revokeUserApiToken,
} from "@/server/services/token.service";
import {
  deleteTransactionAttachment,
  getAttachmentFile,
  saveTransactionAttachment,
} from "@/server/services/attachment.service";
import { todayIsoDate } from "@/domain/formatting";

const createdUserIds: string[] = [];

afterAll(async () => {
  for (const uid of createdUserIds) {
    await db.delete(users).where(eq(users.id, uid));
  }
});

describe("Phase 3 PostgreSQL ACID services (Loans, Shared Plans, PATs, Attachments)", () => {
  it("verifies loan terms, shared plan roles & invites, PAT Bearer auth, and receipt attachments with tenant isolation", async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const hash = await hashPassword("Phase3Pass123!");

    const [owner] = await db
      .insert(users)
      .values({
        email: `owner-p3-${suffix}@envelo.test`,
        passwordHash: hash,
        displayName: "Owner Alice",
      })
      .returning();
    const [bob] = await db
      .insert(users)
      .values({
        email: `bob-p3-${suffix}@envelo.test`,
        passwordHash: hash,
        displayName: "Partner Bob",
      })
      .returning();

    createdUserIds.push(owner!.id, bob!.id);

    const plan = await createPlan(owner!.id, {
      name: "Household Phase 3",
      currencyCode: "USD",
      currencyPlacement: "before",
      numberFormat: "comma_dot",
      dateFormat: "MM/DD/YYYY",
    });

    const otherPlan = await createPlan(bob!.id, {
      name: "Bob Private Plan",
      currencyCode: "USD",
      currencyPlacement: "before",
      numberFormat: "comma_dot",
      dateFormat: "MM/DD/YYYY",
    });

    // 1. Loan Account Terms persistence
    const mortgage = await createAccount(plan.id, {
      name: "Home Mortgage",
      accountType: "mortgage",
      startingBalanceMilliunits: -250_000_000n,
      interestRateBps: 650,
      minimumPaymentMilliunits: 1_580_000n,
    });
    expect(mortgage.interestRateBps).toBe(650);
    expect(mortgage.minimumPaymentMilliunits).toBe("1580000");

    await updateAccount(plan.id, mortgage.id, {
      interestRateBps: 595,
      minimumPaymentMilliunits: 1_750_000n,
    });
    const accs = await listAccountsWithBalances(plan.id);
    const updatedMort = accs.find((a) => a.id === mortgage.id)!;
    expect(updatedMort.interestRateBps).toBe(595);
    expect(updatedMort.minimumPaymentMilliunits).toBe("1750000");

    // 2. Shared Plans: direct add + role checks + pending invite auto-accept
    const addedRes = await invitePlanMember(plan.id, owner!.id, {
      email: bob!.email,
      role: "viewer",
    });
    expect(addedRes.status).toBe("added");

    // Bob can read (viewer), cannot edit (403)
    await expect(
      requirePlanAccess(bob!.id, plan.id, { minRole: "viewer" }),
    ).resolves.toMatchObject({ role: "viewer" });
    await expect(
      requirePlanAccess(bob!.id, plan.id, { minRole: "editor" }),
    ).rejects.toMatchObject({ status: 403, code: "INSUFFICIENT_ROLE" });

    // Upgrade Bob to editor -> can edit, still cannot do owner-only
    await updatePlanMemberRole(plan.id, bob!.id, "editor");
    await expect(
      requirePlanAccess(bob!.id, plan.id, { minRole: "editor" }),
    ).resolves.toMatchObject({ role: "editor" });
    await expect(
      requirePlanAccess(bob!.id, plan.id, { minRole: "owner" }),
    ).rejects.toMatchObject({ status: 403 });

    // Pending invite for unregistered user Carol
    const carolEmail = `carol-p3-${suffix}@envelo.test`;
    const inviteRes = await invitePlanMember(plan.id, owner!.id, {
      email: carolEmail,
      role: "editor",
    });
    expect(inviteRes.status).toBe("invited");

    const beforeSignup = await listPlanMembersAndInvites(plan.id);
    expect(beforeSignup.invitations.length).toBe(1);

    // Carol signs up and pending invite auto-activates
    const [carol] = await db
      .insert(users)
      .values({
        email: carolEmail,
        passwordHash: hash,
        displayName: "Carol",
      })
      .returning();
    createdUserIds.push(carol!.id);

    const acceptedCount = await acceptPendingInvitationsForUser(
      carol!.id,
      carolEmail,
    );
    expect(acceptedCount).toBe(1);

    const carolPlans = await listUserPlans(carol!.id);
    expect(carolPlans.some((p) => p.id === plan.id)).toBe(true);

    // Remove Bob cleanly
    await removePlanMember(plan.id, bob!.id);
    await expect(requirePlanAccess(bob!.id, plan.id)).rejects.toMatchObject({
      status: 404,
    });

    // 3. Personal Access Token (PAT) lifecycle & Bearer authentication
    const createdTok = await createUserApiToken(owner!.id, {
      name: "Apple Shortcut",
      expiresInDays: 30,
    });
    expect(createdTok.rawToken.startsWith("env_")).toBe(true);

    const req = new Request("http://localhost:3000/api/v1/plans", {
      headers: { Authorization: `Bearer ${createdTok.rawToken}` },
    });
    const authRes = await requireApiTokenUser(req);
    expect(authRes.user.id).toBe(owner!.id);

    const listedTokens = await listUserApiTokens(owner!.id);
    expect(listedTokens[0]?.lastUsedAt).not.toBeNull();

    // Revoke token -> subsequent auth fails with 401
    await revokeUserApiToken(owner!.id, createdTok.token.id);
    await expect(requireApiTokenUser(req)).rejects.toMatchObject({
      status: 401,
    });

    // 4. Receipt Attachments upload, listing, tenant isolation & delete
    const checking = await createAccount(plan.id, {
      name: "Checking",
      accountType: "checking",
      startingBalanceMilliunits: 1_000_000n,
    });
    const tx = await createTransaction(plan.id, {
      accountId: checking.id,
      date: todayIsoDate(),
      payeeName: "Hardware Store",
      amountMilliunits: -45_000n,
      cleared: "cleared",
    });

    // Tiny valid 1x1 PNG bytes
    const pngBytes = Uint8Array.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const att = await saveTransactionAttachment(plan.id, tx.id, {
      fileName: "receipt-hardware.png",
      mimeType: "image/png",
      bytes: pngBytes,
    });
    expect(att.fileName).toBe("receipt-hardware.png");
    expect(att.sizeBytes).toBe(pngBytes.byteLength);

    // Appears on transaction listing
    const txList = await listTransactions(plan.id, { accountId: checking.id });
    const rowWithAtt = txList.transactions.find((t) => t.id === tx.id)!;
    expect(rowWithAtt.attachments.length).toBe(1);
    expect(rowWithAtt.attachments[0]?.id).toBe(att.id);

    // Binary retrieval works for owning plan and fails (404) for other plan
    const file = await getAttachmentFile(plan.id, att.id);
    expect(file.bytes.byteLength).toBe(pngBytes.byteLength);
    await expect(getAttachmentFile(otherPlan.id, att.id)).rejects.toMatchObject({
      status: 404,
    });

    // Delete cleans up DB and disk
    await deleteTransactionAttachment(plan.id, att.id);
    await expect(getAttachmentFile(plan.id, att.id)).rejects.toMatchObject({
      status: 404,
    });
  });
});
