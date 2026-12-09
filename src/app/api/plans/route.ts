import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { createPlan, listUserPlans } from "@/server/services/plan.service";

const createPlanSchema = z.object({
  name: z.string().min(1, "Plan name is required").max(80),
  currencyCode: z.string().min(3).max(3).default("USD"),
  currencyPlacement: z.enum(["before", "after", "hidden"]).default("before"),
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
    .default("comma_dot"),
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
    .default("MM/DD/YYYY"),
});

export async function GET() {
  try {
    const user = await requireUser();
    const plans = await listUserPlans(user.id);
    return jsonOk({ plans });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const body = createPlanSchema.parse(await request.json());
    const plan = await createPlan(user.id, body);
    return jsonOk({ plan }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
