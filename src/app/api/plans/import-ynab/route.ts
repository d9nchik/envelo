import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { handleRouteError, HttpError, jsonOk } from "@/lib/http";
import {
  commitYnabExportZip,
  previewYnabExportZip,
  type YnabCommitOptions,
} from "@/server/services/ynab-import.service";

const ynabOptionsSchema = z
  .object({
    planName: z.string().max(160).optional(),
    currencyCode: z.string().min(3).max(6).optional(),
    currencyPlacement: z.enum(["before", "after", "hidden"]).optional(),
    numberFormat: z
      .enum([
        "comma_dot",
        "dot_comma",
        "space_dot",
        "apostrophe_dot",
        "space_dash",
        "space_comma",
        "comma_slash",
        "indian_comma_dot",
      ])
      .optional(),
    dateFormat: z
      .enum([
        "YYYY/MM/DD",
        "YYYY-MM-DD",
        "DD-MM-YYYY",
        "DD/MM/YYYY",
        "DD.MM.YYYY",
        "MM/DD/YYYY",
        "YYYY.MM.DD",
      ])
      .optional(),
    futureTransactionsMode: z.enum(["scheduled", "skip", "regular"]).optional(),
    accountOverrides: z
      .record(
        z.string(),
        z.object({
          accountGroup: z.enum(["cash", "credit", "loan", "tracking"]),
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
        }),
      )
      .optional(),
  })
  .optional();

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const url = new URL(request.url);
    const form = await request.formData();

    const file = form.get("file");
    if (!(file instanceof File)) {
      throw new HttpError(400, "Please upload a YNAB Export Plan .zip archive");
    }
    if (file.size > 30 * 1024 * 1024) {
      throw new HttpError(400, "ZIP file exceeds 30 MB upload limit");
    }

    const dryRun =
      url.searchParams.get("dryRun") === "true" ||
      form.get("dryRun") === "true";

    let options: YnabCommitOptions | undefined;
    const rawOptions = form.get("options");
    if (typeof rawOptions === "string" && rawOptions.trim()) {
      const parsed = JSON.parse(rawOptions);
      options = ynabOptionsSchema.parse(parsed);
    }

    const bytes = new Uint8Array(await file.arrayBuffer());

    if (dryRun) {
      const preview = previewYnabExportZip(bytes, {
        planName: options?.planName,
        currencyCode: options?.currencyCode,
        dateFormat: options?.dateFormat,
        futureTransactionsMode: options?.futureTransactionsMode,
      });
      return jsonOk({ preview });
    }

    const { plan, preview } = await commitYnabExportZip(
      user.id,
      bytes,
      options,
    );
    return jsonOk({ plan, preview }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
