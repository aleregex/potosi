/**
 * The way in for whoever has nothing: no wallet, no fingerprint reader, no
 * dialog. From the landing's one button, and one press where one enters, to the
 * refused attempt, against the clock, and
 * what the visitor sees when the service that creates accounts does not answer.
 */
import { expect, test, type Page } from "@playwright/test";
import { TEST_WALLET_BONDS, formatWhole, type Locale } from "../../lib/potosi";
import { fill } from "../../lib/i18n";
import { COPY } from "../../lib/i18n/load";
import { LIVE, bondsOf, chainPosition, chainPtsi, sourceOf, succeededOnTestnet } from "./mode";
import { enterTest, fits, goPlace, pressAdjust, pressLeave, receiptHash, tid } from "./nav";

/** The longest the whole path may take on testnet. */
const PATH_LIMIT_MS = 90_000;
/** The first sign that the press was heard. */
const ANSWER_LIMIT_MS = 300;
const FRIENDBOT = "https://friendbot.stellar.org/**";

/** Notes in the page how long after a press the button says that it is working. */
async function watchAnswer(page: Page): Promise<() => Promise<number>> {
  await tid(page, "enter-test").evaluate((button) => {
    let pressed = 0;
    button.addEventListener("click", () => (pressed = performance.now()), { capture: true, once: true });
    new MutationObserver((_, observer) => {
      if (button.getAttribute("aria-busy") !== "true") return;
      document.documentElement.dataset.answeredMs = String(performance.now() - pressed);
      observer.disconnect();
    }).observe(button, { attributes: true });
  });
  return async () => Number(await page.evaluate(() => document.documentElement.dataset.answeredMs));
}

