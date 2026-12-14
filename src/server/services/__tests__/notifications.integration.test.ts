import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { planMembers, pushSubscriptions, users } from "@/db/schema";
import { todayIsoDate } from "@/domain/formatting";
import { hashPassword } from "@/lib/auth/password";
import { createAccount } from "@/server/services/account.service";
import {
  createCategory,
  createCategoryGroup,
} from "@/server/services/budget.service";
import {
  buildSharedActivityNotificationPayload,
  buildTriageNotificationPayload,
  formatDeviceLabelFromUserAgent,
  getOrCreateVapidConfig,
  listPushSubscriptions,
  notifyPlanNewTransaction,
  resetVapidConfigCache,
  runScheduledNotificationSweep,
  sendPushToUser,
  updateNotificationPreferences,
  upsertPushSubscription,
  type PushPayload,
  type PushSender,
} from "@/server/services/notification.service";
import { createPlan } from "@/server/services/plan.service";
import { createScheduledTransaction } from "@/server/services/scheduled.service";
import { createTransaction } from "@/server/services/transaction.service";

const createdUserIds: string[] = [];

afterAll(async () => {
  for (const uid of createdUserIds) {
    await db.delete(users).where(eq(users.id, uid));
  }
});

describe("Notifications & Home Screen Badges (Tier 1 + Tier 2)", () => {
  it("builds privacy-first YNAB-style payloads without leaking amounts or payees", () => {
    const single = buildTriageNotificationPayload({
      planId: "plan-123",
      pendingCount: 1,
      badgeCount: 1,
    });
    expect(single).toEqual({
      title: "New Transaction",
      body: "1 transaction to approve or categorize",
      url: "/plans/plan-123/accounts",
      tag: "envelo-triage-plan-123",
      renotify: true,
      badgeCount: 1,
    });

    const plural = buildTriageNotificationPayload({
      planId: "plan-123",
      pendingCount: 4,
      badgeCount: 5,
    });
    expect(plural.body).toBe("4 transactions to approve or categorize");
    expect(plural.badgeCount).toBe(5);

    const shared = buildSharedActivityNotificationPayload({
      planId: "plan-123",
      planName: "Household",
      actorDisplayName: "Alex",
      badgeCount: 2,
    });
    expect(shared.title).toBe("Shared Plan Activity");
    expect(shared.body).toBe("Alex added a transaction to Household");

    expect(
      formatDeviceLabelFromUserAgent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15",
      ),
    ).toBe("iPhone PWA");
    expect(
      formatDeviceLabelFromUserAgent(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15",
      ),
    ).toBe("Safari on macOS");
  });

  it("auto-generates persistent VAPID keys, filters preferences, cleans up 410 Gone endpoints, and notifies on API v1, shared plans & scheduled due bills", async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const hash = await hashPassword("NotifyTest123!");

    // 1. Auto-generated VAPID keys persist stably across cache resets
    resetVapidConfigCache();
    const vapid1 = await getOrCreateVapidConfig();
    expect(vapid1.publicKey.length).toBeGreaterThan(20);
    expect(vapid1.privateKey.length).toBeGreaterThan(20);
    resetVapidConfigCache();
    const vapid2 = await getOrCreateVapidConfig();
    expect(vapid2.publicKey).toBe(vapid1.publicKey);
    expect(vapid2.privateKey).toBe(vapid1.privateKey);

    // 2. Set up owner + shared partner
    const [owner] = await db
      .insert(users)
      .values({
        email: `notif-owner-${suffix}@envelo.test`,
        passwordHash: hash,
        displayName: "Owner",
      })
      .returning();
    const [partner] = await db
      .insert(users)
      .values({
        email: `notif-partner-${suffix}@envelo.test`,
        passwordHash: hash,
        displayName: "Partner",
      })
      .returning();
    createdUserIds.push(owner!.id, partner!.id);

    const plan = await createPlan(owner!.id, {
      name: "Shared Family Budget",
      currencyCode: "USD",
      currencyPlacement: "before",
      numberFormat: "comma_dot",
      dateFormat: "MM/DD/YYYY",
    });
    await db.insert(planMembers).values({
      planId: plan.id,
      userId: partner!.id,
      role: "editor",
    });

    const checking = await createAccount(plan.id, {
      name: "Checking",
      accountType: "checking",
      startingBalanceMilliunits: 1_000_000n,
    });
    const grp = await createCategoryGroup(plan.id, "Bills");
    const groceries = await createCategory(plan.id, grp!.id, "Groceries");

    // Register push subscriptions for owner (active + stale) and partner
    const ownerEndpoint = `https://push.envelo.test/owner-${suffix}`;
    const staleEndpoint = `https://push.envelo.test/stale-${suffix}`;
    const partnerEndpoint = `https://push.envelo.test/partner-${suffix}`;

    await upsertPushSubscription(owner!.id, {
      endpoint: ownerEndpoint,
      p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
      auth: "tBHItJI5svbpez7KI4CCXg",
      userAgent: "iPhone",
    });
    await upsertPushSubscription(owner!.id, {
      endpoint: staleEndpoint,
      p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
      auth: "tBHItJI5svbpez7KI4CCXg",
      userAgent: "iPad",
    });
    await upsertPushSubscription(partner!.id, {
      endpoint: partnerEndpoint,
      p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
      auth: "tBHItJI5svbpez7KI4CCXg",
      userAgent: "Chrome Android",
    });

    // 3. Stale 410 Gone endpoint is deleted automatically on push delivery
    const delivered: Array<{ endpoint: string; payload: PushPayload }> = [];
    const mockSender: PushSender = async (sub, payload) => {
      if (sub.endpoint === staleEndpoint) {
        const err = Object.assign(new Error("Gone"), { statusCode: 410 });
        throw err;
      }
      delivered.push({ endpoint: sub.endpoint, payload });
    };

    const cleanupRes = await sendPushToUser(
      owner!.id,
      buildTriageNotificationPayload({
        planId: plan.id,
        pendingCount: 1,
        badgeCount: 1,
      }),
      { sender: mockSender },
    );
    expect(cleanupRes).toEqual({ sent: 1, failed: 0, removed: 1 });
    const remainingOwnerSubs = await listPushSubscriptions(owner!.id);
    expect(remainingOwnerSubs).toHaveLength(1);
    expect(remainingOwnerSubs[0]?.endpoint).toBe(ownerEndpoint);

    // 4. API v1 unapproved transaction triggers YNAB-style "New Transaction" push with badgeCount = 1
    delivered.length = 0;
    await createTransaction(plan.id, {
      accountId: checking.id,
      date: todayIsoDate(),
      payeeName: "Secret Coffee Shop",
      categoryId: null,
      amountMilliunits: -6_500n,
      cleared: "uncleared",
      approved: false,
    });
    const v1Res = await notifyPlanNewTransaction({
      planId: plan.id,
      actorUserId: owner!.id,
      source: "api_v1",
      needsReview: true,
      sender: mockSender,
    });
    expect(v1Res.notifiedUsers).toBe(2);
    expect(delivered).toHaveLength(2);
    for (const d of delivered) {
      expect(d.payload.title).toBe("New Transaction");
      expect(d.payload.body).toBe("1 transaction to approve or categorize");
      expect(d.payload.badgeCount).toBe(1);
      // Verify zero leakage of merchant or amount
      expect(JSON.stringify(d.payload)).not.toContain("Secret Coffee Shop");
      expect(JSON.stringify(d.payload)).not.toContain("6.50");
    }

    // 5. Shared UI transaction notifies partner (excluding actor) and respects badgeEnabled=false
    delivered.length = 0;
    await updateNotificationPreferences(partner!.id, { badgeEnabled: false });
    await createTransaction(plan.id, {
      accountId: checking.id,
      date: todayIsoDate(),
      payeeName: "Grocery Store",
      categoryId: groceries!.id,
      amountMilliunits: -50_000n,
      cleared: "cleared",
      approved: true,
    });
    const sharedRes = await notifyPlanNewTransaction({
      planId: plan.id,
      actorUserId: owner!.id,
      actorDisplayName: "Owner",
      source: "shared_ui",
      needsReview: false,
      sender: mockSender,
    });
    expect(sharedRes.notifiedUsers).toBe(1);
    expect(delivered).toHaveLength(1);
    expect(delivered[0]?.endpoint).toBe(partnerEndpoint);
    expect(delivered[0]?.payload.title).toBe("Shared Plan Activity");
    expect(delivered[0]?.payload.body).toBe(
      "Owner added a transaction to Shared Family Budget",
    );
    expect(delivered[0]?.payload.badgeCount).toBe(0);

    // 6. Disabling notifySharedActivity suppresses shared alerts
    delivered.length = 0;
    await updateNotificationPreferences(partner!.id, {
      notifySharedActivity: false,
      badgeEnabled: true,
    });
    const mutedRes = await notifyPlanNewTransaction({
      planId: plan.id,
      actorUserId: owner!.id,
      actorDisplayName: "Owner",
      source: "shared_ui",
      needsReview: false,
      sender: mockSender,
    });
    expect(mutedRes.notifiedUsers).toBe(0);
    expect(delivered).toHaveLength(0);

    // 7. Scheduled transaction due today gets posted & notified by runScheduledNotificationSweep
    delivered.length = 0;
    await createScheduledTransaction(plan.id, {
      accountId: checking.id,
      nextOccurrenceDate: todayIsoDate(),
      frequency: "monthly",
      categoryId: groceries!.id,
      memo: "Monthly Internet",
      amountMilliunits: -75_000n,
    });
    const sweep = await runScheduledNotificationSweep({ sender: mockSender });
    expect(sweep.postedCount).toBeGreaterThanOrEqual(1);
    const ownerPush = delivered.find((d) => d.endpoint === ownerEndpoint);
    expect(ownerPush).toBeDefined();
    expect(ownerPush?.payload.title).toBe("New Transaction");
    expect(ownerPush?.payload.body).toBe(
      "2 transactions to approve or categorize",
    );
    expect(ownerPush?.payload.badgeCount).toBe(2);

    // Clean up any test subscriptions directly
    await db
      .delete(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, owner!.id));
  });
});
