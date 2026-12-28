import type { FullConfig } from "@playwright/test";
import { requireMode } from "../../scripts/lib/built-mode";
import { requireTestnetSite } from "../../scripts/lib/site-run";

/** The server is up by now, new, left over from before or deployed. No test runs against an app of the other mode. */
export default async function globalSetup({ projects }: FullConfig): Promise<void> {
  const url = projects[0].use.baseURL!;
  if (process.env.E2E_SITE) return requireTestnetSite(url);
  await requireMode(url, process.env.E2E_MODE === "testnet" ? "testnet" : "mock");
}