for (const locale of ["es", "en"] as const satisfies readonly Locale[]) {
  test.describe(locale, () => {
    test.use({ locale: locale === "es" ? "es-AR" : "en-US" });
    const copy = COPY[locale];

    test(`one tap to the refused attempt in ${locale}`, async ({ page, isMobile }) => {
      if (isMobile) await page.setViewportSize({ width: 380, height: 800 });
      const errors: string[] = [];
      page.on("console", (message) => void (message.type() === "error" && errors.push(message.text())));
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("dialog", (dialog) => errors.push(`dialog: ${dialog.message()}`));

      await page.goto("/");
      await expect(tid(page, "enter-start")).toBeInViewport({ ratio: 1 });
      expect(await fits(page)).toBe(true);

      const started = Date.now();
      await tid(page, "enter-start").click();
      await expect(tid(page, "enter-test")).toBeInViewport({ ratio: 1 });
      // Beside it are the app's other ways in, or Pollar's on a site that has its key.
      await expect(tid(page, "enter-own").or(tid(page, "enter-google"))).toBeInViewport({ ratio: 1 });
      expect(await fits(page)).toBe(true);
      const answeredIn = await watchAnswer(page);
      const marks: string[] = [];
      const mark = (name: string) => marks.push(`${name} ${((Date.now() - started) / 1000).toFixed(1)}`);

      await tid(page, "enter-test").click();
      await expect(tid(page, "get-bonds")).toBeVisible();
      mark("account");
      // Read here: a later page is loaded anew, and the note is in this one.
      const answered = await answeredIn();
      await tid(page, "get-bonds").click();
      await goPlace(page, "bonds");
      await expect(tid(page, "row-bonds-figure")).toContainText(formatWhole(TEST_WALLET_BONDS, locale));
      mark("bonds");
      await pressAdjust(page, "go-deposit");
      await tid(page, "deposit-submit").click();
      await expect(tid(page, "receipt-kept")).toContainText(formatWhole(TEST_WALLET_BONDS, locale));
      mark("deposited");
      await tid(page, "back-to-account").click();
      await goPlace(page, "loan");
      await tid(page, "go-get").click();
      await tid(page, "get-submit").click();
      await expect(tid(page, "receipt-amount")).toBeVisible();
      mark("dollars");
      const receipt = await receiptHash(page);
      await tid(page, "back-to-account").click();
      await tid(page, "go-give-back").click();
      await tid(page, "give-back-submit").click();
      await expect(tid(page, "receipt-withdraw")).toBeVisible();
      mark("given back");
      await tid(page, "receipt-withdraw").click();
      await tid(page, "withdraw-submit").click();
      await tid(page, "go-free").click();
      await expect(tid(page, "ask-too-much")).toBeVisible();
      mark("free");
      await tid(page, "ask-too-much").click();
      await expect(tid(page, "refused-received")).toBeVisible();
      mark("refused");
      const took = Date.now() - started;
      console.log(`one tap ${locale} ${isMobile ? "phone" : "desktop"}: ${(took / 1000).toFixed(1)} s (${marks.join(", ")}); first answer in ${Math.round(answered)} ms`);

      await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText(copy.refused.title);
      expect(answered).toBeLessThan(ANSWER_LIMIT_MS);
      expect(took).toBeLessThan(PATH_LIMIT_MS);
      expect(errors).toEqual([]);

      if (!LIVE) return;
      // The visitor's own account sent every one of them, and has its bonds again.
      const account = (await sourceOf(receipt))!;
      expect(await chainPosition(account)).toMatchObject({ collateral: 0n, debt: 0n });
      expect(await chainPtsi(account)).toBe(0n);
      expect(await bondsOf(page, account)).toEqual({ wallet: TEST_WALLET_BONDS, kept: 0n, owed: 0n });
      await tid(page, "path-operations").locator("summary").click();
      const operations = tid(page, "operation");
      expect(await operations.evaluateAll((rows) => rows.map((row) => (row as HTMLElement).dataset.kind))).toEqual(["deposit", "mint", "repay", "withdraw", "deposit", "withdraw"]);
      for (const row of await operations.all()) expect(await succeededOnTestnet((await row.getAttribute("data-hash"))!)).toBe(true);

      // Leaving says that this browser is the only one that opens the account, and that closing the page does not lose it: another tab has it.
      await pressLeave(page);
      await expect(tid(page, "leaving")).toContainText(copy.footer.leaving.text);
      const context = page.context();
      await page.close();
      const again = await context.newPage();
      await again.goto("/bonds");
      await expect(tid(again, "row-bonds-figure")).toContainText(formatWhole(TEST_WALLET_BONDS, locale));
      // Once left, it is gone from the browser.
      await pressLeave(again);
      await tid(again, "leave-confirm").click();
      await expect(again).toHaveURL(/\/$/);
      await again.goto("/account");
      await expect(again).toHaveURL(/\/$/);
    });

    test(`the account service fails in ${locale}`, async ({ page }) => {
      test.skip(!LIVE, "the simulation creates accounts by itself");
      let asked = 0;
      let down = true;
      await page.route(FRIENDBOT, (route) => {
        asked += 1;
        return down ? route.fulfill({ status: 503, body: "" }) : route.continue();
      });
      await enterTest(page);
      await expect(tid(page, "enter-progress")).toHaveText(fill(copy.enter.progress.creating, { step: 1, total: 2 }));
      await expect(tid(page, "enter-progress")).toHaveText(copy.enter.progress.retrying);
      await expect(tid(page, "enter-test-problem")).toHaveText(copy.enter.testFailed);
      expect(asked).toBe(2);
      await expect(tid(page, "enter-test")).toHaveText(copy.common.retry);
      await expect(page).toHaveURL(/\/login$/);
      down = false;
      await tid(page, "enter-test").click();
      await expect(tid(page, "get-bonds")).toBeVisible();
    });
  });
}

test("one failure of the account service is not the visitor's business", async ({ page }) => {
  test.skip(!LIVE, "the simulation creates accounts by itself");
  let asked = 0;
  await page.route(FRIENDBOT, (route) => {
    asked += 1;
    return asked === 1 ? route.fulfill({ status: 503, body: "" }) : route.continue();
  });
  await enterTest(page);
  await expect(tid(page, "get-bonds")).toBeVisible();
  expect(asked).toBe(2);
});
