import { Keypair } from "@stellar/stellar-sdk";
import { defineConfig, devices } from "@playwright/test";
import { siteOf } from "./scripts/lib/site-run";

/**
 * `E2E_SITE=<https url>` runs the files against a deployed site: testnet, no
 * local build or server, and the site pays its own fees. `pnpm test:e2e:site`.
 */
const SITE = process.env.E2E_SITE ? siteOf(process.env.E2E_SITE) : null;
// Kept in the environment, which the global setup and the test processes read.
if (SITE) process.env.E2E_MODE = "testnet";

/** `pnpm test:e2e:testnet` runs the same files against the contracts on Stellar testnet. */
const LIVE = process.env.E2E_MODE === "testnet";
const PORT = Number(process.env.E2E_PORT ?? (LIVE ? 3200 : 3100));
/**
 * On testnet the app is its own fee sponsor, as on the hosted site, so every file
 * finds one. `E2E_SPONSOR=service` builds it to call the standalone service, which
 * only the files that enter with a passkey start: use it with those.
 */
const IN_APP = LIVE && !SITE && process.env.E2E_SPONSOR !== "service";
const SPONSOR_PORT = Number(process.env.E2E_SPONSOR_PORT ?? 3187);
// A new key for the run. Kept in the environment, which the test processes inherit.
if (IN_APP) process.env.E2E_SPONSOR_SECRET ??= Keypair.random().secret();

export default defineConfig({
  testDir: "./tests/e2e",
  // Checks that the server is of this mode, whoever started it.
  globalSetup: "./tests/e2e/global-setup.ts",
  // Real transactions take seconds each, and the public network limits how many requests one address makes.
  fullyParallel: !LIVE,
  workers: LIVE ? 1 : undefined,
  timeout: LIVE ? 300_000 : 30_000,
  expect: { timeout: LIVE ? 60_000 : 5_000 },
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: {
    baseURL: SITE ?? `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  // The whole suite runs at two widths: phone and desktop.
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  webServer: SITE ? undefined : {
    command: `pnpm build && pnpm start -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    // A server left over would hold another run's sponsor key.
    reuseExistingServer: !process.env.CI && !IN_APP,
    timeout: 180_000,
    env: {
      NEXT_PUBLIC_POTOSI_MODE: LIVE ? "testnet" : "mock",
      // No test can sign in with Google: the run is of the app's own ways in, whatever .env says.
      NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY: "",
      // And never of mainnet, where the money is real.
      NEXT_PUBLIC_POLLAR_MAINNET_PUBLISHABLE_KEY: "",
      ...(LIVE ? { NEXT_PUBLIC_POTOSI_SPONSOR_URL: IN_APP ? "/api/sponsor" : `http://localhost:${SPONSOR_PORT}` } : {}),
      ...(IN_APP ? { POTOSI_SPONSOR_SECRET: process.env.E2E_SPONSOR_SECRET! } : {}),
    },
  },
});
