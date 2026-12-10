import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { parseMilliunits } from "@/domain/milliunits";
import {
  commitImportRows,
  previewImportFile,
} from "@/server/services/import.service";

const importSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("preview"),
    accountId: z.string().uuid(),
    fileName: z.string().min(1),
    content: z.string().min(1),
    csvMapping: z
      .object({
        dateCol: z.number().int().min(0),
        payeeCol: z.number().int().min(0),
        memoCol: z.number().int().min(0).optional(),
        amountCol: z.number().int().min(0).optional(),
        outflowCol: z.number().int().min(0).optional(),
        inflowCol: z.number().int().min(0).optional(),
        categoryCol: z.number().int().min(0).optional(),
        clearedCol: z.number().int().min(0).optional(),
        hasHeader: z.boolean(),
      })
      .optional(),
  }),
  z.object({
    action: z.literal("commit"),
    accountId: z.string().uuid(),
    items: z.array(
      z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        resolvedPayeeId: z.string().uuid().nullable(),
        resolvedPayeeName: z.string(),
        categoryId: z.string().uuid().nullable(),
        memo: z.string(),
        amountMilliunits: z.string(),
        importId: z.string().nullable(),
        cleared: z.enum(["uncleared", "cleared"]).optional(),
        status: z.enum(["new", "duplicate", "matched"]),
        matchedTransactionId: z.string().uuid().nullable(),
      }),
    ),
  }),
]);

export async function POST(
  request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    const body = importSchema.parse(await request.json());

    if (body.action === "preview") {
      const preview = await previewImportFile(planId, body.accountId, {
        fileName: body.fileName,
        content: body.content,
        csvMapping: body.csvMapping,
      });
      return jsonOk({ preview });
    }

    const result = await commitImportRows(
      planId,
      body.accountId,
      body.items.map((i) => ({
        ...i,
        amountMilliunits: parseMilliunits(i.amountMilliunits),
      })),
    );
    return jsonOk(result, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
