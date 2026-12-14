import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { ingestClientPerfReport } from "@/server/services/perf.service";

const reactStatSchema = z.object({
  id: z.string().min(1).max(64),
  commits: z.number().int().min(0).max(100_000),
  avgMs: z.number().min(0).max(60_000),
  maxMs: z.number().min(0).max(60_000),
  totalMs: z.number().min(0).max(600_000),
  slowCommits: z.number().int().min(0).max(100_000),
});

const apiStatSchema = z.object({
  endpoint: z.string().min(1).max(160),
  method: z.string().min(1).max(12),
  count: z.number().int().min(0).max(10_000),
  avgMs: z.number().min(0).max(120_000),
  maxMs: z.number().min(0).max(120_000),
  avgBytes: z.number().min(0).max(100_000_000),
  maxBytes: z.number().min(0).max(100_000_000),
  maxParseMs: z.number().min(0).max(60_000),
  duplicateCalls: z.number().int().min(0).max(10_000),
  errors: z.number().int().min(0).max(10_000),
});

const slowInteractionSchema = z.object({
  name: z.string().min(1).max(40),
  durationMs: z.number().min(0).max(60_000),
});

const ingestSchema = z.object({
  route: z.string().min(1).max(200),
  deviceType: z.enum(["mobile", "tablet", "desktop"]),
  isPwa: z.boolean(),
  viewportWidth: z.number().int().min(0).max(10_000),
  viewportHeight: z.number().int().min(0).max(10_000),
  domNodes: z.number().int().min(0).max(500_000),
  jsHeapUsedMb: z.number().min(0).max(32_000).nullable(),
  fps: z.number().int().min(0).max(240),
  p95FrameMs: z.number().min(0).max(10_000),
  droppedFrames: z.number().int().min(0).max(100_000),
  lcpMs: z.number().min(0).max(120_000).nullable(),
  cls: z.number().min(0).max(100),
  inpMs: z.number().min(0).max(60_000).nullable(),
  longTaskCount: z.number().int().min(0).max(100_000),
  longTaskMaxMs: z.number().min(0).max(60_000),
  totalBlockingMs: z.number().min(0).max(600_000),
  reactRenders: z.array(reactStatSchema).max(20).default([]),
  apiCalls: z.array(apiStatSchema).max(20).default([]),
  slowInteractions: z.array(slowInteractionSchema).max(15).default([]),
});

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();

    const rawText = await request.text();
    if (!rawText || rawText.length > 32_768) {
      return jsonOk({ accepted: false }, 202);
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      return jsonOk({ accepted: false }, 202);
    }

    const body = ingestSchema.parse(parsedJson);
    const userAgent = request.headers.get("user-agent") ?? "";

    const res = await ingestClientPerfReport(user.id, {
      ...body,
      userAgent,
    });

    return jsonOk({ accepted: res.stored, id: res.id }, res.stored ? 201 : 202);
  } catch (err) {
    return handleRouteError(err);
  }
}
