import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { API_CSP, SECURITY_HEADERS, buildCsp } from "./headers";
import { proxy, config as proxyConfig } from "@/proxy";
import nextConfig from "../../../next.config";

const directives = (csp: string) => new Map(csp.split(";").map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));

describe("security headers (T14)", () => {
  it("T14 builds a strict, nonce-based CSP for pages", () => {
    const csp = directives(buildCsp("abc123", false));
    // 1. Scripts run only with this request's nonce; no inline or eval scripts in production.
    expect(csp.get("script-src")).toEqual(["'self'", "'nonce-abc123'", "'strict-dynamic'"]);
    // 2. Nothing can frame the app, load plugins, change the base URL or post forms elsewhere.
    expect(csp.get("frame-ancestors")).toEqual(["'none'"]);
    expect(csp.get("object-src")).toEqual(["'none'"]);
    expect(csp.get("base-uri")).toEqual(["'self'"]);
    expect(csp.get("form-action")).toEqual(["'self'"]);
    // 3. The browser may only call our own API: cell data can't be sent anywhere else.
    expect(csp.get("connect-src")).toEqual(["'self'"]);
    // 4. The stated trade-off: inline styles are allowed, inline scripts are not.
    expect(csp.get("style-src")).toEqual(["'self'", "'unsafe-inline'"]);
  });

  it("T14 allows eval only in development, for React's dev tools", () => {
    expect(buildCsp("n", true)).toContain("'unsafe-eval'");
    expect(buildCsp("n", false)).not.toContain("'unsafe-eval'");
  });

  it("T14 the proxy sets a fresh nonce on every page request", async () => {
    const a = proxy(new NextRequest("http://localhost:3000/")).headers.get("content-security-policy")!;
    const b = proxy(new NextRequest("http://localhost:3000/")).headers.get("content-security-policy")!;
    // 1. Two requests, two different nonces: an attacker can't reuse one.
    const nonce = (csp: string) => /'nonce-([^']+)'/.exec(csp)?.[1];
    expect(nonce(a)).toBeTruthy();
    expect(nonce(a)).not.toBe(nonce(b));
  });

  it("T14 the proxy skips the API and static files, which get headers from next.config", () => {
    const source = (proxyConfig.matcher[0] as { source: string }).source;
    expect(source).toContain("api");
    expect(source).toContain("_next/static");
  });

  it("T14 next.config sends the other headers everywhere and a no-content CSP on the API", async () => {
    const rules = await nextConfig.headers!();
    const all = rules.find((r) => r.source === "/:path*")!;
    const names = all.headers.map((h) => h.key.toLowerCase());
    // 1. nosniff, no referrer, no camera, mic or location, isolated window, HTTPS only, no framing.
    for (const h of SECURITY_HEADERS) expect(names).toContain(h.key.toLowerCase());
    expect(Object.fromEntries(SECURITY_HEADERS.map((h) => [h.key, h.value]))).toMatchObject({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cross-Origin-Opener-Policy": "same-origin",
    });
    // 2. The API returns JSON only, so its CSP allows nothing at all.
    const api = rules.find((r) => r.source === "/api/:path*")!;
    expect(api.headers).toContainEqual({ key: "Content-Security-Policy", value: API_CSP });
  });
});
