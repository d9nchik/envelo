import { NextResponse } from "next/server";
import { ZodError } from "zod";

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
    public readonly headers?: Record<string, string>,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export function jsonOk<T>(data: T, status = 200) {
  const safeBody = JSON.stringify(data, (_key, value) =>
    typeof value === "bigint" ? value.toString() : value,
  );
  return new NextResponse(safeBody, {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export function handleRouteError(err: unknown) {
  if (err instanceof HttpError) {
    return NextResponse.json(
      { error: err.message, code: err.code },
      { status: err.status, headers: err.headers },
    );
  }
  if (err instanceof ZodError) {
    return NextResponse.json(
      {
        error: err.issues[0]?.message ?? "Invalid request payload",
        issues: err.issues,
      },
      { status: 400 },
    );
  }
  console.error("[envelo:api] Unhandled error:", err);
  return NextResponse.json({ error: "Internal server error" }, { status: 500 });
}

/**
 * Basic same-origin CSRF check for mutating API routes (NFR-011).
 * Honors X-Forwarded-Host when deployed behind reverse proxies (e.g. Coolify/Traefik).
 */
export function assertSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return; // Non-browser clients / same-origin fetch without Origin
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const host = forwardedHost || request.headers.get("host");
  if (!host) return;
  try {
    const originHost = new URL(origin).host;
    const normalizedHost = host.replace(/:(80|443)$/, "");
    if (originHost !== normalizedHost && originHost !== host) {
      throw new HttpError(403, "Cross-origin request rejected", "CSRF_MISMATCH");
    }
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(403, "Invalid Origin header", "CSRF_INVALID");
  }
}
