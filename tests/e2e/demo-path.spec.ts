import { expect, test, type Page } from "@playwright/test";

/**
 * Next.js keeps the screens already visited mounted but hidden, so a test id
 * can exist more than once in the document. Only the visible one counts.
 */
function tid(page: Page, id: string) {
  return page.getByTestId(id).filter({ visible: true });
}

/** Types an amount into an action panel, reviews it and confirms it. */
async function act(page: Page, id: string, amount: string | "max") {
  if (amount === "max") await tid(page, `${id}-max`).click();
  else await tid(page, `${id}-amount`).fill(amount);
  await tid(page, `${id}-review`).click();
  await expect(tid(page, `${id}-preview`)).toBeVisible();
  await tid(page, `${id}-confirm`).click();
  await expect(tid(page, `${id}-result`)).toContainText("sim-");
}

const ADVANCED = ["My vault", "Pay", "Sell", "Redeem", "Price"];

/** Opens a screen from the top navigation. The dashboard screens sit under "Advanced". */
async function goTo(page: Page, name: string) {
  const nav = page.getByRole("navigation", { name: "Screens" });
  if (ADVANCED.includes(name)) await nav.getByRole("button", { name: "Advanced" }).click();
  await nav.getByRole("link", { name, exact: true }).click();
}

test("the full demo path: enter, deposit, mint, Sunday, pay, redeem, repay, withdraw", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));

  // Enter: no wallet, a test account with test bonds.
  await page.goto("/vault");
  await tid(page, "enter-demo").click();
  await expect(tid(page, "stat-bond-balance")).toHaveText("10,000.00");
  await expect(tid(page, "clock-limit")).toHaveText("90%");

  // Deposit 1,000 bonds and mint 500 PTSI on Friday.
  await act(page, "deposit", "1000");
  await expect(tid(page, "stat-collateral")).toHaveText("1,000.00");
  await expect(tid(page, "limit-max")).toContainText("976.50");
  await tid(page, "tab-mint").click();
  await act(page, "mint", "500");
  await expect(tid(page, "stat-debt")).toHaveText("500.00");

  // Sunday: the official price is 42 hours old and the limit fell to 85%.
  await tid(page, "clock-sunday").click();
  await expect(tid(page, "clock-now")).toContainText("Sunday");
  await expect(tid(page, "clock-limit")).toHaveText("85%");
  await expect(tid(page, "limit-max")).toContainText("922.25");

  // Pay an invoice straight from collateral, on a Sunday.
  await goTo(page, "Pay");
  await expect(tid(page, "pay-weekday")).toContainText("Sunday");
  await tid(page, "pay-recipient").fill("supplier-acme");
  await act(page, "pay", "300");

  // Redeem 100 PTSI for bonds, 1 to 1.
  await goTo(page, "Redeem");
  await act(page, "redeem", "100");

  // Back in the vault: 800 owed, 400 PTSI left in the wallet.
  await goTo(page, "My vault");
  await expect(tid(page, "stat-debt")).toHaveText("800.00");
  await expect(tid(page, "stat-ptsi-balance")).toHaveText("400.00");

  // Repay everything in the wallet, then withdraw half of the collateral.
  await tid(page, "tab-repay").click();
  await act(page, "repay", "max");
  await expect(tid(page, "stat-debt")).toHaveText("400.00");
  await tid(page, "tab-withdraw").click();
  await act(page, "withdraw", "500");
  await expect(tid(page, "stat-collateral")).toHaveText("500.00");

  // One unit more than the remaining collateral can cover is rejected in one sentence.
  await tid(page, "withdraw-again").click();
  await tid(page, "withdraw-amount").fill("100");
  await tid(page, "withdraw-review").click();
  await expect(tid(page, "withdraw-rejection")).toContainText("Above the current limit.");

  // Every step left a simulated receipt on the Evidence screen.
  await goTo(page, "Evidence");
  await expect(tid(page, "evidence-mode")).toContainText("simulated data");
  await expect(tid(page, "evidence-row")).toHaveCount(6);

  expect(errors).toEqual([]);
});

test("every screen is reachable and keeps the mode strip", async ({ page }) => {
  await page.goto("/vault");
  await tid(page, "enter-demo").click();
  // Three items at the top level; the rest under one menu.
  const nav = page.getByRole("navigation", { name: "Screens" });
  await expect(nav.getByRole("link")).toHaveText(["Demo", "Break It", "Evidence"]);
  for (const name of ["My vault", "Pay", "Sell", "Redeem", "Price", "Break It", "Evidence"]) {
    await goTo(page, name);
    await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toBeVisible();
    await expect(tid(page, "mode-strip")).toContainText("simulated");
    await expect(tid(page, "coming-soon")).toHaveCount(0);
    // Nothing is wider than the screen, with the menu closed or open.
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    expect(await fits()).toBe(true);
    await nav.getByRole("button", { name: "Advanced" }).click();
    expect(await fits()).toBe(true);
    await page.keyboard.press("Escape");
  }
});

test("selling to the vault shows the fee and pays instantly", async ({ page }) => {
  await page.goto("/sell");
  await tid(page, "enter-demo").click();
  await expect(tid(page, "sell-fee")).toContainText("0.2%");
  await act(page, "sell", "1000");
  await goTo(page, "My vault");
  await expect(tid(page, "stat-ptsi-balance")).toHaveText("1,082.83");
  await expect(tid(page, "stat-bond-balance")).toHaveText("9,000.00");
});
