import { describe, expect, it } from "vitest";
import { createRateLimiter } from "./rate-limit";

describe("rate limit and caps (T10 denial of wallet)", () => {
  const make = (now: () => number) => createRateLimiter({ perMinute: 3, perDay: 5, globalPerDay: 8, now });

  it("T10 lets a person through up to the per-minute limit, then refuses", () => {
    // 1. One IP sends four requests in the same second.
    const limit = make(() => 0);
    const results = [1, 2, 3, 4].map(() => limit.check("1.1.1.1"));
    // 2. The first three pass; the fourth is refused with how long to wait.
    expect(results.map((r) => r.ok)).toEqual([true, true, true, false]);
    expect(results[3]).toMatchObject({ ok: false, retryAfterSeconds: 60 });
  });

  it("T10 refills after a minute", () => {
    let t = 0;
    const limit = make(() => t);
    [1, 2, 3].forEach(() => limit.check("1.1.1.1"));
    t = 61_000;
    // 1. A minute later the same IP can call again.
    expect(limit.check("1.1.1.1").ok).toBe(true);
  });

  it("T10 caps one IP per day even when it paces itself", () => {
    // 1. A script waits a minute between bursts to dodge the per-minute limit.
    let t = 0;
    const limit = make(() => t);
    const ok: boolean[] = [];
    for (let i = 0; i < 7; i++) {
      ok.push(limit.check("2.2.2.2").ok);
      t += 61_000;
    }
    // 2. The daily cap still stops it after five.
    expect(ok.filter(Boolean)).toHaveLength(5);
  });

  it("T10 caps the whole app per day, across IPs", () => {
    // 1. Many IPs (a botnet, or just popularity) share one daily budget for the model bill.
    const limit = make(() => 0);
    const ok = Array.from({ length: 10 }, (_, i) => limit.check(`10.0.0.${i}`).ok);
    expect(ok.filter(Boolean)).toHaveLength(8);
  });

  it("T10 treats each IP separately", () => {
    const limit = make(() => 0);
    [1, 2, 3].forEach(() => limit.check("3.3.3.3"));
    expect(limit.check("4.4.4.4").ok).toBe(true);
  });
});
