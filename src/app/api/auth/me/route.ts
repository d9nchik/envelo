import { z } from "zod";
import { getCurrentUser, requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { updateAccountProfile } from "@/server/services/user-account.service";

const updateMeSchema = z.object({
  displayName: z.string().trim().min(1).max(100).optional(),
  email: z.string().trim().email().max(255).optional(),
  currentPassword: z.string().min(1).max(128).optional(),
});

export async function GET() {
  try {
    const user = await getCurrentUser();
    return jsonOk({ user });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    const currentUser = await requireUser();
    const body = updateMeSchema.parse(await request.json());
    const user = await updateAccountProfile(currentUser.id, body);
    return jsonOk({ user });
  } catch (err) {
    return handleRouteError(err);
  }
}
