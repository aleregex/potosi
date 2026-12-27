/**
 * The first experience, screen by screen, as somebody with a phone meets it:
 * enter with nothing, get test bonds, look, get dollars, give them back and try to cheat. In both languages
 * and in both modes. On testnet every operation is a real transaction and the
 * way in is a passkey; the first screen's test account has a file of its own,
 * one-tap.spec.ts, and the one with every test bond is entered from Advanced.
 */
import { Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { expect, test, type Page } from "@playwright/test";
import { FAUCET_AMOUNT, SCALE, TEST_WALLET_BONDS, formatMoney, formatShare, formatWhole, maxDebt, quickChoices, type Locale } from "../../lib/potosi";
import { COPY } from "../../lib/i18n/load";
import { fill } from "../../lib/i18n";
import deployment from "../../deployments/testnet.json";
import { LIVE, bondsOf, chainPosition, chainPtsi, chainTerms, sourceOf, succeededOnTestnet } from "./mode";
import { fits, tid } from "./nav";
import { startSponsor, virtualAuthenticator, type RunningSponsor } from "./passkey-setup";

const BROWSER: Record<Locale, string> = { es: "es-AR", en: "en-US" };

/** Reads the page's money back, in either language. */
const dollars = (text: string | null) => BigInt((text ?? "").replace(/\D/g, "")) * (SCALE / 100n);

/** On every screen: its address, one solid button at most, no sideways scroll, and the bottom of it in sight. */
async function expectScreen(page: Page, path: RegExp | string, button: string) {
  await expect(page).toHaveURL(path);
  await expect(tid(page, button)).toBeVisible();
  expect(await fits(page)).toBe(true);
  const solid = page.locator("main :is(a, button).bg-ink").filter({ visible: true });
  expect(await solid.count()).toBeLessThanOrEqual(1);
}

/** The four actions of the account in the order of the screen, which are links in every state. */
const ACTIONS = ["go-deposit", "go-withdraw", "go-get", "go-give-back"];
const actionsOf = (page: Page) =>
  tid(page, "account-actions")
    .getByRole("link")
    .evaluateAll((links) => links.map((link) => (link as HTMLElement).dataset.testid));

/** A reload keeps the visitor where they were. */
async function reload(page: Page, button: string) {
  const address = page.url();
  await page.reload();
  await expect(tid(page, button)).toBeVisible();
  expect(page.url()).toBe(address);
}

let sponsor: RunningSponsor | undefined;
test.beforeAll(async ({ baseURL }) => {
  if (LIVE) sponsor = await startSponsor(baseURL!);
});
test.afterAll(() => sponsor?.stop());

/** An account that has its bonds: how many and, at the simulation's fixed price, their worth and the most they allow. */
interface Start {
  bonds: bigint;
  worth: bigint;
  most: bigint;
}
const TEST_WALLET: Start = { bonds: TEST_WALLET_BONDS, worth: 1_085n * SCALE, most: 9_765_000_000n };
/** The tab's test account, made on an Advanced page, starts with everything the faucet gives. */
const FULL: Start = { bonds: FAUCET_AMOUNT, worth: 108_500_300_000n, most: 97_650_000_000n };

/**
 * The account of somebody who has just come in: no bonds, the four actions, all
 * of them open, and apart from them a button that gets test bonds. Returns the transaction that brought them.
 */
async function getTestBonds(page: Page, locale: Locale, account: () => Promise<string>): Promise<string> {
  const copy = COPY[locale];
  await expect(tid(page, "get-bonds")).toBeVisible({ timeout: LIVE ? 180_000 : undefined });
  await expectScreen(page, /\/account$/, "get-bonds");
  await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText(copy.account.emptyTitle);
  await expect(tid(page, "where-bonds-come-from")).toHaveText(copy.account.trial.test);
  expect(await actionsOf(page)).toEqual(ACTIONS);
  await expect(tid(page, "go-deposit")).toHaveClass(/bg-ink/);
  for (const figure of ["wallet-bonds", "kept-bonds"]) await expect(tid(page, figure)).toHaveText("0");
  await expect(tid(page, "get-bonds")).toHaveText(fill(copy.account.trial.submit, { bonds: formatWhole(TEST_WALLET_BONDS, locale) }));
  await expect(tid(page, "value")).toHaveText(formatMoney(0n, locale));
  await reload(page, "get-bonds");
  expect(await bondsOf(page, LIVE ? await account() : null)).toEqual({ wallet: 0n, kept: 0n, owed: 0n });
  await tid(page, "get-bonds").click();
  await expect(tid(page, "wallet-bonds")).toHaveText(formatWhole(TEST_WALLET_BONDS, locale), { timeout: LIVE ? 120_000 : undefined });
  // The next thing to do is in ink, and the faucet still has bonds for this account.
  await expect(tid(page, "go-deposit")).toHaveClass(/bg-ink/);
  await expect(tid(page, "get-bonds")).toBeVisible();
  const received = tid(page, "operation");
  await expect(received).toHaveCount(1);
  const hash = (await received.getAttribute("data-hash"))!;
  if (LIVE) {
    await expect(received.getByRole("link")).toHaveAttribute("href", `https://stellar.expert/explorer/testnet/tx/${hash}`);
    expect(await succeededOnTestnet(hash)).toBe(true);
  }
  return hash;
}

/**
 * Screens 1 to 6, from the account to the refused request, for an account that
 * starts as `start` says. `owner` tells whose the operation of a transaction is.
 */
async function walk(page: Page, locale: Locale, { bonds, worth, most }: Start, owner: (hash: string) => Promise<string | null>) {
  const copy = COPY[locale];
  const money = (value: bigint) => formatMoney(value, locale);
  // The amount the screen proposes: 300 of a test wallet's 1,000 bonds, 3,000 of 10,000.
  const taken = quickChoices(most)[1];

  // 1. The account: bonds and nothing taken yet, and the limit is the contracts' own.
  await expectScreen(page, /\/account$/, "go-get");
  await expect(tid(page, "owed")).toHaveText(money(0n));
  await expect(tid(page, "operation")).toHaveCount(1);
  await expect(tid(page, "operation")).toContainText(copy.operations.faucet);
  await expect(tid(page, "chart-caption")).toBeVisible();
  if (LIVE) {
    await expect(async () => {
      const { mintPrice, maxLtvBps } = await chainTerms();
      await expect(tid(page, "available")).toHaveText(money(maxDebt(bonds, mintPrice, maxLtvBps)), { timeout: 1_000 });
    }).toPass({ timeout: 60_000 });
  } else {
    await expect(tid(page, "value")).toHaveText(money(worth));
    await expect(tid(page, "available")).toHaveText(money(most));
  }
  await reload(page, "go-get");
  await tid(page, "go-get").click();

  // 2. How much.
  await expectScreen(page, /\/get$/, "get-submit");
  await expect(tid(page, "get-receive")).toHaveText(money(taken));
  await reload(page, "get-submit");
  await tid(page, "get-submit").click();

  // 3. The receipt.
  await expectScreen(page, /\/receipt\/[\w-]+$/, "back-to-account");
  await expect(tid(page, "receipt-amount")).toHaveText(money(taken));
  await expect(tid(page, "receipt-owed")).toHaveText(money(taken));
  const hash = page.url().split("/").pop()!;
  const account = LIVE ? await owner(hash) : null;
  expect(await bondsOf(page, account)).toEqual({ wallet: 0n, kept: bonds, owed: taken });
  if (LIVE) {
    await expect(tid(page, "receipt-link")).toHaveAttribute("href", `https://stellar.expert/explorer/testnet/tx/${hash}`);
    expect(await succeededOnTestnet(hash)).toBe(true);
    expect(await chainPosition(account!)).toMatchObject({ collateral: bonds, debt: taken });
    expect(await chainPtsi(account!)).toBe(taken);
  }
  await reload(page, "back-to-account");
  await tid(page, "back-to-account").click();
  await expect(tid(page, "owed")).toHaveText(money(taken));
  await expect(tid(page, "operation")).toHaveCount(3);
  await tid(page, "go-give-back").click();

  // 4. Give back.
  await expectScreen(page, /\/give-back$/, "give-back-submit");
  await expect(tid(page, "give-back-owed")).toHaveText(money(taken));
  await reload(page, "give-back-submit");
  await tid(page, "give-back-submit").click();

  // 5. Free.
  await expectScreen(page, /\/free$/, "ask-too-much");
  await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText(copy.free.title);
  await expect(tid(page, "free-owed")).toHaveText(money(0n));
  // The line for whoever is not the author needs an account the network knows.
  await expect(tid(page, "tell-author")).toHaveCount(LIVE ? 1 : 0);
  if (LIVE) await expect(tid(page, "tell-sentence")).toContainText(account!);
  // The headline is true: every bond is in the wallet again.
  expect(await bondsOf(page, account)).toEqual({ wallet: bonds, kept: 0n, owed: 0n });
  await reload(page, "ask-too-much");
  await tid(page, "ask-too-much").click();

  // 6. Refused: more than the limit was asked for, and nothing came.
  await expectScreen(page, /\/refused$/, "more-attacks");
  await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText(copy.refused.title);
  await expect(tid(page, "refused-received")).toHaveText(money(0n));
  const asked = dollars(await tid(page, "refused-asked").textContent());
  const limit = dollars(await tid(page, "refused-limit").textContent());
  expect(asked).toBeGreaterThan(limit);
  await expect(tid(page, "more-attacks")).toHaveText(fill(copy.refused.more, { count: 5 }));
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
  expect(await bondsOf(page, account)).toEqual({ wallet: bonds, kept: 0n, owed: 0n });
  if (LIVE) {
    expect(await chainPosition(account!)).toMatchObject({ collateral: 0n, debt: 0n });
    expect(await chainPtsi(account!)).toBe(0n);
    for (const row of await operations.all()) expect(await succeededOnTestnet((await row.getAttribute("data-hash"))!)).toBe(true);
  }
}

/** Collects what the page logs as an error. */
function errorsOf(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

/** The passkey account this browser keeps the public ids of. */
const passkeyAccount = (page: Page) =>
  page.evaluate((key) => (JSON.parse(window.localStorage.getItem(key)!) as { contractId: string }).contractId, `potosi.testnet.passkey.${deployment.vault.contractId}`);

for (const locale of ["es", "en"] as const) {
  test.describe(locale, () => {
    test.use({ locale: BROWSER[locale] });

    test(`the whole path in ${locale}`, async ({ page, isMobile }) => {
      if (isMobile) await page.setViewportSize({ width: 380, height: 844 });
      const copy = COPY[locale];
      const errors = errorsOf(page);
      const started = Date.now();

      // 0. Enter: with a passkey on testnet, with the test account in the simulation.
      const way = LIVE ? "enter-passkey" : "enter-test";
      if (LIVE) await virtualAuthenticator(page);
      await page.goto("/");
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(copy.enter.title);
      await expect(tid(page, "enter-rate")).toHaveText(locale === "es" ? /^\d+,\d%$/ : /^\d+\.\d%$/);
      if (LIVE) await expect(tid(page, "enter-share")).toHaveText(formatShare((await chainTerms()).maxLtvBps, locale));
      else await expect(tid(page, "enter-share")).toHaveText("90%");
      await expect(tid(page, "enter-test")).toHaveText(copy.enter.test);
      await expectScreen(page, /\/$/, way);
      await tid(page, way).click();
      const received = await getTestBonds(page, locale, () => passkeyAccount(page));
      if (LIVE) expect(await sourceOf(received)).toBe(sponsor!.address);

      await walk(page, locale, TEST_WALLET, async (hash) => {
        // A contract account cannot send: the sponsor did, and paid.
        expect(await sourceOf(hash)).toBe(sponsor!.address);
        return passkeyAccount(page);
      });

      console.log(`${locale}: ${Math.round((Date.now() - started) / 1000)} s from the first page to the last, with seven reloads`);
      expect(errors).toEqual([]);
    });
  });
}

for (const locale of ["es", "en"] as const) {
  test.describe(`one action at a time in ${locale}`, () => {
    test.use({ locale: BROWSER[locale] });

    test(`deposit, withdraw a part, and take dollars against the rest in ${locale}`, async ({ page, isMobile }) => {
      if (isMobile) await page.setViewportSize({ width: 380, height: 800 });
      const errors = errorsOf(page);
      const copy = COPY[locale];
      const LONG = { timeout: LIVE ? 120_000 : undefined };
      const bonds = (count: number) => fill(copy.operations.bonds, { count });
      let account: string | null = null;
      /** Where the four actions are, which has to be the same place on every visit of a desk. */
      const places: string[] = [];
      const look = async (wallet: string, kept: string, owed: bigint, main: string) => {
        await expect(tid(page, "wallet-bonds")).toHaveText(wallet, LONG);
        await expect(tid(page, "kept-bonds")).toHaveText(kept);
        await expect(tid(page, "owed")).toHaveText(formatMoney(owed, locale));
        await expectScreen(page, /\/account$/, main);
        await expect(tid(page, main)).toHaveClass(/bg-ink/);
        expect(await actionsOf(page)).toEqual(ACTIONS);
        places.push(JSON.stringify((await tid(page, "go-deposit").boundingBox())!.x));
        expect(new Set(places).size).toBe(1);
      };

      await page.goto("/");
      await tid(page, "enter-test").click();
      await expect(tid(page, "get-bonds")).toBeVisible(LONG);
      // The whole of it is in the first screenful, before anything is done.
      await expect(tid(page, "account-actions")).toBeInViewport({ ratio: 1 });
      await expect(tid(page, "get-bonds")).toBeInViewport({ ratio: 1 });
      await tid(page, "get-bonds").click();
      await look(locale === "es" ? "1.000" : "1,000", "0", 0n, "go-deposit");

      await tid(page, "go-deposit").click();
      await expectScreen(page, /\/deposit$/, "deposit-submit");
      await reload(page, "deposit-submit");
      await tid(page, "deposit-amount").fill("400");
      await tid(page, "deposit-submit").click();
      await expect(tid(page, "receipt-amount")).toHaveText(bonds(400), LONG);
      if (LIVE) {
        const hash = page.url().split("/").pop()!;
        expect(await succeededOnTestnet(hash)).toBe(true);
        account = await sourceOf(hash);
      }
      expect(await bondsOf(page, account)).toEqual({ wallet: 600n * SCALE, kept: 400n * SCALE, owed: 0n });
      await tid(page, "back-to-account").click();
      await look("600", "400", 0n, "go-get");

      await tid(page, "go-withdraw").click();
      await expectScreen(page, /\/withdraw$/, "withdraw-submit");
      await tid(page, "withdraw-amount").fill("150");
      await tid(page, "withdraw-submit").click();
      await expect(tid(page, "receipt-amount")).toHaveText(bonds(150), LONG);
      if (LIVE) expect(await succeededOnTestnet(page.url().split("/").pop()!)).toBe(true);
      await tid(page, "back-to-account").click();
      await look("750", "250", 0n, "go-get");

      // The deposited bonds are enough for this, so the others stay in the wallet.
      await tid(page, "go-get").click();
      await tid(page, "get-amount").fill("100");
      await expect(tid(page, "get-one-step")).toHaveText(copy.get.already);
      await tid(page, "get-submit").click();
      await expect(tid(page, "receipt-amount")).toHaveText(formatMoney(100n * SCALE, locale), LONG);
      expect(await bondsOf(page, account)).toEqual({ wallet: 750n * SCALE, kept: 250n * SCALE, owed: 100n * SCALE });
      await tid(page, "back-to-account").click();
      await look("750", "250", 100n * SCALE, "go-give-back");
      // The bonds wait for the dollars: withdrawing says how much, and leads there.
      await tid(page, "go-withdraw").click();
      await expectScreen(page, /\/withdraw$/, "instead-go-giveBack");
      await expect(tid(page, "instead-withdraw")).toHaveText(fill(copy.instead.withdraw.giveBack.text, { owed: formatMoney(100n * SCALE, locale) }));
      await tid(page, "instead-go-giveBack").click();
      await expectScreen(page, /\/give-back$/, "give-back-submit");
      expect(errors).toEqual([]);
    });
  });
}

for (const locale of ["es", "en"] as const) {
  test.describe(`an empty account in ${locale}`, () => {
    test.use({ locale: BROWSER[locale] });

    test(`every action opens a useful screen in ${locale}`, async ({ page, isMobile }) => {
      test.skip(LIVE, "says nothing about the network");
      if (isMobile) await page.setViewportSize({ width: 380, height: 800 });
      const errors = errorsOf(page);
      const t = COPY[locale].instead;
      await page.goto("/");
      await tid(page, "enter-test").click();
      await expect(tid(page, "get-bonds")).toBeVisible();

      const screens = [
        { go: "go-deposit", path: /\/deposit$/, words: t.deposit.bonds, fix: "get-bonds", name: "deposit" },
        { go: "go-withdraw", path: /\/withdraw$/, words: t.withdraw.deposit, fix: "instead-go-deposit", name: "withdraw" },
        { go: "go-get", path: /\/get$/, words: t.get.deposit, fix: "get-bonds", name: "get" },
        { go: "go-give-back", path: /\/give-back$/, words: t.giveBack.dollars, fix: "instead-go-deposit", name: "giveBack" },
      ];
      for (const { go, path, words, fix, name } of screens) {
        await tid(page, go).click();
        await expectScreen(page, path, fix);
        await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText(words.title);
        await expect(tid(page, `instead-${name}`)).toHaveText(words.text);
        await expect(tid(page, fix)).toHaveClass(/bg-ink/);
        await expect(tid(page, fix)).toBeInViewport({ ratio: 1 });
        await reload(page, fix);
        await page.locator("header").filter({ visible: true }).getByRole("link", { name: COPY[locale].header.back, exact: true }).click();
        await expectScreen(page, /\/account$/, "go-deposit");
      }

      // Withdrawing leads to depositing, and there the test bonds open the form in the same place.
      await tid(page, "go-withdraw").click();
      await tid(page, "instead-go-deposit").click();
      await expect(tid(page, "instead-deposit")).toBeVisible();
      await tid(page, "get-bonds").click();
      await expectScreen(page, /\/deposit$/, "deposit-submit");
      await expect(tid(page, "deposit-submit")).toBeFocused();
      if (!isMobile) {
        // The line at the top marks this one and opens the others.
        const line = tid(page, "path-line");
        await expect(line.locator("[aria-current=page]")).toHaveText(COPY[locale].header.steps.deposit);
        await line.getByRole("link", { name: COPY[locale].header.steps.get, exact: true }).click();
        await expectScreen(page, /\/get$/, "get-submit");
      }
      expect(errors).toEqual([]);
    });

    test(`from nothing to dollars without leaving the screen that gives them in ${locale}`, async ({ page }) => {
      test.skip(LIVE, "says nothing about the network");
      await page.goto("/");
      await tid(page, "enter-test").click();
      await tid(page, "go-get").click();
      // The account has the same button: this is the one of the next screen.
      await expect(tid(page, "instead-get")).toBeVisible();
      await tid(page, "get-bonds").click();
      await expect(tid(page, "get-one-step")).toHaveText(COPY[locale].get.oneStep);
      await tid(page, "get-submit").click();
      await expect(tid(page, "receipt-amount")).toHaveText(formatMoney(300n * SCALE, locale));
      expect(await bondsOf(page, null)).toEqual({ wallet: 0n, kept: TEST_WALLET_BONDS, owed: 300n * SCALE });
    });
  });
}

test.describe("from Advanced", () => {
  test.use({ locale: BROWSER.es });

  test("the tab's test account walks the same path", async ({ page, isMobile }) => {
    if (isMobile) await page.setViewportSize({ width: 380, height: 844 });
    const errors = errorsOf(page);
    await page.goto("/");
    await tid(page, "footer-advanced").click();
    await tid(page, "advanced-index").getByRole("link").first().click();
    if (LIVE) await expect(tid(page, "enter-demo")).toHaveText("Use a test account in this tab");
    await tid(page, "enter-demo").click();
    await expect(tid(page, "account-gate")).toHaveCount(0, { timeout: 120_000 });
    await page.goto("/account");
    // This account sends its own transactions.
    await walk(page, "es", FULL, sourceOf);
    expect(errors).toEqual([]);
  });
});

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

  for (const button of ["enter-test", "get-bonds", "go-get", "get-submit", "back-to-account"]) {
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

test("a desk shows the certificate as an example and where the visitor is, and stays composed as it grows", async ({ page, isMobile }) => {
  test.skip(LIVE, "says nothing about the network");
  await page.goto("/");
  await expect(tid(page, "enter-rate")).toHaveText("2.9%");
  if (isMobile) {
    for (const id of ["example-mark", "example-value", "path-line"]) await expect(tid(page, id)).toHaveCount(0);
    return;
  }
  await expect(tid(page, "example-mark")).toHaveText(COPY.en.enter.example);
  await expect(tid(page, "example-value")).toHaveText("$1,085.00");
  await expect(tid(page, "example-available")).toHaveText("$976.50");
  // Nobody is in any of the four yet, and there is no account to open them with.
  const { deposit, withdraw, get, giveBack } = COPY.en.header.steps;
  await expect(tid(page, "path-line").getByRole("listitem")).toHaveText([deposit, withdraw, get, giveBack]);
  await expect(tid(page, "path-line").getByRole("link")).toHaveCount(0);
  await expect(tid(page, "path-line").locator("[aria-current]")).toHaveCount(0);

  for (const [width, height] of [[1024, 768], [1280, 800], [1440, 900], [1920, 1080], [2560, 1440]]) {
    await page.setViewportSize({ width, height });
    expect(await fits(page)).toBe(true);
    const header = (await page.locator("header").boundingBox())!;
    expect(header.width).toBeLessThanOrEqual(1120);
    expect(Math.abs(header.x * 2 + header.width - width)).toBeLessThanOrEqual(1);
    // No figure is larger than the headline.
    const heights = await page.locator("h1, main .numeric").evaluateAll((parts) =>
      parts.map((part) => parseFloat(getComputedStyle(part).fontSize) * ((part as HTMLElement).currentCSSZoom ?? 1)),
    );
    expect(Math.max(...heights.slice(1))).toBeLessThan(heights[0]);
    // The foot follows the page, with less empty desk under it than the page is tall.
    const foot = (await page.locator("footer").boundingBox())!;
    expect(height - foot.y - foot.height).toBeLessThan(height / 3);
  }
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
  await tid(page, "get-bonds").focus();
  await page.keyboard.press("Enter");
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
  await expect(tid(page, "enter-wallet-problem")).toHaveText(`${COPY.en.errors.WalletMissing} ${COPY.en.enter.withoutWallet}`);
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
  // Connecting signs nothing: the bonds are a request of their own.
  await expect(tid(page, "get-bonds")).toBeVisible({ timeout: 120_000 });
  expect(signed).toBe(0);
  expect(await sourceOf(await getTestBonds(page, "en", async () => key.publicKey()))).toBe(key.publicKey());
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
