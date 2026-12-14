import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import {
  deletePushSubscription,
  upsertPushSubscription,
} from "@/server/services/notification.service";

const subscribeSchema = z.object({
  endpoint: z.string().url().max(2048),
  keys: z.object({
    p256dh: z.string().min(10).max(512),
    auth: z.string().min(6).max(256),
  }),
  deviceLabel: z.string().max(80).optional(),
});

const deleteSchema = z
  .object({
    id: z.string().uuid().optional(),
    endpoint: z.string().url().max(2048).optional(),
  })
  .refine((v) => Boolean(v.id || v.endpoint), {
    message: "Either id or endpoint is required",
  });

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const body = subscribeSchema.parse(await request.json());
    const userAgent = request.headers.get("user-agent") ?? "";
    const subscription = await upsertPushSubscription(user.id, {
      endpoint: body.endpoint,
      p256dh: body.keys.p256dh,
      auth: body.keys.auth,
      userAgent,
      deviceLabel: body.deviceLabel,
    });
    return jsonOk({ subscription }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const body = deleteSchema.parse(await request.json());
    const removed = await deletePushSubscription(user.id, body);
    return jsonOk({ removed });
  } catch (err) {
    return handleRouteError(err);
  }
}
