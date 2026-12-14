import { isPerfEnabled, recordApiCall } from "@/lib/perf/client-metrics";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function apiFetch<T>(
  url: string,
  options?: RequestInit,
): Promise<T> {
  const perfOn = isPerfEnabled();
  const startMs = perfOn ? performance.now() : 0;
  const method = (options?.method ?? "GET").toUpperCase();

  let res: Response;
  try {
    res = await fetch(url, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(options?.headers ?? {}),
      },
    });
  } catch (err) {
    if (perfOn) {
      recordApiCall({
        url,
        method,
        durationMs: performance.now() - startMs,
        bytes: 0,
        parseMs: 0,
        ok: false,
      });
    }
    throw err;
  }

  let data: unknown = {};
  if (perfOn) {
    const text = await res.text().catch(() => "");
    const parseStart = performance.now();
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = {};
    }
    const parseMs = performance.now() - parseStart;
    recordApiCall({
      url,
      method,
      durationMs: performance.now() - startMs,
      bytes: text.length,
      parseMs,
      ok: res.ok,
    });
  } else {
    data = await res.json().catch(() => ({}));
  }

  if (!res.ok) {
    throw new ApiError(
      res.status,
      (data as { error?: string }).error ?? `Request failed (${res.status})`,
      (data as { code?: string }).code,
    );
  }
  return data as T;
}
