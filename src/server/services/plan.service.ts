import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  categories,
  categoryGroups,
  planMembers,
  plans,
} from "@/db/schema";
import type { PlanDTO } from "@/lib/types";
import type {
  CurrencyPlacement,
  DateFormatId,
  NumberFormatId,
} from "@/domain/formatting";
import { HttpError } from "@/lib/http";

export function toPlanDTO(row: typeof plans.$inferSelect): PlanDTO {
  return {
    id: row.id,
    name: row.name,
    currencyCode: row.currencyCode,
    currencyPlacement: row.currencyPlacement,
    numberFormat: row.numberFormat,
    dateFormat: row.dateFormat,
    expectedMonthlyIncomeMilliunits:
      row.expectedMonthlyIncomeMilliunits.toString(),
    isArchived: row.isArchived,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listUserPlans(userId: string): Promise<PlanDTO[]> {
  const rows = await db
    .select({ plan: plans })
    .from(planMembers)
    .innerJoin(plans, eq(planMembers.planId, plans.id))
    .where(eq(planMembers.userId, userId))
    .orderBy(desc(plans.updatedAt));

  return rows.map((r) => toPlanDTO(r.plan));
}

export interface CreatePlanInput {
  name: string;
  currencyCode: string;
  currencyPlacement: CurrencyPlacement;
  numberFormat: NumberFormatId;
  dateFormat: DateFormatId;
}

const STARTER_GROUPS: Array<{ name: string; categories: string[] }> = [
  {
    name: "Bills",
    categories: ["Rent / Mortgage", "Utilities", "Internet", "Phone"],
  },
  {
    name: "Needs",
    categories: ["Groceries", "Transportation", "Healthcare", "Household"],
  },
  {
    name: "Wants",
    categories: ["Dining Out", "Entertainment", "Shopping", "Vacation"],
  },
];

export async function createPlan(
  userId: string,
  input: CreatePlanInput,
): Promise<PlanDTO> {
  return db.transaction(async (tx) => {
    const [plan] = await tx
      .insert(plans)
      .values({
        ownerId: userId,
        name: input.name.trim(),
        currencyCode: input.currencyCode.toUpperCase(),
        currencyPlacement: input.currencyPlacement,
        numberFormat: input.numberFormat,
        dateFormat: input.dateFormat,
      })
      .returning();

    if (!plan) {
      throw new HttpError(500, "Failed to create plan");
    }

    await tx.insert(planMembers).values({
      planId: plan.id,
      userId,
      role: "owner",
    });

    // System Internal Master Category (for Inflow: Ready to Assign)
    const [internalGroup] = await tx
      .insert(categoryGroups)
      .values({
        planId: plan.id,
        name: "Internal Master Category",
        isSystem: true,
        systemType: "internal",
        sortOrder: -20,
      })
      .returning();

    if (internalGroup) {
      await tx.insert(categories).values({
        planId: plan.id,
        groupId: internalGroup.id,
        name: "Inflow: Ready to Assign",
        systemType: "rta_inflow",
        sortOrder: 0,
      });
    }

    // System Credit Card Payments group
    await tx.insert(categoryGroups).values({
      planId: plan.id,
      name: "Credit Card Payments",
      isSystem: true,
      systemType: "credit_card_payments",
      sortOrder: -10,
    });

    // Starter user groups and categories (FR Flow 1)
    for (let gIdx = 0; gIdx < STARTER_GROUPS.length; gIdx++) {
      const grp = STARTER_GROUPS[gIdx]!;
      const [createdGroup] = await tx
        .insert(categoryGroups)
        .values({
          planId: plan.id,
          name: grp.name,
          isSystem: false,
          sortOrder: (gIdx + 1) * 10,
        })
        .returning();

      if (createdGroup) {
        await tx.insert(categories).values(
          grp.categories.map((catName, cIdx) => ({
            planId: plan.id,
            groupId: createdGroup.id,
            name: catName,
            sortOrder: (cIdx + 1) * 10,
          })),
        );
      }
    }

    return toPlanDTO(plan);
  });
}

export interface UpdatePlanSettingsInput {
  name?: string;
  currencyCode?: string;
  currencyPlacement?: CurrencyPlacement;
  numberFormat?: NumberFormatId;
  dateFormat?: DateFormatId;
  expectedMonthlyIncomeMilliunits?: bigint;
}

export async function updatePlanSettings(
  planId: string,
  input: UpdatePlanSettingsInput,
): Promise<PlanDTO> {
  const [updated] = await db
    .update(plans)
    .set({
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.currencyCode !== undefined
        ? { currencyCode: input.currencyCode.toUpperCase() }
        : {}),
      ...(input.currencyPlacement !== undefined
        ? { currencyPlacement: input.currencyPlacement }
        : {}),
      ...(input.numberFormat !== undefined
        ? { numberFormat: input.numberFormat }
        : {}),
      ...(input.dateFormat !== undefined ? { dateFormat: input.dateFormat } : {}),
      ...(input.expectedMonthlyIncomeMilliunits !== undefined
        ? {
            expectedMonthlyIncomeMilliunits:
              input.expectedMonthlyIncomeMilliunits,
          }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(plans.id, planId))
    .returning();

  if (!updated) {
    throw new HttpError(404, "Plan not found");
  }
  return toPlanDTO(updated);
}

export async function deletePlan(planId: string, userId: string): Promise<void> {
  const [deleted] = await db
    .delete(plans)
    .where(and(eq(plans.id, planId), eq(plans.ownerId, userId)))
    .returning({ id: plans.id });

  if (!deleted) {
    throw new HttpError(403, "Only the plan owner can delete a plan");
  }
}
