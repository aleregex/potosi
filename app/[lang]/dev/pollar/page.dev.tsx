import type { Metadata } from "next";
import { PollarPage } from "./pollar-page";

export const metadata: Metadata = { title: "Pollar check", robots: { index: false, follow: false } };

/**
 * Only `next dev` takes `.dev.tsx` files for pages (next.config.ts), so neither
 * this address nor what it imports is in a production build.
 */
export default function Page() {
  return <PollarPage />;
}
