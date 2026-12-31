/**
 * Buying test bonds with test USDC, from the button of the bonds to
 * the receipt and the deposit after it, in both languages. Simulated only: the
 * desk of testnet has a rehearsal of its own (scripts/deploy-desk.ts).
 */
import { expect, test, type Page } from "@playwright/test";
import { COPY } from "../../lib/i18n/load";
import { fill, type Locale } from "../../lib/i18n";
import { SCALE, TEST_USDC, bondsFor, formatCount, formatWhole } from "../../lib/potosi";
import { INITIAL_NAV } from "../../lib/potosi/mock/world";
import { LIVE, bondsOf } from "./mode";
import { enterEarn, fits, goOn, goPlace, pressConfirm, pressLeave, receiptHash, solidOnes, takeBonds, tid } from "./nav";

test.skip(LIVE, "The desk is not part of the testnet suite.");

const BROWSER: Record<Locale, string> = { es: "es-AR", en: "en-US", pt: "pt-BR" };

async function looksRight(page: Page) {
  expect(await fits(page)).toBe(true);
  expect(await (await solidOnes(page)).count()).toBeLessThanOrEqual(1);
}

/** The stamp of a receipt is over the paper and must not be over its figure. */
async function stampIsClear(page: Page) {
  const covered = await tid(page, "receipt-amount").evaluate((amount) => {
    const text = document.createRange();
    text.selectNodeContents(amount);
    const a = text.getBoundingClientRect();
    const b = amount.closest("section")!.querySelector('[data-testid="stamp"]')!.getBoundingClientRect();
    return a.right > b.left && a.left < b.right && a.bottom > b.top + 4 && a.top < b.bottom;
  });
  expect(covered).toBe(false);
}

