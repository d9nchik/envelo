import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import {
  createUserApiToken,
  listUserApiTokens,
} from "@/server/services/token.service";

const createTokenSchema = z.object({
  name: z.string().min(1, "Name is required").max(80),
  expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
});

export async function GET() {
  try {
    const user = await requireUser();
    const tokens = await listUserApiTokens(user.id);
    return jsonOk({ tokens });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const body = createTokenSchema.parse(await request.json());
    const result = await createUserApiToken(user.id, body);
    return jsonOk(result, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
