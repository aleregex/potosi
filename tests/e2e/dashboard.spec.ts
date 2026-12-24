import { expect, test } from "@playwright/test";
import { LIVE } from "./mode";

test("the dashboard says where PTSI can be used and what it is worth there", async ({ page }) => {
  await page.goto("/vault");
  await page.getByTestId("enter-demo").click();

  const card = page.getByTestId("market-card");
  await expect(card).toContainText("Where you can use your dollars");
  await expect(card).toContainText("Swap for USDC on Soroswap");
  await expect(page.getByTestId("market-lending")).toHaveText("A test pool on testnet lends USDC against PTSI. This app has no screen for it yet.");

  // On testnet the pool is live: other people can swap in it, so only the shape is known.
  if (LIVE) {
    await expect(page.getByTestId("market-rate")).toHaveText(/^1 PTSI = \d\.\d{4} USDC$/);
    await expect(page.getByTestId("market-difference")).toHaveText(/^(at|\d+\.\d{2}% (below|above)) 1 dollar$/);
    await expect(page.getByTestId("market-pool")).toHaveText(/^[\d,]+\.\d{2} PTSI and [\d,]+\.\d{2} USDC in the pool$/);
  } else {
    await expect(page.getByTestId("market-rate")).toHaveText("1 PTSI = 1.0000 USDC");
    await expect(page.getByTestId("market-difference")).toHaveText("at 1 dollar");
    await expect(page.getByTestId("market-pool")).toHaveText("500.00 PTSI and 500.00 USDC in the pool");
    await expect(page.getByTestId("market-warning")).toHaveCount(0);
  }

  // It only reads, and nothing is wider than the screen.
  await expect(card.getByRole("button")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
