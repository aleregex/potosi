import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

const PAGES = ["tsx", "ts", "jsx", "js"];

/**
 * No other site may show this one in a frame. The policy says only that: one for
 * scripts has to be tried with the wallets and Pollar first (docs/security.md).
 */
const HEADERS = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  // For browsers that do not know the one above.
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
];

/** Screens that changed their address. The old ones are in links and documents already sent. */
const MOVED = { "/profile": "/settings", "/operations": "/movements", "/dollars": "/loan" };
const LANGUAGES = "/:lang(es|en|pt)";

/** Pages in `.dev.tsx` files exist only under `next dev`. A build does not see them, so nothing of theirs is in it. */
const nextConfig = (phase: string): NextConfig => ({
  pageExtensions: phase === PHASE_DEVELOPMENT_SERVER ? ["dev.tsx", ...PAGES] : PAGES,
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  redirects: () =>
    Object.entries(MOVED).flatMap(([source, destination]) => [
      { source, destination, permanent: false },
      { source: `${LANGUAGES}${source}`, destination: `/:lang${destination}`, permanent: false },
    ]),
  headers: () => [{ source: "/:path*", headers: HEADERS }],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
});

export default nextConfig;