for (const locale of ["es", "en"] as const) {
  test.describe(locale, () => {
    test.use({ locale: BROWSER[locale] });

    test("somebody with no bonds buys some with test USDC, and one press also deposits them", async ({ page }) => {
      const t = COPY[locale];
      await enterEarn(page);
      // The first step is the test USDC, and nothing sells or gives bonds before it.
      await expect(tid(page, "get-usdc")).toHaveText(fill(t.buy.getUsdc, { amount: formatWhole(TEST_USDC, locale) }));
      for (const id of ["get-bonds", "buy-bonds"]) await expect(tid(page, id)).toHaveCount(0);
      await looksRight(page);
      await tid(page, "get-usdc").click();
      // The second is buying with it.
      await expect(tid(page, "buy-bonds")).toHaveText(t.bonds.buy);
      await expect(tid(page, "get-usdc")).toHaveCount(0);
      await looksRight(page);

      await tid(page, "buy-bonds").click();
      await expect(page.getByRole("dialog", { name: t.meta.buy })).toBeVisible();
      await expect(page).toHaveURL(/\/bonds$/);
      await expect(tid(page, "buy-continue")).toHaveAttribute("aria-disabled", "true");
      await expect(tid(page, "get-usdc")).toHaveText(fill(t.buy.getUsdc, { amount: formatWhole(TEST_USDC, locale) }));
      await looksRight(page);
      await tid(page, "get-usdc").click();

      await expect(tid(page, "buy-continue")).not.toHaveAttribute("aria-disabled", "true");
      await looksRight(page);
      await tid(page, "buy-amount").fill("9999999");
      await expect(tid(page, "buy-amount-problem")).toBeVisible();
      await expect(tid(page, "buy-continue")).toHaveAttribute("aria-disabled", "true");
      await tid(page, "buy-amount").fill("400");
      // The simulated value an hour after its report is worth more than the first one by less than a cent's part.
      const about = formatCount(bondsFor(400n * SCALE, INITIAL_NAV), locale).slice(0, 3);
      await expect(tid(page, "buy-receive")).toContainText(about);
      const received = (await tid(page, "buy-receive").textContent())!;
      await goOn(page, "buy");
      await expect(tid(page, "sheet-title")).toHaveText(t.steps.confirmTitle);
      await expect(tid(page, "buy-pay")).toHaveText("400 USDC");
      await expect(tid(page, "buy-receive")).toHaveText(received);
      await tid(page, "details-open").click();
      await expect(tid(page, "buy-who-sells")).toHaveText(t.buy.text);
      await looksRight(page);
      await tid(page, "buy-submit").click();

      await expect(tid(page, "receipt")).toHaveAttribute("data-hash", /^sim-buy-/);
      await expect(tid(page, "sheet-title")).toHaveText(fill(t.receipt.boughtTitle, { amount: received }));
      await expect(tid(page, "receipt-paid")).toHaveText("400 USDC");
      // Both operations happened: every bond that was bought is deposited.
      await expect(tid(page, "receipt-deposited")).toHaveText(t.receipt.earning);
      await expect(tid(page, "receipt-kept")).toHaveText(received);
      const after = await bondsOf(page, null);
      expect(after).toMatchObject({ wallet: 0n, owed: 0n });
      expect(formatCount(after.kept, locale)).toBe(received.split(" ")[0]);
      await looksRight(page);
      // The receipt has an address too, which a reload keeps: the account and what it did are still there.
      await page.goto(`/receipt/${await receiptHash(page)}`);
      await page.reload();
      await expect(tid(page, "receipt-paid")).toHaveText("400 USDC");
      await stampIsClear(page);

      await expect(tid(page, "receipt-next")).toHaveCount(0);
      await tid(page, "back-to-account").click();
      await expect(page).toHaveURL(/\/account$/);
      await goPlace(page, "bonds");
      await expect(tid(page, "row-bonds-figure")).toHaveText(received);
      await expect(tid(page, "buy-bonds")).toHaveText(t.bonds.buy);
      await looksRight(page);
      await goPlace(page, "account");
      await expect(tid(page, "operation").first()).toHaveAttribute("data-kind", "deposit");
      await expect(tid(page, "operation").nth(1)).toHaveAttribute("data-kind", "buy");
      await looksRight(page);
      await goPlace(page, "loan");
      // With nothing owed the loan says only how much can be borrowed. That the purchase was deposited is the first operation above.
      await expect(tid(page, "available")).toBeVisible();
      await expect(tid(page, "backing")).toHaveCount(0);
      await looksRight(page);
    });

    test("bonds are bought from Earn and from the first step, and deposited both times", async ({ page }) => {
      const t = COPY[locale];
      await enterEarn(page);
      await tid(page, "get-usdc").click();
      await pressConfirm(page, "buy");
      await expect(tid(page, "receipt-deposited")).toBeVisible();
      await expect(page).toHaveURL(/\/bonds$/);
      await looksRight(page);
      const all = (await tid(page, "row-bonds-figure").textContent())!;
      await expect(tid(page, "receipt-kept")).toHaveText(all);
      await tid(page, "back-to-account").click();
      await expect(tid(page, "go-sell")).toBeVisible();

      // Whoever is on the first of the three steps can buy as well.
      await pressLeave(page);
      await tid(page, "leave-confirm").click();
      await tid(page, "enter-start").click();
      await tid(page, "enter-test").click();
      await expect(page).toHaveURL(/\/account$/);
      await page.goto("/start");
      await expect(tid(page, "buy-bonds")).toHaveText(t.bonds.withUsdc);
      await tid(page, "buy-bonds").click();
      await tid(page, "get-usdc").click();
      await pressConfirm(page, "buy");
      await expect(page).toHaveURL(/\/receipt\//);
      await expect(tid(page, "receipt-deposited")).toBeVisible();
      expect(await bondsOf(page, null)).toMatchObject({ wallet: 0n, owed: 0n });
    });
  });
}

test("the desk has an address of its own, whose way back leads to Home", async ({ page }) => {
  await enterEarn(page);
  await takeBonds(page);
  await expect(tid(page, "go-sell")).toBeVisible();
  await page.goto("/buy");
  await expect(tid(page, "buy-continue")).toBeVisible();
  await tid(page, "back").click();
  await expect(page).toHaveURL(/\/account$/);
});
