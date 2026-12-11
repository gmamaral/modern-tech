type Options = { perMinute: number; perDay: number; globalPerDay: number; now?: () => number };
export type RateResult = { ok: true } | { ok: false; retryAfterSeconds: number };

const MINUTE = 60_000;
const DAY = 86_400_000;

/**
 * In-memory limits per IP and for the whole instance (T10). On serverless each instance has its
 * own memory, so in production pair this with the host's rate limiting or a shared store.
 */
export function createRateLimiter({ perMinute, perDay, globalPerDay, now = Date.now }: Options) {
  const hits = new Map<string, number[]>();
  let global: number[] = [];

  return {
    check(ip: string): RateResult {
      const t = now();
      global = global.filter((h) => t - h < DAY);
      const mine = (hits.get(ip) ?? []).filter((h) => t - h < DAY);
      const lastMinute = mine.filter((h) => t - h < MINUTE);
      if (global.length >= globalPerDay) return { ok: false, retryAfterSeconds: Math.ceil((DAY - (t - global[0])) / 1000) };
      if (mine.length >= perDay) return { ok: false, retryAfterSeconds: Math.ceil((DAY - (t - mine[0])) / 1000) };
      if (lastMinute.length >= perMinute) return { ok: false, retryAfterSeconds: Math.ceil((MINUTE - (t - lastMinute[0])) / 1000) };
      mine.push(t);
      global.push(t);
      hits.set(ip, mine);
      return { ok: true };
    },
  };
}
