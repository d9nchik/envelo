import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { parseMilliunits } from "@/domain/milliunits";
import {
  createAccount,
  listAccountsWithBalances,
  reorderAccounts,
} from "@/server/services/account.service";

const createAccountSchema = z.object({
  name: z.string().min(1, "Account nickname is required").max(80),
  accountType: z.enum([
    "checking",
    "savings",
    "cash",
    "credit_card",
    "line_of_credit",
    "mortgage",
    "auto_loan",
    "student_loan",
    "personal_loan",
    "medical_debt",
    "other_debt",
    "asset",
    "liability",
  ]),
  startingBalanceMilliunits: z.string().default("0"),
  note: z.string().max(500).optional(),
  interestRateBps: z.number().int().min(0).max(100000).nullable().optional(),
  minimumPaymentMilliunits: z.string().nullable().optional(),
  escrowMilliunits: z.string().nullable().optional(),
  pairedCategoryId: z.string().uuid().nullable().optional(),
  createPairedCategory: z
    .object({
      groupId: z.string().uuid(),
      name: z.string().min(1).max(80).optional(),
    })
    .nullable()
    .optional(),
});

const reorderAccountsSchema = z.object({
  accountOrder: z.array(z.string().uuid()).min(1),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    const user = await requireUser();
    const { planId } = await context.params;
    await requirePlanAccess(user.id, planId);
    const accounts = await listAccountsWithBalances(planId);
    return jsonOk({ accounts });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    const body = createAccountSchema.parse(await request.json());

    const account = await createAccount(planId, {
      name: body.name,
      accountType: body.accountType,
      startingBalanceMilliunits: parseMilliunits(body.startingBalanceMilliunits),
      note: body.note,
      interestRateBps: body.interestRateBps ?? null,
      minimumPaymentMilliunits: body.minimumPaymentMilliunits
        ? parseMilliunits(body.minimumPaymentMilliunits)
        : null,
      escrowMilliunits: body.escrowMilliunits
        ? parseMilliunits(body.escrowMilliunits)
        : null,
      pairedCategoryId: body.pairedCategoryId ?? null,
      createPairedCategory: body.createPairedCategory ?? null,
    });
    return jsonOk({ account }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    const body = reorderAccountsSchema.parse(await request.json());
    await reorderAccounts(planId, body.accountOrder);
    const accounts = await listAccountsWithBalances(planId);
    return jsonOk({ accounts });
  } catch (err) {
    return handleRouteError(err);
  }
}
