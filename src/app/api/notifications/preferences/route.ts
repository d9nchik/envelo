import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { updateNotificationPreferences } from "@/server/services/notification.service";

const preferencesSchema = z.object({
  enabled: z.boolean().optional(),
  badgeEnabled: z.boolean().optional(),
  notifyNewTransactions: z.boolean().optional(),
  notifyScheduledDue: z.boolean().optional(),
  notifySharedActivity: z.boolean().optional(),
});

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const body = preferencesSchema.parse(await request.json());
    const preferences = await updateNotificationPreferences(user.id, body);
    return jsonOk({ preferences });
  } catch (err) {
    return handleRouteError(err);
  }
}
