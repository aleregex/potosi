/**
 * What went wrong with real amounts before, and must not again: a form that
 * remembers another operation, the way back from a receipt, a reload while
 * the network answers, bonds a debt does not need, and amounts read as others.
 */
import { expect, test, type Page } from "@playwright/test";
import { SCALE, type Locale } from "../../lib/potosi";
import { fill } from "../../lib/i18n";
import { COPY } from "../../lib/i18n/load";
import { LIVE, bondsOf } from "./mode";
import { enterEarn, fits, goPlace, pressAdjust, pressConfirm, receiptHash, solidOnes, tid } from "./nav";

test.skip(LIVE, "the same rules on testnet are in first-path.spec.ts");

const headline = (page: Page) => page.getByRole("heading", { level: 1 }).filter({ visible: true });
const units = (whole: number) => BigInt(whole) * SCALE;

/** An account with 1,000 free bonds, at Earn. */
async function withBonds(page: Page) {
  await enterEarn(page);
  await tid(page, "get-bonds").click();
  await expect(tid(page, "go-sell")).toBeVisible();
}

/** Types an amount on an action's own address and sends it. */
async function send(page: Page, path: string, id: string, typed: string) {
  await page.goto(path);
  await tid(page, `${id}-amount`).fill(typed);
  await pressConfirm(page, id);
  await expect(tid(page, "receipt-amount")).toBeVisible();
}

