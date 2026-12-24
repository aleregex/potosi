import { expect, test, type Page } from "@playwright/test";
import { HASH, LIVE, succeededOnTestnet } from "./mode";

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

const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

/** Types an amount or takes the maximum, confirms, and returns what the result says. */
async function act(page: Page, id: string, amount: string | "max"): Promise<string> {
  if (amount === "max") await tid(page, `${id}-max`).click();
  else await tid(page, `${id}-amount`).fill(amount);
  await tid(page, `${id}-review`).click();
  await tid(page, `${id}-confirm`).click();
  await expect(tid(page, `${id}-result`)).toContainText(HASH);
  return (await tid(page, `${id}-result`).textContent())!;
}

async function lendWith(page: Page, kind: string, amount: string | "max"): Promise<string> {
  await tid(page, `lend-tab-${kind}`).click();
  return act(page, `lend-${kind}`, amount);
}

/** Starts on the lending screen, gets 150 PTSI on the overview and comes back. */
async function withPtsi(page: Page) {
  await page.goto("/lend");
  await expect(tid(page, "lend-headline")).toContainText("The lending pool holds");
  expect(await fits(page)).toBe(true);
  await tid(page, "enter-demo").click();
  await expect(tid(page, "lend-empty")).toContainText("You have no PTSI yet");
  await goTo(page, "Overview");
  await act(page, "deposit", "200");
  await tid(page, "tab-mint").click();
  await act(page, "mint", "150");
  await goTo(page, "Lending");
  await expect(tid(page, "lend-wallet-ptsi")).toHaveText("150.00");
}

/** Supply, borrow, and a loan over the limit that the pool refuses. */
async function supplyAndBorrow(page: Page) {
  const supplied = await lendWith(page, "supply", "100");
  await expect(tid(page, "lend-supplied")).toHaveText("100.00");
  const borrowed = await lendWith(page, "borrow", "60");
  await expect(tid(page, "lend-wallet-usdc")).toHaveText("60.00");
  await expect(tid(page, "lend-owed")).toContainText("60.00");
  expect(await fits(page)).toBe(true);

  await tid(page, "lend-borrow-again").click();
  await tid(page, "lend-borrow-amount").fill("20");
  await tid(page, "lend-borrow-review").click();
  await expect(tid(page, "lend-borrow-rejection")).toContainText("you would owe more than your supplied PTSI allows");
  await expect(tid(page, "lend-borrow-rejection")).toContainText("InvalidHf, 1205");
  await expect(tid(page, "lend-borrow-confirm")).toHaveCount(0);
  expect(await fits(page)).toBe(true);
  return [supplied, borrowed];
}

test("the simulated pool: supply, borrow, a refusal, pay back and take the PTSI back", async ({ page }) => {
  test.skip(LIVE, "the testnet pool has its own test");
  await withPtsi(page);
  await supplyAndBorrow(page);
  await lendWith(page, "repay", "max");
  await expect(tid(page, "lend-owed")).toHaveText("0.00");
  await lendWith(page, "withdraw", "max");
  await expect(tid(page, "lend-wallet-ptsi")).toHaveText("150.00");
});

test("the testnet pool: supply, borrow, a refusal, pay back with interest and take the PTSI back", async ({ page }) => {
  test.skip(!LIVE, "needs testnet");
  await withPtsi(page);
  const results = await supplyAndBorrow(page);

  // All that was borrowed goes back, and interest leaves a remainder.
  results.push(await lendWith(page, "repay", "max"));
  await expect(tid(page, "lend-interest")).toBeVisible();
  await tid(page, "lend-interest-get").click();
  await expect(tid(page, "lend-interest")).toContainText(HASH);
  await expect(tid(page, "lend-wallet-usdc")).not.toHaveText("0.00");
  await tid(page, "lend-repay-again").click();
  results.push(await act(page, "lend-repay", "max"));
  await expect(tid(page, "lend-owed")).toHaveText("0.00");
  results.push(await lendWith(page, "withdraw", "max"));
  await expect(tid(page, "lend-supplied")).toHaveText("0.00");

  for (const result of results) expect(await succeededOnTestnet(result.match(/[0-9a-f]{64}/)![0])).toBe(true);
});
