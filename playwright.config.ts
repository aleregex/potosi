import { Keypair } from "@stellar/stellar-sdk";
import { defineConfig, devices } from "@playwright/test";

/** `pnpm test:e2e:testnet` runs the same files against the contracts on Stellar testnet. */
const LIVE = process.env.E2E_MODE === "testnet";
const PORT = Number(process.env.E2E_PORT ?? (LIVE ? 3200 : 3100));
/**
 * On testnet the app is its own fee sponsor, as on the hosted site, so every file
 * finds one. `E2E_SPONSOR=service` builds it to call the standalone service, which
 * only the files that enter with a passkey start: use it with those.
 */
const IN_APP = LIVE && process.env.E2E_SPONSOR !== "service";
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
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  // The whole suite runs at two widths: phone and desktop.
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: `pnpm build && pnpm start -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    // A server left over would hold another run's sponsor key.
    reuseExistingServer: !process.env.CI && !IN_APP,
    timeout: 180_000,
    env: {
      NEXT_PUBLIC_POTOSI_MODE: LIVE ? "testnet" : "mock",
      ...(LIVE ? { NEXT_PUBLIC_POTOSI_SPONSOR_URL: IN_APP ? "/api/sponsor" : `http://localhost:${SPONSOR_PORT}` } : {}),
      ...(IN_APP ? { POTOSI_SPONSOR_SECRET: process.env.E2E_SPONSOR_SECRET! } : {}),
    },
  },
});
