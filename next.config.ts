import type { NextConfig } from "next";
import { API_CSP, SECURITY_HEADERS } from "./src/lib/server/headers";

// No cacheComponents / partial prerendering: a nonce CSP needs every page rendered per request,
// and a prerendered static shell can't carry the nonce (Next.js CSP guide).
const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      { source: "/api/:path*", headers: [{ key: "Content-Security-Policy", value: API_CSP }] },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
