import { z } from "zod";
import { BatchSchema } from "@/lib/ai/schema";
import { PROVIDERS, isAllowedModel, type Provider } from "@/lib/ai/models";
import { runBatch } from "@/lib/ai/run";
import { ProviderError, availableProviders, callModel } from "@/lib/ai/providers";
import { createRateLimiter } from "@/lib/server/rate-limit";
import { logEvent } from "@/lib/server/log";

const MAX_BODY_BYTES = 256 * 1024;

const BodySchema = z
  .object({
    provider: z.enum(PROVIDERS as [Provider, ...Provider[]]),
    model: z.string().max(100),
    batch: BatchSchema,
  })
  .strict();

const limiter = createRateLimiter({ perMinute: 10, perDay: 200, globalPerDay: 2000 });

const fail = (status: number, error: string, message: string, headers: HeadersInit = {}) =>
  Response.json({ error, message }, { status, headers });

const clientIp = (req: Request) =>
  req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";

/** CSRF (T13): only our own page may call this. No Origin, the "null" origin or another host is refused. */
function sameOrigin(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  const origin = req.headers.get("origin");
  if (!origin || origin === "null") return false;
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    return false;
  }
  const expected = req.headers.get("x-forwarded-host")?.split(",")[0].trim() || req.headers.get("host") || new URL(req.url).host;
  return host === expected;
}

// Only POST is exported, so Next.js answers 405 to every other method (T13).
export async function POST(req: Request) {
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json"))
    return fail(415, "bad_content_type", "The request must be JSON.");
  if (!sameOrigin(req)) return fail(403, "forbidden", "This endpoint only accepts requests from the app itself.");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return fail(413, "too_large", "The request is too large.");

  const text = await req.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return fail(413, "too_large", "The request is too large.");

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return fail(400, "bad_request", "The request could not be read.");
  }
  const body = BodySchema.safeParse(json);
  if (!body.success) return fail(400, "bad_request", "The request could not be read.");
  const { provider, model, batch } = body.data;

  if (!isAllowedModel(provider, model)) return fail(400, "bad_model", "That model is not available.");
  if (!availableProviders().includes(provider)) return fail(503, "ai_unavailable", "AI suggestions are not configured on this server.");

  const rate = limiter.check(clientIp(req));
  if (!rate.ok)
    return fail(429, "rate_limited", "Too many AI requests. Try again later.", { "Retry-After": String(rate.retryAfterSeconds) });

  try {
    const result = await runBatch(batch, { provider, model }, callModel);
    logEvent("ai_batch", { provider, model, rows: batch.rows.length, kept: result.findings.length, dropped: result.dropped, reasons: result.reasons.join(",") });
    return Response.json({ findings: result.findings, dropped: result.dropped });
  } catch (e) {
    const code = e instanceof ProviderError ? e.code : "internal";
    logEvent("ai_error", { provider, model, code });
    return fail(502, "ai_failed", "The AI provider didn't answer. The other checks still work.");
  }
}
