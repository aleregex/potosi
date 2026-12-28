/**
 * Buying test bonds with test USDC, from the quiet link of the first step to
 * the receipt and the deposit after it, in both languages. Simulated only: the
 * desk of testnet has a rehearsal of its own (scripts/deploy-desk.ts).
 */
import { expect, test, type Page } from "@playwright/test";
import { COPY } from "../../lib/i18n/load";
import { fill, type Locale } from "../../lib/i18n";
import { SCALE, TEST_USDC, bondsFor, formatCount, formatWhole } from "../../lib/potosi";
import { INITIAL_NAV } from "../../lib/potosi/mock/world";
import { LIVE } from "./mode";
import { fits, tid } from "./nav";

test.skip(LIVE, "The desk is not part of the testnet suite.");

const BROWSER: Record<Locale, string> = { es: "es-AR", en: "en-US" };

async function looksRight(page: Page) {
  expect(await fits(page)).toBe(true);
  const solid = page.locator("main :is(a, button).bg-ink").filter({ visible: true });
  expect(await solid.count()).toBeLessThanOrEqual(1);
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

    test("somebody with no bonds buys some with test USDC and deposits them", async ({ page }) => {
      const t = COPY[locale];
      await page.goto("/");
      await tid(page, "enter-test").click();
      await expect(tid(page, "get-bonds")).toBeVisible();
      await expect(tid(page, "buy-bonds")).toHaveText(t.start.receive.buy);
      await looksRight(page);

      await tid(page, "buy-bonds").click();
      await expect(page).toHaveURL(/\/buy$/);
      await expect(page).toHaveTitle(new RegExp(t.meta.buy));
      await expect(tid(page, "buy-who-sells")).toHaveText(t.buy.text);
      await expect(tid(page, "get-usdc")).toHaveText(fill(t.buy.getUsdc, { amount: formatWhole(TEST_USDC, locale) }));
      await looksRight(page);
      await tid(page, "get-usdc").click();

      await expect(tid(page, "buy-submit")).toBeVisible();
      await looksRight(page);
      await tid(page, "buy-amount").fill("9999999");
      await expect(tid(page, "buy-amount-problem")).toBeVisible();
      await expect(tid(page, "buy-submit")).toHaveAttribute("aria-disabled", "true");
      await tid(page, "buy-amount").fill("400");
      // The simulated value an hour after its report is worth more than the first one by less than a cent's part.
      const about = formatCount(bondsFor(400n * SCALE, INITIAL_NAV), locale).slice(0, 3);
      await expect(tid(page, "buy-receive")).toContainText(about);
      const received = (await tid(page, "buy-receive").textContent())!;
      await tid(page, "buy-submit").click();

      await expect(page).toHaveURL(/\/receipt\/sim-buy-/);
      await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText(fill(t.receipt.boughtTitle, { amount: received }));
      await expect(tid(page, "receipt-paid")).toHaveText("400 USDC");
      await stampIsClear(page);
      await looksRight(page);
      // A reload keeps the receipt: the account and what it did are still there.
      await page.reload();
      await expect(tid(page, "receipt-paid")).toHaveText("400 USDC");

      await expect(tid(page, "receipt-next")).toHaveText(t.receipt.next);
      await tid(page, "back-to-account").click();
      await expect(tid(page, "operation").first()).toHaveAttribute("data-kind", "buy");
      await tid(page, "row-bonds").click();
      await expect(tid(page, "wallet-bonds")).toHaveText(received);
      await expect(tid(page, "buy-bonds")).toHaveText(t.bonds.buy);
      await looksRight(page);

      // They are bonds like any other: Potosí takes them.
      await tid(page, "go-deposit").click();
      await tid(page, "deposit-submit").click();
      await expect(page).toHaveURL(/\/receipt\//);
      await expect(tid(page, "receipt-kept")).toHaveText(received);
      await stampIsClear(page);
    });

    test("bonds bought on the first step lead to the second one, and on to the dollars", async ({ page }) => {
      const t = COPY[locale];
      const step = (number: number) => fill(t.start.step, { step: number, total: t.start.steps.length });
      await page.goto("/");
      await tid(page, "enter-test").click();
      await expect(tid(page, "start-step")).toHaveText(step(1));
      await tid(page, "buy-bonds").click();
      await tid(page, "get-usdc").click();
      await tid(page, "buy-submit").click();
      await tid(page, "receipt-next").click();
      await expect(page).toHaveURL(/\/start$/);
      await expect(tid(page, "start-step")).toHaveText(step(2));
      await looksRight(page);
      await tid(page, "deposit-submit").click();
      await expect(tid(page, "start-step")).toHaveText(step(3));
    });
  });
}

test("the back link of the desk leads to the bonds it was opened from", async ({ page }) => {
  await page.goto("/");
  await tid(page, "enter-test").click();
  await tid(page, "get-bonds").click();
  await tid(page, "start-skip").click();
  await tid(page, "row-bonds").click();
  await tid(page, "buy-bonds").click();
  await expect(page).toHaveURL(/\/buy$/);
  await tid(page, "back").click();
  await expect(page).toHaveURL(/\/bonds$/);
});
