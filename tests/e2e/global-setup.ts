import type { FullConfig } from "@playwright/test";
import { requireMode } from "../../scripts/lib/built-mode";

/** The server is up by now, new or left over from before. No test runs against an app of the other mode. */
export default async function globalSetup({ projects }: FullConfig): Promise<void> {
  await requireMode(projects[0].use.baseURL!, process.env.E2E_MODE === "testnet" ? "testnet" : "mock");
}
