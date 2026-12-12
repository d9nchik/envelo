import crypto from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { accounts, payees, transactions, users } from "@/db/schema";
import { hashPassword } from "@/lib/auth/password";
import { HttpError } from "@/lib/http";
import { createPlan } from "@/server/services/plan.service";
import { createAccount, updateAccount } from "@/server/services/account.service";
import {
  createCategory,
  createCategoryGroup,
  deleteCategory,
} from "@/server/services/budget.service";
import { deletePayee } from "@/server/services/payee.service";
import { createTransaction } from "@/server/services/transaction.service";

const createdUserIds: string[] = [];

afterAll(async () => {
  for (const uid of createdUserIds) {
    await db.delete(users).where(eq(users.id, uid));
  }
});

describe("Offline outbox backend idempotency & conflict validation", () => {
  it("deduplicates standard & transfer transactions via clientMutationId and returns structured conflict codes", async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const hash = await hashPassword("OfflineSync123!");

    const [user] = await db
      .insert(users)
      .values({
        email: `offline-${suffix}@envelo.test`,
        passwordHash: hash,
        displayName: "Offline Tester",
      })
      .returning();
    createdUserIds.push(user!.id);

    const plan = await createPlan(user!.id, {
      name: "Offline Sync Plan",
      currencyCode: "USD",
      currencyPlacement: "before",
      numberFormat: "comma_dot",
      dateFormat: "MM/DD/YYYY",
    });

    const checking = await createAccount(plan.id, {
      name: "Checking",
      accountType: "checking",
      startingBalanceMilliunits: 500_000n,
    });
    const savings = await createAccount(plan.id, {
      name: "Savings",
      accountType: "savings",
      startingBalanceMilliunits: 100_000n,
    });
    const closedAcc = await createAccount(plan.id, {
      name: "Old Card",
      accountType: "credit_card",
      startingBalanceMilliunits: 0n,
    });

    const grp = await createCategoryGroup(plan.id, "Everyday");
    const groceries = await createCategory(plan.id, grp!.id, "Groceries");
    const doomedCat = await createCategory(plan.id, grp!.id, "Temp Category");

    // 1. Standard transaction idempotency
    const stdKey = crypto.randomUUID();
    const firstStd = await createTransaction(plan.id, {
      accountId: checking.id,
      date: "2026-12-12",
      payeeName: "Corner Market",
      categoryId: groceries!.id,
      amountMilliunits: -42_500n,
      cleared: "cleared",
      clientMutationId: stdKey,
      rejectClosedAccount: true,
    });
    expect(firstStd.deduplicated).toBeUndefined();

    const retryStd = await createTransaction(plan.id, {
      accountId: checking.id,
      date: "2026-12-12",
      payeeName: "Corner Market",
      categoryId: groceries!.id,
      amountMilliunits: -42_500n,
      cleared: "cleared",
      clientMutationId: stdKey,
      rejectClosedAccount: true,
    });
    expect(retryStd.id).toBe(firstStd.id);
    expect(retryStd.deduplicated).toBe(true);

    const stdRows = await db
      .select()
      .from(transactions)
      .where(eq(transactions.clientMutationId, stdKey));
    expect(stdRows).toHaveLength(1);

    // 2. Transfer transaction idempotency (creates 1 pair, never duplicates peer row)
    const transferKey = crypto.randomUUID();
    const firstTransfer = await createTransaction(plan.id, {
      accountId: checking.id,
      date: "2026-12-12",
      payeeId: null,
      payeeName: null,
      expectedTransferAccountId: savings.id,
      amountMilliunits: -100_000n,
      cleared: "cleared",
      clientMutationId: transferKey,
      rejectClosedAccount: true,
    });
    const retryTransfer = await createTransaction(plan.id, {
      accountId: checking.id,
      date: "2026-12-12",
      payeeId: null,
      payeeName: null,
      expectedTransferAccountId: savings.id,
      amountMilliunits: -100_000n,
      cleared: "cleared",
      clientMutationId: transferKey,
      rejectClosedAccount: true,
    });
    expect(retryTransfer.id).toBe(firstTransfer.id);
    expect(retryTransfer.deduplicated).toBe(true);

    const savingsTxs = await db
      .select()
      .from(transactions)
      .where(eq(transactions.accountId, savings.id));
    // Starting balance + single transfer peer
    expect(savingsTxs).toHaveLength(2);

    // 3. Deleted category returns 409 CATEGORY_NOT_FOUND instead of Postgres FK 500
    await deleteCategory(plan.id, doomedCat!.id);
    await expect(
      createTransaction(plan.id, {
        accountId: checking.id,
        date: "2026-12-12",
        payeeName: "Bakery",
        categoryId: doomedCat!.id,
        amountMilliunits: -12_000n,
        clientMutationId: crypto.randomUUID(),
        rejectClosedAccount: true,
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: "CATEGORY_NOT_FOUND",
    } satisfies Partial<HttpError>);

    // 4. Closed account rejected cleanly when rejectClosedAccount is true
    await updateAccount(plan.id, closedAcc.id, { closed: true });
    await expect(
      createTransaction(plan.id, {
        accountId: closedAcc.id,
        date: "2026-12-12",
        payeeName: "Gas Station",
        categoryId: groceries!.id,
        amountMilliunits: -30_000n,
        clientMutationId: crypto.randomUUID(),
        rejectClosedAccount: true,
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: "ACCOUNT_CLOSED",
    } satisfies Partial<HttpError>);

    // 5. Missing account returns 404 ACCOUNT_NOT_FOUND
    await expect(
      createTransaction(plan.id, {
        accountId: crypto.randomUUID(),
        date: "2026-12-12",
        payeeName: "Ghost Store",
        categoryId: groceries!.id,
        amountMilliunits: -10_000n,
        clientMutationId: crypto.randomUUID(),
        rejectClosedAccount: true,
      }),
    ).rejects.toMatchObject({
      status: 404,
      code: "ACCOUNT_NOT_FOUND",
    } satisfies Partial<HttpError>);

    // 6. Deleted payeeId gracefully falls back to payeeName
    const [existingPayee] = await db
      .select()
      .from(payees)
      .where(eq(payees.name, "Corner Market"))
      .limit(1);
    expect(existingPayee).toBeDefined();
    await deletePayee(plan.id, existingPayee!.id);

    const fallbackCreated = await createTransaction(plan.id, {
      accountId: checking.id,
      date: "2026-12-12",
      payeeId: existingPayee!.id,
      payeeName: "Corner Market",
      categoryId: groceries!.id,
      amountMilliunits: -15_000n,
      clientMutationId: crypto.randomUUID(),
      rejectClosedAccount: true,
    });
    const [fallbackRow] = await db
      .select()
      .from(transactions)
      .where(eq(transactions.id, fallbackCreated.id))
      .limit(1);
    expect(fallbackRow?.payeeId).toBeTruthy();

    // 7. Deleted transfer destination returns 404 DESTINATION_ACCOUNT_NOT_FOUND
    const tempDst = await createAccount(plan.id, {
      name: "Temp Wallet",
      accountType: "cash",
      startingBalanceMilliunits: 0n,
    });
    await db.delete(accounts).where(eq(accounts.id, tempDst.id));

    await expect(
      createTransaction(plan.id, {
        accountId: checking.id,
        date: "2026-12-12",
        payeeId: null,
        payeeName: null,
        expectedTransferAccountId: tempDst.id,
        amountMilliunits: -5_000n,
        clientMutationId: crypto.randomUUID(),
        rejectClosedAccount: true,
      }),
    ).rejects.toMatchObject({
      status: 404,
      code: "DESTINATION_ACCOUNT_NOT_FOUND",
    } satisfies Partial<HttpError>);
  });
});