for (const locale of ["es", "en"] as const satisfies readonly Locale[]) {
  test.describe(locale, () => {
    test.use({ locale: locale === "es" ? "es-AR" : "en-US" });
    const copy = COPY[locale];
    const count = (typed: string) => fill(copy.operations.bonds, { count: typed });

    test.beforeEach(async ({ page, isMobile }) => {
      if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
    });

    test(`the three steps lead, with one button each, to the receipt and the bonds in ${locale}`, async ({ page }) => {
      await page.goto("/");
      // The one action of the page, at its top and at its end.
      await expect(await solidOnes(page)).toHaveText([copy.enter.begin, copy.enter.begin]);
      for (const one of await (await solidOnes(page)).all()) await expect(one).toHaveAttribute("href", /\/login$/);
      await expect(tid(page, "enter-start")).toBeInViewport({ ratio: 1 });
      await expect(tid(page, "questions").getByRole("heading")).toContainText([copy.enter.questions.yield.title, copy.enter.questions.cost.title, copy.enter.questions.risk.title]);
      await tid(page, "enter-start").click();
      await expect(await solidOnes(page)).toHaveCount(1);
      await expect(tid(page, "enter-test")).toBeInViewport({ ratio: 1 });
      await tid(page, "enter-test").click();
      await expect(page).toHaveURL(/\/account$/);
      await page.goto("/start");
      for (const [step, button] of [[1, "get-bonds"], [2, "deposit-submit"], [3, "get-continue"], [3, "get-submit"]] as const) {
        await expect(tid(page, "start-step")).toHaveText(fill(copy.start.step, { step, total: 3 }));
        await expect(tid(page, button)).toBeInViewport({ ratio: 1 });
        await expect(await solidOnes(page)).toHaveCount(1);
        await expect(tid(page, "start-skip")).toBeVisible();
        expect(await fits(page)).toBe(true);
        await tid(page, button).click();
      }
      await expect(tid(page, "receipt-amount")).toHaveText("$300");
      await tid(page, "back-to-account").click();
      await goPlace(page, "bonds");
      for (const id of ["value", "yearly-rate", "growth-empty", "owed"]) await expect(tid(page, id)).toBeInViewport({ ratio: 1 });
      await expect(await solidOnes(page)).toHaveCount(1);
      await goPlace(page, "loan");
      await expect(tid(page, "go-give-back")).toBeVisible();
      await expect(await solidOnes(page)).toHaveCount(1);
      expect(await bondsOf(page, null)).toEqual({ wallet: 0n, kept: units(1_000), owed: units(300) });
      // Whoever comes back to the steps is past them.
      await page.goto("/start");
      await expect(page).toHaveURL(/\/loan$/);
    });

    test(`a form never starts with the amount of another operation in ${locale}`, async ({ page }) => {
      await withBonds(page);
      const all = locale === "es" ? "1.000" : "1,000";
      await pressAdjust(page, "go-deposit");
      await tid(page, "deposit-amount").fill("400");
      await pressConfirm(page, "deposit");
      await tid(page, "back-to-account").click();
      // The bonds that are locked are enough for this, so the others stay where they are.
      await send(page, "/get", "get", "50");
      await tid(page, "back-to-account").click();
      await goPlace(page, "loan");
      await expect(tid(page, "aside")).toHaveText(fill(copy.loan.locked, { bonds: "400" }));
      await pressAdjust(page, "go-deposit");
      await expect(tid(page, "deposit-amount")).toHaveValue("600");
      // Neither does what was typed and not sent stay for the next visit.
      await tid(page, "deposit-amount").fill("7");
      await tid(page, "sheet-close").click();
      await pressAdjust(page, "go-deposit");
      await expect(tid(page, "deposit-amount")).toHaveValue("600");
      // Nor on the address of the form.
      await page.goto("/deposit");
      await tid(page, "deposit-amount").fill("7");
      await tid(page, "back").click();
      await expect(page).toHaveURL(/\/account$/);
      await page.goBack();
      await expect(page).toHaveURL(/\/deposit$/);
      await expect(tid(page, "deposit-amount")).toHaveValue("600");
      await pressConfirm(page, "deposit");
      await tid(page, "back-to-account").click();
      await send(page, "/give-back", "give-back", "50");
      await tid(page, "back-to-account").click();
      await pressAdjust(page, "go-withdraw");
      await expect(tid(page, "withdraw-amount")).toHaveValue(all);

      await send(page, "/get", "get", "150");
      await tid(page, "back-to-account").click();
      await goPlace(page, "loan");
      await tid(page, "go-give-back").click();
      await tid(page, "give-back-amount").fill("100");
      await pressConfirm(page, "give-back");
      await tid(page, "back-to-account").click();
      await tid(page, "go-give-back").click();
      await expect(tid(page, "give-back-amount")).toHaveValue("50");
    });

    test(`the way back from a receipt is not the form that was sent in ${locale}`, async ({ page }) => {
      await withBonds(page);
      await page.goto("/deposit");
      await tid(page, "deposit-amount").fill("400");
      await pressConfirm(page, "deposit");
      await expect(tid(page, "receipt-amount")).toHaveText(count("400"));
      await page.goBack();
      await expect(page).toHaveURL(/\/bonds$/);
      await expect(tid(page, "deposit-continue")).toHaveCount(0);
      await page.goto("/loan");
      await expect(tid(page, "available")).toBeVisible();
      expect(await bondsOf(page, null)).toEqual({ wallet: units(600), kept: units(400), owed: 0n });
    });

    test(`a reload in the middle of an operation says so, and then opens its receipt in ${locale}`, async ({ page }) => {
      await withBonds(page);
      // What a page that was loaded again finds: the operation was sent, and nobody heard the answer.
      const left = (amount: string, before: string) =>
        page.evaluate(
          ([amount, before]) => {
            const account = JSON.parse(sessionStorage.getItem("e2e.account")!) as string;
            sessionStorage.setItem("potosi.pending", JSON.stringify({ account, kind: "deposit", amount: { $: "big", v: amount }, before: { $: "big", v: before }, sentAt: Date.now() }));
          },
          [amount, before],
        );
      await pressAdjust(page, "go-deposit");
      await page.evaluate(() => {
        // The first screen's own record of the last pending operation names the account: take it as it is written.
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key: string, value: string) {
          if (key === "potosi.pending") write.call(this, "e2e.account", JSON.stringify((JSON.parse(value) as { account: string }).account));
          write.call(this, key, value);
        };
      });
      await tid(page, "deposit-amount").fill("400");
      await pressConfirm(page, "deposit");
      await expect(tid(page, "receipt-amount")).toHaveText(count("400"));
      const receipt = `/receipt/${await receiptHash(page)}`;
      await left("4000000000", "0");
      // The loan finds it by itself, and says nothing once it knows.
      await page.goto("/loan");
      await expect(tid(page, "available")).toBeVisible();
      await expect(tid(page, "pending-line")).toHaveCount(0);
      await left("4000000000", "0");
      await page.goto("/deposit");
      await expect(page).toHaveURL(receipt);

      // One that never arrived says so instead, and gives the form back.
      await left("500000000", "4000000000");
      await page.goto("/deposit");
      await expect(headline(page)).toHaveText(copy.pending.title);
      await expect(tid(page, "deposit-continue")).toHaveCount(0);
      await page.evaluate(() => {
        const pending = JSON.parse(sessionStorage.getItem("potosi.pending")!) as { sentAt: number };
        sessionStorage.setItem("potosi.pending", JSON.stringify({ ...pending, sentAt: 1 }));
      });
      await page.reload();
      await expect(headline(page)).toHaveText(copy.pending.goneTitle);
      await tid(page, "pending-again").click();
      await expect(tid(page, "deposit-continue")).toBeVisible();
    });

    test(`the bonds that a debt does not need can go, and not one more, in ${locale}`, async ({ page }) => {
      await withBonds(page);
      await send(page, "/get", "get", "500");
      await tid(page, "back-to-account").click();
      await pressAdjust(page, "go-withdraw");
      const over = locale === "es" ? "487,97" : "487.97";
      const most = locale === "es" ? "487,96" : "487.96";
      await expect(tid(page, "withdraw-amount-hint")).toHaveText(fill(copy.move.withdraw.upToOwing, { bonds: count(most), owed: locale === "es" ? "$500,00" : "$500.00" }));
      await tid(page, "withdraw-amount").fill(over);
      await expect(tid(page, "withdraw-amount-problem")).toBeVisible();
      await expect(tid(page, "withdraw-continue")).toHaveAttribute("aria-disabled", "true");
      await tid(page, "withdraw-amount-max").click();
      await expect(tid(page, "withdraw-amount")).toHaveValue(most);
      await pressConfirm(page, "withdraw");
      await expect(tid(page, "receipt-amount")).toHaveText(count(most));
      expect(await bondsOf(page, null)).toEqual({ wallet: 4_879_600_000n, kept: 5_120_400_000n, owed: units(500) });
    });

    test(`an amount is what was typed or it is refused in ${locale}`, async ({ page }) => {
      await withBonds(page);
      await page.goto("/deposit");
      const field = tid(page, "deposit-amount");
      const submit = tid(page, "deposit-continue");
      // These deposited 1 bond, the whole balance and the whole balance.
      const refused = ["0.00000001", "1.23456789", "1,23456789", "1001"];
      for (const typed of refused) {
        await field.fill(typed);
        await expect(tid(page, "deposit-amount-problem")).toBeVisible();
        await expect(field).toHaveValue(typed);
        await expect(submit).toHaveAttribute("aria-disabled", "true");
        await submit.click({ force: true });
        await expect(tid(page, "deposit-submit")).toHaveCount(0);
      }
      expect(await bondsOf(page, null)).toEqual({ wallet: units(1_000), kept: 0n, owed: 0n });
      await field.fill("1,234");
      if (locale === "es") {
        // A decimal comma: one bond and a bit.
        await submit.click();
        await expect(tid(page, "deposit-bonds")).toHaveText(count("1,234"));
        await tid(page, "deposit-submit").click();
        await expect(tid(page, "receipt-amount")).toHaveText(count("1,23"));
        await expect(tid(page, "receipt-amount")).toHaveAttribute("title", count("1,234"));
        expect((await bondsOf(page, null)).kept).toBe(12_340_000n);
      } else {
        // One thousand and more, which is not there.
        await expect(tid(page, "deposit-amount-problem")).toBeVisible();
        await expect(submit).toHaveAttribute("aria-disabled", "true");
      }
    });
  });
}
