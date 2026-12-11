import type { NextConfig } from "next";

const api = process.env.API_INTERNAL_URL || "http://localhost:4000";

const nextConfig: NextConfig = {
  // The browser only ever talks to this origin; /api/* is proxied to Express.
  // Same-origin means the session cookie is httpOnly + SameSite=Lax with no CORS.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${api}/api/:path*` }];
  },
  experimental: {
    // Allow document uploads through the proxy (Express enforces the real limit).
    proxyClientMaxBodySize: "30mb",
    // Default is 30 s, which cut off slower model answers mid-stream.
    proxyTimeout: 180_000,
  },
  poweredByHeader: false,
};

export default nextConfig;
