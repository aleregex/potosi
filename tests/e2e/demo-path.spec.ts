import { expect, test, type Page } from "@playwright/test";
import { DEFAULT_PARAMS, SCALE, formatAmount, formatBps, parseAmount, sellQuote, weekdayName } from "../../lib/potosi";
import { HASH, LIVE, STRIP, chainPosition, chainPtsi, chainTerms, ensureReserve, expectChainLimit, newAddress, succeededOnTestnet } from "./mode";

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
  await expect(tid(page, `${id}-result`)).toContainText(HASH);
}

/** Opens a screen from the navigation. On a phone most of them sit under "More". */
async function goTo(page: Page, name: string) {
  const nav = page.getByRole("navigation", { name: "Screens" });
  const link = nav.getByRole("link", { name, exact: true });
  if (!(await link.isVisible())) await nav.getByRole("button", { name: "More" }).click();
  await link.click();
}

test("the full demo path: enter, deposit, mint, Sunday, pay, redeem, repay, withdraw", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));

  if (LIVE) await ensureReserve(100n * SCALE);

  // Enter: no wallet, a test account with test bonds.
  await page.goto("/vault");
  await tid(page, "enter-demo").click();
  await expect(tid(page, "stat-bond-balance")).toHaveText("10,000.00");
  if (LIVE) await expect(tid(page, "limit-percent")).toHaveText(formatBps((await chainTerms()).maxLtvBps));
  else await expect(tid(page, "clock-limit")).toHaveText("90%");

  // Deposit 1,000 bonds and mint 500 PTSI, on Friday in the simulation.
  await act(page, "deposit", "1000");
  await expect(tid(page, "stat-collateral")).toHaveText("1,000.00");
  if (LIVE) await expectChainLimit(tid(page, "limit-max"), 1_000n * SCALE, formatAmount);
  else await expect(tid(page, "limit-max")).toContainText("976.50");
  await tid(page, "tab-mint").click();
  await act(page, "mint", "500");
  await expect(tid(page, "stat-debt")).toHaveText("500.00");

  // Sunday: the official price is 42 hours old and the limit fell to 85%.
  // Nobody can move the clock of a real network: there the limit is the one of today.
  if (LIVE) {
    await expect(tid(page, "demo-clock")).toHaveCount(0);
    await expect(tid(page, "limit-percent")).toHaveText(formatBps((await chainTerms()).maxLtvBps));
    await expectChainLimit(tid(page, "limit-max"), 1_000n * SCALE, formatAmount);
  } else {
    await tid(page, "clock-sunday").click();
    await expect(tid(page, "clock-now")).toContainText("Sunday");
    await expect(tid(page, "clock-limit")).toHaveText("85%");
    await expect(tid(page, "limit-max")).toContainText("922.25");
  }

  // Pay an invoice straight from collateral, on a Sunday in the simulation.
  await goTo(page, "Pay");
  await expect(tid(page, "pay-weekday")).toContainText(LIVE ? weekdayName(Date.now() / 1000) : "Sunday");
  const supplier = LIVE ? newAddress() : "supplier-acme";
  await tid(page, "pay-recipient").fill(supplier);
  await act(page, "pay", "300");
  if (LIVE) expect(await chainPtsi(supplier)).toBe(300n * SCALE);

  // Redeem 100 PTSI for bonds, 1 to 1.
  await goTo(page, "Swap for bonds");
  await act(page, "redeem", "100");

  // Back in the vault: 800 owed, 400 PTSI left in the wallet.
  await goTo(page, "Overview");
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

  // The vault contract itself has the same numbers.
  if (LIVE) {
    const address = await tid(page, "account-address").getAttribute("title");
    expect(await chainPosition(address!)).toMatchObject({ collateral: 500n * SCALE, debt: 400n * SCALE });
  }

  // Every step left a receipt on the Evidence screen.
  await goTo(page, "Evidence");
  await expect(tid(page, "evidence-mode")).toContainText(LIVE ? "testnet data" : "simulated data");
  await expect(tid(page, "evidence-row")).toHaveCount(6);
  if (LIVE) {
    for (const link of await tid(page, "evidence-row").getByRole("link").all()) {
      const hash = (await link.textContent())!;
      await expect(link).toHaveAttribute("href", `https://stellar.expert/explorer/testnet/tx/${hash}`);
      expect(await succeededOnTestnet(hash)).toBe(true);
    }
  }

  expect(errors).toEqual([]);
});

test("every screen is reachable and keeps the mode strip", async ({ page }) => {
  await page.goto("/vault");
  await tid(page, "enter-demo").click();
  // A wide window lists every screen in the sidebar; a phone has three tabs and the rest under "More".
  const phone = page.viewportSize()!.width < 1024;
  const nav = page.getByRole("navigation", { name: "Screens" });
  await expect(nav.getByRole("link")).toHaveText(
    phone
      ? ["Overview", "Tour", "Break It"]
      : ["Overview", "Guided tour", "Price", "Helper", "Pay", "Sell", "Swap for bonds", "Lending", "From Ethereum", "Break It", "Evidence", "Usage"],
  );
  for (const name of ["Overview", "Pay", "Sell", "Swap for bonds", "Price", "Lending", "From Ethereum", "Break It", "Evidence", "Usage"]) {
    await goTo(page, name);
    await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toBeVisible();
    await expect(tid(page, "mode-strip")).toContainText(STRIP);
    await expect(tid(page, "coming-soon")).toHaveCount(0);
    // Nothing is wider than the screen, with the menu closed or open.
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    expect(await fits()).toBe(true);
    if (phone) {
      await nav.getByRole("button", { name: "More" }).click();
      expect(await fits()).toBe(true);
      await page.keyboard.press("Escape");
    }
  }
});

test("selling to the vault shows the fee and pays instantly", async ({ page }) => {
  await page.goto("/sell");
  await tid(page, "enter-demo").click();
  await expect(tid(page, "sell-fee")).toContainText("0.2%");
  await act(page, "sell", "1000");
  // On testnet the price is the one the vault says it used.
  let paid = "1,082.83";
  if (LIVE) {
    const price = (await tid(page, "sell-result").textContent())!.match(/\$(\d+\.\d{7}) per bond/)![1];
    paid = formatAmount(sellQuote(1_000n * SCALE, parseAmount(price)!, DEFAULT_PARAMS).out);
  }
  await goTo(page, "Overview");
  await expect(tid(page, "stat-ptsi-balance")).toHaveText(paid);
  await expect(tid(page, "stat-bond-balance")).toHaveText("9,000.00");
});
