import { z } from "zod";
import { requireAdmin } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import {
  createUserDirectly,
  createUserInvitation,
  listAllUsersAndInvites,
} from "@/server/services/admin.service";

const postSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("invite"),
    email: z.string().email(),
    displayName: z.string().max(80).optional(),
    isAdmin: z.boolean().optional(),
    expiresInDays: z.number().int().min(1).max(30).optional(),
  }),
  z.object({
    mode: z.literal("direct"),
    email: z.string().email(),
    displayName: z.string().min(1).max(80),
    password: z.string().min(8, "Password must be at least 8 characters"),
    isAdmin: z.boolean().optional(),
  }),
]);

export async function GET() {
  try {
    await requireAdmin();
    const data = await listAllUsersAndInvites();
    return jsonOk(data);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const admin = await requireAdmin();
    const body = postSchema.parse(await request.json());

    if (body.mode === "invite") {
      const created = await createUserInvitation(admin.id, body);
      const data = await listAllUsersAndInvites();
      return jsonOk(
        {
          inviteUrlPath: `/invite/${created.rawToken}`,
          invite: created.invite,
          ...data,
        },
        201,
      );
    }

    const user = await createUserDirectly(body);
    const data = await listAllUsersAndInvites();
    return jsonOk({ user, ...data }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
