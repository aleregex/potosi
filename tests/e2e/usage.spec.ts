import { expect, test, type Page } from "@playwright/test";
import { SCALE, formatAmount, shortAddress } from "../../lib/potosi";
import { LIVE, chainTotals, succeededOnTestnet } from "./mode";

/** Screens already visited stay mounted but hidden: only the visible one counts. */
function tid(page: Page, id: string) {
  return page.getByTestId(id).filter({ visible: true });
}

async function goTo(page: Page, name: string) {
  const nav = page.getByRole("navigation", { name: "Screens" }).filter({ visible: true });
  const link = nav.getByRole("link", { name, exact: true });
  if (!(await link.isVisible())) await nav.getByRole("button", { name: "More" }).click();
  await link.click();
}

const home = (page: Page) => page.getByRole("link", { name: "Potosí home" }).filter({ visible: true }).click();

const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

/** Locks 100 bonds from the vault screen and returns what the result says. */
async function lock(page: Page): Promise<string> {
  await tid(page, "enter-demo").click();
  await expect(tid(page, "stat-bond-balance")).toHaveText("10,000.00");
  await tid(page, "deposit-amount").fill("100");
  await tid(page, "deposit-review").click();
  await tid(page, "deposit-confirm").click();
  await expect(tid(page, "deposit-result")).toContainText(LIVE ? /[0-9a-f]{64}/ : /sim-/);
  return (await tid(page, "deposit-result").textContent())!;
}

test("what was done shows up on the landing page and on the usage page", async ({ page }) => {
  test.skip(LIVE, "the simulation's history starts empty; the network's does not");
  await page.goto("/");
  await expect(tid(page, "activity-empty")).toContainText("No activity yet");

  await tid(page, "start-story").click();
  await goTo(page, "Overview");
  await lock(page);
  await home(page);
  await expect(tid(page, "activity-row")).toHaveCount(1);
  await expect(tid(page, "activity-row")).toContainText("Locked 100.00 bonds");
  await expect(tid(page, "activity-row")).toContainText("Simulated");
  expect(await fits(page)).toBe(true);

  // From the landing page.
  await tid(page, "usage-link").click();
  await expect(page).toHaveURL(/\/usage$/);
  await expect(tid(page, "usage-accounts")).toHaveText("1");
  await expect(tid(page, "usage-headline")).toContainText("bonds are locked in the vault");
  await expect(tid(page, "activity-row")).toContainText("Locked 100.00 bonds");
  expect(await fits(page)).toBe(true);

  // And from the navigation, which on a phone lists it under "More".
  await goTo(page, "Overview");
  await goTo(page, "Usage");
  await expect(tid(page, "usage-bonds-locked")).toBeVisible();
});

test("a real lock is listed with its transaction, and the usage figures are the vault's", async ({ page }) => {
  test.skip(!LIVE, "needs testnet");
  await page.goto("/vault");
  const hash = (await lock(page)).match(/[0-9a-f]{64}/)![0];
  const address = (await tid(page, "account-address").getAttribute("title"))!;

  await home(page);
  const row = tid(page, "activity-section").locator(`[data-testid="activity-row"][data-hash="${hash}"]`);
  // The RPC can take a few seconds to hand out a new event.
  await expect(async () => {
    if (!(await row.isVisible())) await tid(page, "activity-refresh").click();
    await expect(row).toBeVisible({ timeout: 10_000 });
  }).toPass({ timeout: 90_000 });
  await expect(row).toContainText("Locked 100.00 bonds");
  await expect(row).toContainText(shortAddress(address));
  await expect(row.getByTestId("activity-link")).toHaveAttribute("href", `https://stellar.expert/explorer/testnet/tx/${hash}`);
  expect(await succeededOnTestnet(hash)).toBe(true);
  expect(await fits(page)).toBe(true);

  await tid(page, "usage-link").click();
  await expect(tid(page, "usage-window")).toContainText("not all-time totals");
  // Other people use the vault too: read both again until they are of the same moment.
  await expect(async () => {
    await tid(page, "usage-refresh").click();
    await expect(tid(page, "usage-refresh")).toBeEnabled({ timeout: 30_000 });
    const { collateral } = await chainTotals();
    expect(collateral).toBeGreaterThanOrEqual(100n * SCALE);
    await expect(tid(page, "usage-bonds-locked")).toHaveText(formatAmount(collateral), { timeout: 1_000 });
  }).toPass({ timeout: 90_000 });
  expect(await fits(page)).toBe(true);
});
