import { defineConfig, devices } from "@playwright/test";

/** `pnpm test:e2e:testnet` runs the same files against the contracts on Stellar testnet. */
const LIVE = process.env.E2E_MODE === "testnet";
const PORT = Number(process.env.E2E_PORT ?? (LIVE ? 3200 : 3100));
/** The passkey tests start their own fee sponsor here, and the app is built to call it. */
const SPONSOR_PORT = Number(process.env.E2E_SPONSOR_PORT ?? 3187);

export default defineConfig({
  testDir: "./tests/e2e",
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
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: {
      NEXT_PUBLIC_POTOSI_MODE: LIVE ? "testnet" : "mock",
      ...(LIVE ? { NEXT_PUBLIC_POTOSI_SPONSOR_URL: `http://localhost:${SPONSOR_PORT}` } : {}),
    },
  },
});
