/**
 * The first experience, screen by screen, as somebody with a phone meets it:
 * enter, look, get dollars, give them back and try to cheat. In both languages
 * and in both modes. On testnet every operation is a real transaction.
 */
import { Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { expect, test, type Page } from "@playwright/test";
import { SCALE, TEST_WALLET_BONDS, formatMoney, formatShare, maxDebt, type Locale } from "../../lib/potosi";
import { COPY } from "../../lib/i18n/load";
import { fill } from "../../lib/i18n";
import { LIVE, bondsOf, chainPosition, chainPtsi, chainTerms, sourceOf, succeededOnTestnet } from "./mode";
import { fits, tid } from "./nav";

const BROWSER: Record<Locale, string> = { es: "es-AR", en: "en-US" };

/** Reads the page's money back, in either language. */
const dollars = (text: string | null) => BigInt((text ?? "").replace(/\D/g, "")) * (SCALE / 100n);

/** On every screen: its address, one solid button at most, no sideways scroll, and the bottom of it in sight. */
async function expectScreen(page: Page, path: RegExp | string, button: string) {
  await expect(page).toHaveURL(path);
  await expect(tid(page, button)).toBeVisible();
  expect(await fits(page)).toBe(true);
  const solid = page.locator("main .bg-ink.min-h-14").filter({ visible: true });
  expect(await solid.count()).toBeLessThanOrEqual(1);
}

/** A reload keeps the visitor where they were. */
async function reload(page: Page, button: string) {
  const address = page.url();
  await page.reload();
  await expect(tid(page, button)).toBeVisible();
  expect(page.url()).toBe(address);
}

for (const locale of ["es", "en"] as const) {
  test.describe(locale, () => {
    test.use({ locale: BROWSER[locale] });

    test(`the whole path in ${locale}`, async ({ page, isMobile }) => {
      if (isMobile) await page.setViewportSize({ width: 380, height: 844 });
      const copy = COPY[locale];
      const money = (value: bigint) => formatMoney(value, locale);
      const errors: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
      page.on("pageerror", (error) => errors.push(error.message));
      const started = Date.now();

      // 0. Enter.
      await page.goto("/");
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(copy.enter.title);
      await expect(tid(page, "enter-rate")).toHaveText(locale === "es" ? /^\d+,\d%$/ : /^\d+\.\d%$/);
      if (LIVE) await expect(tid(page, "enter-share")).toHaveText(formatShare((await chainTerms()).maxLtvBps, locale));
      else await expect(tid(page, "enter-share")).toHaveText("90%");
      await expectScreen(page, /\/$/, "enter-test");
      await tid(page, "enter-test").click();

      // 1. The account: nothing taken yet, and the limit is the contracts' own.
      await expectScreen(page, /\/account$/, "go-get");
      await expect(tid(page, "owed")).toHaveText(money(0n));
      await expect(tid(page, "operations")).toContainText(copy.account.none);
      await expect(tid(page, "chart-caption")).toBeVisible();
      if (LIVE) {
        await expect(async () => {
          const { mintPrice, maxLtvBps } = await chainTerms();
          await expect(tid(page, "available")).toHaveText(money(maxDebt(1_000n * SCALE, mintPrice, maxLtvBps)), { timeout: 1_000 });
        }).toPass({ timeout: 60_000 });
      } else {
        await expect(tid(page, "value")).toHaveText(money(1_085n * SCALE));
        await expect(tid(page, "available")).toHaveText(money(9_765_000_000n));
      }
      await reload(page, "go-get");
      await tid(page, "go-get").click();

      // 2. How much.
      await expectScreen(page, /\/get$/, "get-submit");
      await expect(tid(page, "get-receive")).toHaveText(money(300n * SCALE));
      await reload(page, "get-submit");
      await tid(page, "get-submit").click();

      // 3. The receipt.
      await expectScreen(page, /\/receipt\/[\w-]+$/, "back-to-account");
      await expect(tid(page, "receipt-amount")).toHaveText(money(300n * SCALE));
      await expect(tid(page, "receipt-owed")).toHaveText(money(300n * SCALE));
      const hash = page.url().split("/").pop()!;
      const account = LIVE ? await sourceOf(hash) : null;
      expect(await bondsOf(page, account)).toEqual({ wallet: 0n, kept: TEST_WALLET_BONDS, owed: 300n * SCALE });
      if (LIVE) {
        await expect(tid(page, "receipt-link")).toHaveAttribute("href", `https://stellar.expert/explorer/testnet/tx/${hash}`);
        expect(await succeededOnTestnet(hash)).toBe(true);
        expect(await chainPosition(account!)).toMatchObject({ collateral: 1_000n * SCALE, debt: 300n * SCALE });
        expect(await chainPtsi(account!)).toBe(300n * SCALE);
      }
      await reload(page, "back-to-account");
      await tid(page, "back-to-account").click();
      await expect(tid(page, "owed")).toHaveText(money(300n * SCALE));
      await expect(tid(page, "operation")).toHaveCount(2);
      await tid(page, "go-give-back").click();

      // 4. Give back.
      await expectScreen(page, /\/give-back$/, "give-back-submit");
      await expect(tid(page, "give-back-owed")).toHaveText(money(300n * SCALE));
      await reload(page, "give-back-submit");
      await tid(page, "give-back-submit").click();

      // 5. Free.
      await expectScreen(page, /\/free$/, "ask-too-much");
      await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText(copy.free.title);
      await expect(tid(page, "free-owed")).toHaveText(money(0n));
      // The headline is true: every bond is in the wallet again.
      expect(await bondsOf(page, account)).toEqual({ wallet: TEST_WALLET_BONDS, kept: 0n, owed: 0n });
      await reload(page, "ask-too-much");
      await tid(page, "ask-too-much").click();

      // 6. Refused: more than the limit was asked for, and nothing came.
      await expectScreen(page, /\/refused$/, "more-attacks");
      await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText(copy.refused.title);
      await expect(tid(page, "refused-received")).toHaveText(money(0n));
      const asked = dollars(await tid(page, "refused-asked").textContent());
      const limit = dollars(await tid(page, "refused-limit").textContent());
      expect(asked).toBeGreaterThan(limit);
      await expect(tid(page, "more-attacks")).toHaveText(fill(copy.refused.more, { count: 4 }));
      await reload(page, "more-attacks");
      await expect(tid(page, "refused-received")).toHaveText(money(0n));
      // Bonds in, dollars out, dollars back, bonds out; and the bonds in and out once more for the attempt.
      const kinds = ["deposit", "mint", "repay", "withdraw", "deposit", "withdraw"];
      const link = tid(page, "path-operations").locator("summary");
      await expect(link).toHaveText(fill(LIVE ? copy.refused.see : copy.refused.seeSimulated, { count: kinds.length }));
      await link.click();
      const operations = tid(page, "operation");
      await expect(operations).toHaveCount(kinds.length);
      expect(await operations.evaluateAll((rows) => rows.map((row) => (row as HTMLElement).dataset.kind))).toEqual(kinds);
      expect(await bondsOf(page, account)).toEqual({ wallet: TEST_WALLET_BONDS, kept: 0n, owed: 0n });
      if (LIVE) {
        expect(await chainPosition(account!)).toMatchObject({ collateral: 0n, debt: 0n });
        expect(await chainPtsi(account!)).toBe(0n);
        for (const row of await operations.all()) expect(await succeededOnTestnet((await row.getAttribute("data-hash"))!)).toBe(true);
      }

      console.log(`${locale}: ${Math.round((Date.now() - started) / 1000)} s from the first page to the last, with six reloads`);
      expect(errors).toEqual([]);
    });
  });
}

/** Where the headline, the documents and the main button of a screen are. */
async function placed(page: Page, button: string) {
  await expect(tid(page, button)).toBeVisible();
  const heading = page.getByRole("heading", { level: 1 }).filter({ visible: true });
  // The wrapper has no box of its own on a phone, so the first document in it is measured.
  const document = page.getByTestId("documents").locator("> *").filter({ visible: true }).first();
  const [title, sheet, action] = await Promise.all([heading, document, tid(page, button)].map(async (part) => (await part.boundingBox())!));
  return { title, sheet, action };
}

test("a wide window has the words at the left and the documents at the right, a phone one column", async ({ page, isMobile }) => {
  test.skip(LIVE, "says nothing about the network");
  if (isMobile) await page.setViewportSize({ width: 380, height: 844 });
  await page.goto("/");

  const lefts = new Set<number>();
  const check = async (button: string) => {
    const { title, sheet, action } = await placed(page, button);
    if (isMobile) {
      expect(sheet.y).toBeGreaterThanOrEqual(title.y + title.height);
      expect(action.y).toBeGreaterThanOrEqual(sheet.y + sheet.height);
      expect(Math.abs(action.x - sheet.x)).toBeLessThan(1);
    } else {
      expect(sheet.x).toBeGreaterThan(title.x + title.width);
      expect(sheet.x).toBeGreaterThan(action.x + action.width);
      expect(sheet.y).toBeLessThan(action.y);
      expect(action.y).toBeGreaterThanOrEqual(title.y + title.height);
      // The same grid on every screen: nothing jumps on the way.
      lefts.add(Math.round(sheet.x));
      expect(lefts.size).toBe(1);
    }
  };

  for (const button of ["enter-test", "go-get", "get-submit", "back-to-account"]) {
    await check(button);
    await tid(page, button).click();
  }
  await tid(page, "go-give-back").click();
  for (const button of ["give-back-submit", "ask-too-much"]) {
    await check(button);
    await tid(page, button).click();
  }
  await check("more-attacks");
  if (isMobile) return;

  // With documents longer than the window, the headline and the button stay in view together.
  await page.setViewportSize({ width: 1280, height: 660 });
  await tid(page, "path-operations").locator("summary").click();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toBeInViewport({ ratio: 1 });
  await expect(tid(page, "more-attacks")).toBeInViewport({ ratio: 1 });
  const { title, action } = await placed(page, "more-attacks");
  expect(action.y).toBeGreaterThanOrEqual(title.y + title.height);
});

test("the language switch is remembered, and a link can name the language", async ({ page }) => {
  test.skip(LIVE, "says nothing about the network");
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await tid(page, "language").click();
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(COPY.es.enter.title);
  await tid(page, "footer-advanced").click();
  await expect(tid(page, "advanced-language")).toHaveText(COPY.es.advanced.language);
  await page.goto("/en/about");
  await expect(page).toHaveURL(/[^n]\/about$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(COPY.en.about.title);
  await page.goto("/nothing-here");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(COPY.en.common.notFound);
});

test("the path works with the keyboard alone, and leaving ends the visit", async ({ page }) => {
  test.skip(LIVE, "says nothing about the network");
  await page.goto("/");
  await expect(tid(page, "enter-rate")).not.toBeEmpty();
  await tid(page, "enter-test").focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/account$/);
  await tid(page, "go-get").focus();
  await page.keyboard.press("Enter");
  await tid(page, "get-amount").focus();
  await page.keyboard.type("250");
  await expect(tid(page, "get-receive")).toHaveText("$250.00");
  await tid(page, "get-submit").focus();
  const outline = await tid(page, "get-submit").evaluate((element) => getComputedStyle(element).outlineStyle);
  expect(outline).toBe("solid");
  await page.keyboard.press("Enter");
  await expect(tid(page, "receipt-amount")).toHaveText("$250.00");
  await tid(page, "leave").click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/account");
  await expect(page).toHaveURL(/\/$/);
});

test("a visitor with no wallet extension is told so", async ({ page }) => {
  test.skip(!LIVE, "the simulation has nothing for a wallet to sign");
  await page.goto("/");
  await tid(page, "enter-wallet").click();
  await expect(tid(page, "enter-wallet-problem")).toHaveText(COPY.en.errors.WalletMissing);
});

/**
 * The extension cannot be installed here, so this test answers in its place,
 * with the same messages the wallet's SDK sends and expects. The account, its
 * signatures and the transactions are real.
 */
test("a connected wallet signs every operation itself", async ({ page }) => {
  test.skip(!LIVE, "the simulation has nothing for a wallet to sign");
  const key = Keypair.random();
  let signed = 0;
  await page.exposeFunction("signForTest", (text: string) => {
    const transaction = TransactionBuilder.fromXdr(text, Networks.TESTNET);
    transaction.sign(key);
    signed += 1;
    return transaction.toXdr();
  });
  await page.addInitScript(
    ({ publicKey, networkPassphrase }) => {
      window.addEventListener("message", async (event) => {
        const { source, messageId, type, transactionXdr } = event.data ?? {};
        if (source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
        const sign = (window as unknown as { signForTest: (text: string) => Promise<string> }).signForTest;
        const answers: Record<string, () => Promise<object> | object> = {
          REQUEST_CONNECTION_STATUS: () => ({ isConnected: true }),
          REQUEST_ACCESS: () => ({ publicKey }),
          REQUEST_NETWORK_DETAILS: () => ({ networkDetails: { network: "TESTNET", networkPassphrase } }),
          SUBMIT_TRANSACTION: async () => ({ signedTransaction: await sign(transactionXdr), signerAddress: publicKey }),
        };
        const answer = await answers[type]?.();
        // The SDK spells this field like this.
        if (answer) window.postMessage({ source: "FREIGHTER_EXTERNAL_MSG_RESPONSE", messagedId: messageId, ...answer }, window.location.origin);
      });
    },
    { publicKey: key.publicKey(), networkPassphrase: Networks.TESTNET },
  );

  await page.goto("/");
  await tid(page, "enter-wallet").click();
  await expect(tid(page, "go-get")).toBeVisible({ timeout: 120_000 });
  await reload(page, "go-get");
  await tid(page, "go-get").click();
  await tid(page, "get-submit").click();
  await expect(tid(page, "receipt-amount")).toHaveText("$300.00", { timeout: 120_000 });
  const hash = page.url().split("/").pop()!;
  expect(await succeededOnTestnet(hash)).toBe(true);
  expect(await sourceOf(hash)).toBe(key.publicKey());
  expect(await chainPtsi(key.publicKey())).toBe(300n * SCALE);
  // Test bonds, bonds set aside, dollars taken: three requests the wallet signed.
  expect(signed).toBe(3);
});
