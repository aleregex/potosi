/**
 * The first experience, screen by screen, as somebody with a phone meets it:
 * enter with nothing, get test bonds, look, get dollars, give them back and try to cheat. In both languages
 * and in both modes. On testnet every operation is a real transaction and the
 * way in is a passkey; the first screen's test account has a file of its own,
 * one-tap.spec.ts, and the one with every test bond is entered from Advanced.
 */
import { Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { expect, test, type Page } from "@playwright/test";
import { FAUCET_AMOUNT, SCALE, TEST_USDC, TEST_WALLET_BONDS, formatCount, formatMoney, formatWhole, maxDebt, proposedAmount, readAmount, type Locale } from "../../lib/potosi";
import { COPY } from "../../lib/i18n/load";
import { fill } from "../../lib/i18n";
import deployment from "../../deployments/testnet.json";
import { LIVE, bondsOf, chainPosition, chainPtsi, chainTerms, sourceOf, succeededOnTestnet } from "./mode";
import { enterTest, expectDollars, fits, goOn, goPlace, openLogin, pressAdjust, pressConfirm, pressLeave, receiptHash, solidOnes, takeBonds, tid } from "./nav";
import { startSponsor, virtualAuthenticator, type RunningSponsor } from "./passkey-setup";

const BROWSER: Record<Locale, string> = { es: "es-AR", en: "en-US", pt: "pt-BR" };

/** Bonds as a screen counts them, with their unit. */
const countOf = (amount: bigint, locale: Locale) => fill(COPY[locale].operations[amount === SCALE ? "bond" : "bonds"], { count: formatCount(amount, locale) });

/** Reads the page's money back, in either language. */
const dollars = (text: string | null) => BigInt((text ?? "").replace(/\D/g, "")) * (SCALE / 100n);

/** On every screen: its address, one solid button at most (the first screen has its own twice, at the top and at the end), no sideways scroll, and the bottom of it in sight. */
async function expectScreen(page: Page, path: RegExp | string, button: string, solid = 1) {
  await expect(page).toHaveURL(path);
  await expect(tid(page, button)).toBeVisible();
  expect(await fits(page)).toBe(true);
  expect(await (await solidOnes(page)).count()).toBeLessThanOrEqual(solid);
}

/** The headline of the screen in view. */
const headline = (page: Page) => page.getByRole("heading", { level: 1 }).filter({ visible: true });

/** The actions on a loan. The first two are by hand, behind a row of the loan that is there while something is owed. */
type Action = "go-deposit" | "go-withdraw" | "go-get" | "go-give-back";

/** Presses one of them: its form opens over the loan, which keeps its address. */
async function open(page: Page, action: Action, submit: string) {
  if (action === "go-deposit" || action === "go-withdraw") {
    await pressAdjust(page, action);
    // With nothing owed the loan does not offer it, and the form is at its own address.
    if (!/\/loan$/.test(page.url())) return expectScreen(page, action === "go-deposit" ? /\/deposit$/ : /\/withdraw$/, submit);
  }
  else {
    await goPlace(page, "loan");
    await tid(page, action).click();
  }
  await expect(tid(page, "sheet")).toBeVisible();
  await expectScreen(page, /\/loan$/, submit);
}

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
 * What somebody who has just come in finds: no bonds, and one copper button
 * that gives test USDC to buy them with (buy.spec.ts buys). Whoever comes in
 * through the three steps can skip them. The account then takes the free test
 * bonds of the first of those steps, which the paths below count on. Returns
 * the transaction that brought the bonds.
 */
async function getTestBonds(page: Page, locale: Locale, account: () => Promise<string>, entered: "start" | "account"): Promise<string> {
  const copy = COPY[locale];
  await expect(tid(page, entered === "start" ? "get-bonds" : "get-usdc")).toBeVisible({ timeout: LIVE ? 180_000 : undefined });
  if (entered === "start") {
    await expectScreen(page, /\/start$/, "get-bonds");
    await expect(tid(page, "start-step")).toHaveText(fill(copy.start.step, { step: 1, total: 3 }));
    await tid(page, "start-skip").click();
    await goPlace(page, "account");
  }
  // Home: nothing yet, test USDC as its one main button, and nothing to borrow against.
  await expectScreen(page, /\/account$/, "get-usdc");
  await expect(headline(page)).toHaveText(copy.money.title);
  await expect(tid(page, "home-borrow-text")).toHaveText(copy.money.borrow.first);
  await expect(await solidOnes(page)).toHaveCount(1);
  // Earn is the same with nothing: its two buttons, and buying in copper.
  await tid(page, "home-earn-link").click();
  await expectScreen(page, /\/bonds$/, "buy-bonds");
  await expect(headline(page)).toHaveText(copy.account.title);
  // The loan has one way on, which is to have bonds first.
  await goPlace(page, "loan");
  await expect(tid(page, "bonds-first")).toHaveText(copy.loan.first);
  await expect(tid(page, "main-buttons").locator("a, button")).toHaveCount(1);
  await tid(page, "loan-to-bonds").click();
  await expectScreen(page, /\/bonds$/, "buy-bonds");
  // Nothing can be sent from an account with nothing: the form is the same as ever, says how much there is, and does not go on.
  await goPlace(page, "account");
  await expect(tid(page, "held")).toHaveText(formatMoney(0n, locale));
  await tid(page, "go-send").click();
  await tid(page, "send-address-way").click();
  await tid(page, "send-to").fill(LIVE ? Keypair.random().publicKey() : "somebody");
  await goOn(page, "send");
  await expect(tid(page, "send-amount-hint")).toContainText(formatMoney(0n, locale));
  await expect(tid(page, "send-continue")).toHaveAttribute("aria-disabled", "true");
  // Playwright does not press what says it is disabled: a person can, and nothing is sent.
  await tid(page, "send-continue").click({ force: true });
  await expect(tid(page, "send-submit")).toHaveCount(0);
  await tid(page, "sheet-close").click();
  await goPlace(page, "bonds");
  await expect(tid(page, "buy-bonds")).toHaveClass(/bg-primary/);
  // Nothing here gives bonds for nothing, and there is nothing to buy with yet: the purchase offers the test USDC in the place of its Continue.
  await expect(tid(page, "get-bonds")).toHaveCount(0);
  await tid(page, "buy-bonds").click();
  await expect(tid(page, "get-usdc")).toHaveText(fill(copy.buy.getUsdc, { amount: formatWhole(TEST_USDC, locale) }));
  await expect(tid(page, "buy-continue")).toHaveCount(0);
  await tid(page, "sheet-close").click();
  await expect(tid(page, "value")).toHaveText(formatMoney(0n, locale));
  await reload(page, "buy-bonds");
  expect(await bondsOf(page, LIVE ? await account() : null)).toEqual({ wallet: 0n, kept: 0n, owed: 0n });
  await takeBonds(page, { timeout: LIVE ? 120_000 : undefined });
  await expect(tid(page, "row-bonds-figure")).toHaveText(countOf(TEST_WALLET_BONDS, locale), { timeout: LIVE ? 120_000 : undefined });
  // Buying more is the main one now. The settings have no way to more test bonds, and nothing in copper.
  await expect(await solidOnes(page)).toHaveCount(1);
  await expect(tid(page, "buy-bonds")).toHaveClass(/bg-primary/);
  await tid(page, "go-settings").click();
  await expect(tid(page, "settings-profile")).toBeVisible();
  await expect(tid(page, "get-bonds")).toHaveCount(0);
  await expect(await solidOnes(page)).toHaveCount(0);
  await tid(page, "back").click();
  await goPlace(page, "account");
  const received = tid(page, "operation");
  await expect(received).toHaveCount(1);
  const hash = (await received.getAttribute("data-hash"))!;
  if (LIVE) {
    await received.getByRole("button").click();
    await expect(tid(page, "receipt-link")).toHaveAttribute("href", `https://stellar.expert/explorer/testnet/tx/${hash}`);
    await tid(page, "back-to-account").click();
    expect(await succeededOnTestnet(hash)).toBe(true);
  }
  return hash;
}

/**
 * Each step on the address of its own, which links from outside open. The same
 * operations over the account are in "one action at a time", below.
 * Screens 1 to 6, from the account to the refused request, for an account that
 * starts as `start` says. `owner` tells whose the operation of a transaction is.
 */
async function walk(page: Page, locale: Locale, { bonds, worth, most }: Start, owner: (hash: string) => Promise<string | null>) {
  const copy = COPY[locale];
  const money = (value: bigint) => formatMoney(value, locale);
  // The amount the screen proposes: 300 of a test wallet's 1,000 bonds, 3,000 of 10,000.
  const taken = proposedAmount(most);

  // 1. The three places: bonds and nothing borrowed yet, and the limit is the contracts' own.
  await page.goto("/account");
  await expectScreen(page, /\/account$/, "go-send");
  if (!LIVE) await expect(tid(page, "held")).toHaveText(money(worth));
  await expectDollars(page, money(0n));
  await expect(tid(page, "operation")).toHaveCount(1);
  await expect(tid(page, "operation")).toContainText(copy.operations.faucet);
  await goPlace(page, "bonds");
  await expectScreen(page, /\/bonds$/, "go-sell");
  if (!LIVE) await expect(tid(page, "value")).toHaveText(money(worth));
  await expect(tid(page, "debt-line")).toHaveCount(0);
  await reload(page, "go-sell");
  await tid(page, "growth-how").click();
  await expect(tid(page, "sheet").getByTestId("chart-caption")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tid(page, "sheet")).toHaveCount(0);
  await expect(tid(page, "growth-how")).toBeFocused();
  await page.goto("/yield");
  await expect(tid(page, "chart-caption")).toBeVisible();
  await tid(page, "back").click();
  await expectScreen(page, /\/account$/, "go-send");
  await page.getByRole("navigation", { name: copy.header.menu }).getByRole("link", { name: copy.header.nav.loan, exact: true }).click();
  await expectScreen(page, /\/loan$/, "go-get");
  await expect(tid(page, "owed")).toHaveCount(0);
  if (LIVE) {
    await expect(async () => {
      const { mintPrice, maxLtvBps } = await chainTerms();
      await expect(tid(page, "available")).toHaveText(money(maxDebt(bonds, mintPrice, maxLtvBps)), { timeout: 1_000 });
    }).toPass({ timeout: 60_000 });
  } else {
    await expect(tid(page, "available")).toHaveText(money(most));
  }
  await reload(page, "go-get");
  await page.goto("/get");

  // 2. How much.
  await expectScreen(page, /\/get$/, "get-continue");
  await expect(tid(page, "get-owe")).toHaveText(money(taken));
  await reload(page, "get-continue");
  await pressConfirm(page, "get");

  // 3. The receipt.
  await expectScreen(page, /\/receipt\/[\w-]+$/, "back-to-account");
  await expect(tid(page, "receipt-amount")).toHaveText(`$${formatCount(taken, locale)}`);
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
  await expectScreen(page, /\/account$/, "go-send");
  await expectDollars(page, money(taken));
  await expect(tid(page, "operation")).toHaveCount(3);
  await goPlace(page, "bonds");
  await expectScreen(page, /\/bonds$/, "go-sell");
  await expect(tid(page, "owed")).toHaveText(fill(copy.bonds.owing, { owed: money(taken) }));
  await goPlace(page, "loan");
  await expect(tid(page, "owed")).toHaveText(money(taken));
  await expect(tid(page, "go-give-back")).not.toHaveAttribute("data-lacks", /./);
  await page.goto("/give-back");

  // 4. Give back.
  await expectScreen(page, /\/give-back$/, "give-back-continue");
  await expect(tid(page, "give-back-amount-hint")).toContainText(money(taken));
  await expect(tid(page, "give-back-left")).toHaveText(money(0n));
  await reload(page, "give-back-continue");
  await pressConfirm(page, "give-back");

  // 5. Nothing is owed, and the bonds are where they were: taking them out is the next step, not something that happened.
  await expectScreen(page, /\/receipt\/[\w-]+$/, "receipt-withdraw");
  await expect(headline(page)).toHaveText(copy.receipt.title);
  await expect(tid(page, "receipt-free")).toContainText(countOf(bonds, locale));
  expect(await bondsOf(page, account)).toEqual({ wallet: 0n, kept: bonds, owed: 0n });
  await reload(page, "receipt-withdraw");
  await tid(page, "receipt-withdraw").click();
  await expectScreen(page, /\/withdraw$/, "withdraw-continue");
  await goOn(page, "withdraw");
  await expect(tid(page, "withdraw-bonds")).toHaveText(countOf(bonds, locale));
  await tid(page, "withdraw-submit").click();
  await expectScreen(page, /\/receipt\/[\w-]+$/, "go-free");
  await expect(headline(page)).toHaveText(copy.receipt.title);
  // The end of a tester's path on testnet: saying so is here, and does not have to be looked for. What it writes would not be true of the simulation.
  await expect(tid(page, "tell-author")).toHaveCount(LIVE ? 1 : 0);
  if (LIVE) await expect(tid(page, "tell-author").getByRole("link")).toBeVisible();
  await tid(page, "go-free").click();
  await expectScreen(page, /\/free$/, "ask-too-much");
  await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText(copy.free.title);
  await expect(tid(page, "free-owed")).toHaveText(money(0n));
  // The line for whoever is not the author needs an account the network knows.
  await expect(tid(page, "tell-author")).toHaveCount(LIVE ? 1 : 0);
  if (LIVE) await expect(tid(page, "tell-sentence")).toContainText(account!);
  // Every bond is in the wallet again.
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
      await expect(tid(page, "enter-rate")).toHaveText(locale === "es" ? /^Tus bonos rinden \d+,\d\d% al año\.$/ : /^Your bonds earn \d+\.\d\d% a year\.$/);
      await expect(tid(page, "enter-start")).toHaveText(copy.enter.begin);
      await expectScreen(page, /\/$/, "enter-start", 2);
      await tid(page, "enter-start").click();
      await expect(tid(page, "enter-test")).toHaveText(copy.enter.start);
      await expectScreen(page, /\/login$/, "enter-test");
      if (LIVE) await tid(page, "enter-own").locator("summary").click();
      await tid(page, way).click();
      const received = await getTestBonds(page, locale, () => passkeyAccount(page), LIVE ? "start" : "account");
      if (LIVE) expect(await sourceOf(received)).toBe(sponsor!.address);

      await walk(page, locale, TEST_WALLET, async (hash) => {
        // A contract account cannot send: the sponsor did, and paid.
        expect(await sourceOf(hash)).toBe(sponsor!.address);
        return passkeyAccount(page);
      });

      console.log(`${locale}: ${Math.round((Date.now() - started) / 1000)} s from the first page to the last, with eight reloads`);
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
      const bonds = (count: number) => countOf(BigInt(count) * SCALE, locale);
      let account: string | null = null;
      /** Where the figures are, which has to be the same place on every visit of a desk. */
      const places: string[] = [];
      const look = async (wallet: number, kept: number, owed: bigint) => {
        // Each place has two buttons at most, and one thing in copper, which at Home can be the card of the next thing to do.
        const buttons = async (path: RegExp, all: string[], main: string) => {
          await expectScreen(page, path, all[0]);
          for (const id of all) await expect(tid(page, id)).toBeVisible();
          await expect(tid(page, "main-buttons").locator("a, button")).toHaveCount(all.length);
          await expect(tid(page, main)).toHaveClass(/bg-primary/);
          await expect(await solidOnes(page)).toHaveCount(1);
        };
        await goPlace(page, "bonds");
        await expect(tid(page, "row-bonds-figure")).toHaveText(bonds(wallet + kept), LONG);
        await buttons(/\/bonds$/, ["buy-bonds", "go-sell"], "buy-bonds");
        if (owed > 0n) await expect(tid(page, "owed")).toHaveText(fill(copy.bonds.owing, { owed: formatMoney(owed, locale) }));
        else await expect(tid(page, "debt-line")).toHaveCount(0);
        places.push(JSON.stringify((await tid(page, "main-buttons").boundingBox())!.x));
        expect(new Set(places).size).toBe(1);
        await goPlace(page, "loan");
        if (owed > 0n) {
          await expect(tid(page, "aside")).toHaveText(fill(copy.loan.locked, { bonds: formatCount(BigInt(kept) * SCALE, locale) }), LONG);
          await expect(tid(page, "unused")).toHaveText(fill(copy.loan.unused, { bonds: formatCount(BigInt(wallet) * SCALE, locale) }));
          await expect(tid(page, "owed")).toHaveText(formatMoney(owed, locale));
          await buttons(/\/loan$/, ["go-get", "go-give-back"], "go-give-back");
        } else {
          await expect(tid(page, "available")).toBeVisible();
          for (const id of ["owed", "backing", "row-helper"]) await expect(tid(page, id)).toHaveCount(0);
          await buttons(/\/loan$/, ["go-get"], "go-get");
        }
        // What was borrowed is still in the account, so the two are the same here.
        await goPlace(page, "account");
        await expectDollars(page, formatMoney(owed, locale), LONG);
        await buttons(/\/account$/, ["go-send", "go-receive"], owed > 0n ? "go-send" : "home-borrow");
      };

      await enterTest(page);
      await expect(tid(page, "get-usdc")).toBeVisible(LONG);
      await expect(page).toHaveURL(/\/account$/);
      await expect(tid(page, "get-usdc")).toBeInViewport({ ratio: 1 });
      await goPlace(page, "bonds");
      // The first step is in the first screenful, with what will be drawn there.
      for (const id of LIVE ? ["buy-bonds"] : ["value", "growth-empty", "buy-bonds"]) await expect(tid(page, id)).toBeInViewport({ ratio: 1 });
      await takeBonds(page, LONG);
      await look(1_000, 0, 0n);

      await open(page, "go-deposit", "deposit-continue");
      await tid(page, "deposit-amount").fill("400");
      await pressConfirm(page, "deposit");
      await expect(tid(page, "receipt-amount")).toHaveText(bonds(400), LONG);
      if (LIVE) {
        const hash = await receiptHash(page);
        await expect(tid(page, "receipt-link")).toHaveAttribute("href", `https://stellar.expert/explorer/testnet/tx/${hash}`);
        expect(await succeededOnTestnet(hash)).toBe(true);
        account = await sourceOf(hash);
      }
      expect(await bondsOf(page, account)).toEqual({ wallet: 600n * SCALE, kept: 400n * SCALE, owed: 0n });
      await tid(page, "back-to-account").click();
      await look(600, 400, 0n);

      await open(page, "go-withdraw", "withdraw-continue");
      await tid(page, "withdraw-amount").fill("150");
      await pressConfirm(page, "withdraw");
      await expect(tid(page, "receipt-amount")).toHaveText(bonds(150), LONG);
      if (LIVE) expect(await succeededOnTestnet(await receiptHash(page))).toBe(true);
      await tid(page, "back-to-account").click();
      await look(750, 250, 0n);

      // The deposited bonds are enough for this, so the others stay in the wallet.
      await open(page, "go-get", "get-continue");
      await tid(page, "get-amount").fill("100");
      await goOn(page, "get");
      await expect(tid(page, "get-locked")).toHaveCount(0);
      await tid(page, "get-submit").click();
      await expect(tid(page, "receipt-amount")).toHaveText("$100", LONG);
      expect(await bondsOf(page, account)).toEqual({ wallet: 750n * SCALE, kept: 250n * SCALE, owed: 100n * SCALE });
      await tid(page, "back-to-account").click();
      await look(750, 250, 100n * SCALE);
      // Part of the bonds waits for the dollars, and the rest can go: the screen says how many, and the network agrees.
      await open(page, "go-withdraw", "withdraw-continue");
      await expect(tid(page, "withdraw-amount")).toHaveValue("");
      await expect(tid(page, "withdraw-amount-hint")).toContainText(formatMoney(100n * SCALE, locale));
      await tid(page, "withdraw-amount-max").click();
      const read = readAmount(await tid(page, "withdraw-amount").inputValue(), locale);
      const most = "amount" in read ? read.amount : 0n;
      expect(most).toBeGreaterThan(0n);
      await pressConfirm(page, "withdraw");
      await expect(tid(page, "receipt-amount")).toHaveText(countOf(most, locale), LONG);
      const after = await bondsOf(page, account);
      expect(after).toEqual({ wallet: 750n * SCALE + most, kept: 250n * SCALE - most, owed: 100n * SCALE });
      if (LIVE) expect(await succeededOnTestnet(await receiptHash(page))).toBe(true);
      await tid(page, "back-to-account").click();
      await expect(tid(page, "limit")).toBeVisible();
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
      await enterTest(page);
      await expect(tid(page, "get-usdc")).toBeVisible();

      // The places show each form with what is missing. These are what a link to one leads to.
      const screens = [
        { path: /\/deposit$/, address: "/deposit", words: t.deposit.bonds, fix: "get-bonds", name: "deposit" },
        { path: /\/withdraw$/, address: "/withdraw", words: t.withdraw.deposit, fix: "instead-go-deposit", name: "withdraw" },
        { path: /\/get$/, address: "/get", words: t.get.deposit, fix: "get-bonds", name: "get" },
        { path: /\/give-back$/, address: "/give-back", words: t.giveBack.dollars, fix: "instead-go-deposit", name: "giveBack" },
      ];
      for (const { address, path, words, fix, name } of screens) {
        await page.goto(address);
        await expectScreen(page, path, fix);
        await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText(words.title);
        await expect(tid(page, `instead-${name}`)).toHaveText(words.text);
        await expect(tid(page, fix)).toHaveClass(/bg-primary/);
        await expect(tid(page, fix)).toBeInViewport({ ratio: 1 });
        await reload(page, fix);
        await tid(page, "back").click();
        await expectScreen(page, /\/account$/, "get-usdc");
      }

      // Withdrawing leads to depositing, and there the test bonds open the form in the same place.
      await page.goto("/withdraw");
      await tid(page, "instead-go-deposit").click();
      await expect(tid(page, "instead-deposit")).toBeVisible();
      await tid(page, "get-bonds").click();
      await expectScreen(page, /\/deposit$/, "deposit-continue");
      await expect(tid(page, "deposit-continue")).toBeFocused();
      expect(errors).toEqual([]);
    });

    test(`from nothing to dollars without leaving the screen that gives them in ${locale}`, async ({ page }) => {
      test.skip(LIVE, "says nothing about the network");
      await enterTest(page);
      await expect(tid(page, "get-usdc")).toBeVisible();
      await page.goto("/get");
      await expect(tid(page, "instead-get")).toBeVisible();
      await tid(page, "get-bonds").click();
      await goOn(page, "get");
      await expect(tid(page, "get-locked")).toHaveText(countOf(TEST_WALLET_BONDS, locale));
      await tid(page, "get-submit").click();
      await expect(tid(page, "receipt-amount")).toHaveText("$300");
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
    if (LIVE) await expect(tid(page, "enter-demo")).toHaveText("Use a test account in this browser");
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
  // A page with a way back has its title in the middle of the header, and no words beside its documents.
  const inHeader = await heading.evaluate((one) => one.closest("header") !== null);
  return { title, sheet, action, inHeader };
}

test("a wide window has the words at the left and the documents at the right, a phone one column", async ({ page, isMobile }) => {
  test.skip(LIVE, "says nothing about the network");
  if (isMobile) await page.setViewportSize({ width: 380, height: 844 });
  await page.goto("/");

  const lefts = new Set<number>();
  /** On these the button acts on the figures of the document, so it is with them: inside, or right under them. */
  const WITH_FIGURES = ["get-bonds", "deposit-submit", "get-continue", "get-submit", "withdraw-continue", "withdraw-submit", "give-back-continue", "give-back-submit"];
  const check = async (button: string) => {
    const { title, sheet, action, inHeader } = await placed(page, button);
    const together = WITH_FIGURES.includes(button);
    if (inHeader) {
      const width = page.viewportSize()!.width;
      expect(Math.abs(title.x + title.width / 2 - width / 2)).toBeLessThanOrEqual(2);
      expect(sheet.y).toBeGreaterThanOrEqual(title.y + title.height);
    }
    if (together) {
      expect(action.y).toBeGreaterThan(sheet.y);
      expect(action.y - sheet.y - sheet.height).toBeLessThan(160);
      expect(action.x).toBeGreaterThanOrEqual(sheet.x - 1);
      expect(action.x + action.width).toBeLessThanOrEqual(sheet.x + sheet.width + 1);
    }
    if (isMobile) {
      expect(sheet.y).toBeGreaterThanOrEqual(title.y + title.height);
      if (together) return;
      expect(action.y).toBeGreaterThanOrEqual(sheet.y + sheet.height);
      expect(Math.abs(action.x - sheet.x)).toBeLessThan(1);
    } else {
      if (!inHeader) expect(sheet.x).toBeGreaterThan(title.x + title.width);
      if (!together) expect(sheet.x).toBeGreaterThan(action.x + action.width);
      expect(sheet.y).toBeLessThan(action.y);
      if (!together) expect(action.y).toBeGreaterThanOrEqual(title.y + title.height);
      // The same grid on every screen: nothing jumps on the way.
      lefts.add(Math.round(sheet.x));
      expect(lefts.size).toBe(1);
    }
  };

  // The screens with an address of their own. The first one and the three places have a layout of their own, checked in sheet.spec.ts and look.spec.ts.
  await tid(page, "enter-start").click();
  await tid(page, "enter-test").click();
  await expect(page).toHaveURL(/\/account$/);
  await page.goto("/start");
  for (const button of ["get-bonds", "deposit-submit", "get-continue", "get-submit", "back-to-account"]) {
    await check(button);
    await tid(page, button).click();
  }
  await page.goto("/give-back");
  for (const button of ["give-back-continue", "give-back-submit", "receipt-withdraw", "withdraw-continue", "withdraw-submit"]) {
    await check(button);
    await tid(page, button).click();
  }
  await tid(page, "go-free").click();
  for (const button of ["ask-too-much"]) {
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

test("the first screen has the rate of the bonds and no example, and a desk stays composed as it grows", async ({ page, isMobile }) => {
  test.skip(LIVE, "says nothing about the network");
  await page.goto("/");
  await expect(tid(page, "enter-rate")).toHaveText("Your bonds earn 2.92% a year.");
  await expect(tid(page, "example")).toHaveCount(0);
  if (isMobile) return;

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
  await tid(page, "language-es").click();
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
  await tid(page, "enter-start").focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/login$/);
  await tid(page, "enter-test").focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/account$/);
  // The first steps: test USDC, and bonds bought with it. The card of Earn is then the next thing to do, and opens the purchase over Earn.
  await tid(page, "get-usdc").focus();
  await page.keyboard.press("Enter");
  await expect(tid(page, "home-earn")).toHaveAttribute("data-next", "true");
  // The dialog of the operation keeps the keyboard until it closes, a moment after the figures change.
  await expect(tid(page, "progress")).toHaveCount(0);
  await tid(page, "home-earn-link").focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/bonds$/);
  await tid(page, "buy-continue").focus();
  await page.keyboard.press("Enter");
  await expect(tid(page, "operation-step")).toBeFocused();
  await tid(page, "buy-submit").focus();
  await page.keyboard.press("Enter");
  await tid(page, "back-to-account").focus();
  await page.keyboard.press("Enter");
  await expect(tid(page, "sheet")).toHaveCount(0);
  await expect(tid(page, "go-sell")).toBeVisible();
  await tid(page, "place-loan").focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/loan$/);
  await tid(page, "go-get").focus();
  await page.keyboard.press("Enter");
  await tid(page, "get-amount").focus();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("250");
  await expect(tid(page, "get-owe")).toHaveText("$250.00");
  await tid(page, "get-continue").focus();
  await page.keyboard.press("Enter");
  // The summary takes the focus with it, and the next key goes to its button.
  await expect(tid(page, "operation-step")).toBeFocused();
  await tid(page, "get-submit").focus();
  const outline = await tid(page, "get-submit").evaluate((element) => getComputedStyle(element).outlineStyle);
  expect(outline).toBe("solid");
  await page.keyboard.press("Enter");
  await expect(tid(page, "receipt-amount")).toHaveText("$250");
  await tid(page, "back-to-account").focus();
  await page.keyboard.press("Enter");
  await expect(tid(page, "sheet")).toHaveCount(0);
  await goPlace(page, "account");
  await expectDollars(page, "$250.00");
  await pressLeave(page);
  // The account ends with it, so it asks once more.
  await expect(tid(page, "leaving")).toContainText(COPY.en.footer.leaving.simulated);
  // It says that the account exists in this tab alone, and another one does not have it.
  const other = await page.context().newPage();
  await other.goto("/account");
  await expect(other).toHaveURL(/\/$/);
  await expect(tid(other, "enter-start")).toBeVisible();
  await other.close();
  await tid(page, "leave-confirm").click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/account");
  await expect(page).toHaveURL(/\/$/);
});

test("every screen says that the money is not real, and each page that is not a place goes back to where it was opened", async ({ page, isMobile }) => {
  test.skip(LIVE, "says nothing about the network");
  if (isMobile) await page.setViewportSize({ width: 380, height: 800 });
  const marked = async () => {
    await expect(tid(page, "test-mark")).toHaveText(COPY.en.header.note.mock);
    await expect(tid(page, "test-mark")).toBeInViewport({ ratio: 1 });
    expect(await fits(page)).toBe(true);
  };
  await page.goto("/");
  await marked();
  await tid(page, "enter-start").click();
  await expect(tid(page, "enter-test")).toBeVisible();
  await marked();
  await tid(page, "enter-test").click();
  await expect(tid(page, "get-usdc")).toBeVisible();
  await marked();
  await page.goto("/start");
  await tid(page, "get-bonds").click();
  await tid(page, "deposit-submit").click();
  await pressConfirm(page, "get");
  await expect(tid(page, "receipt-amount")).toBeVisible();
  await marked();
  await tid(page, "back-to-account").click();
  await expect(page).toHaveURL(/\/account$/);
  await marked();
  // The settings lead back to the place they were opened from, and the bar is only in the places.
  for (const place of ["loan", "account", "bonds"] as const) {
    await goPlace(page, place);
    await marked();
    await tid(page, "go-settings").click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(tid(page, "back")).toBeVisible();
    await expect(tid(page, "place-bar").or(tid(page, "place-links"))).toHaveCount(0);
    await marked();
    await tid(page, "back").click();
    await expect(page).toHaveURL(new RegExp(`/${place}$`));
  }
  // A link opens a form with no place behind it: the first one is the way back.
  for (const path of ["/get", "/give-back", "/deposit", "/withdraw", "/buy", "/yield"]) {
    await page.goto(path);
    await marked();
    await expect(tid(page, "back")).toHaveText(COPY.en.header.back);
    await expect(tid(page, "place-bar").or(tid(page, "place-links"))).toHaveCount(0);
    await tid(page, "back").click();
    await expect(page, path).toHaveURL(/\/account$/);
  }
  for (const path of ["/yield", "/proof", "/accounts", "/about", "/builders", "/advanced", "/nothing-here"]) {
    await page.goto(path);
    await marked();
  }
});

test("a visitor with no wallet extension is told so", async ({ page }) => {
  test.skip(!LIVE, "the simulation has nothing for a wallet to sign");
  await openLogin(page);
  await tid(page, "enter-own").locator("summary").click();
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

  await openLogin(page);
  await tid(page, "enter-own").locator("summary").click();
  await tid(page, "enter-wallet").click();
  // Connecting signs nothing: the bonds are a request of their own.
  await expect(tid(page, "get-usdc")).toBeVisible({ timeout: 120_000 });
  expect(signed).toBe(0);
  expect(await sourceOf(await getTestBonds(page, "en", async () => key.publicKey(), "account"))).toBe(key.publicKey());
  await goPlace(page, "bonds");
  await reload(page, "go-sell");
  await open(page, "go-get", "get-continue");
  await pressConfirm(page, "get");
  await expect(tid(page, "receipt-amount")).toHaveText("$300", { timeout: 120_000 });
  const hash = await receiptHash(page);
  expect(await succeededOnTestnet(hash)).toBe(true);
  expect(await sourceOf(hash)).toBe(key.publicKey());
  expect(await chainPtsi(key.publicKey())).toBe(300n * SCALE);
  // Test bonds, bonds set aside, dollars taken: three requests the wallet signed.
  expect(signed).toBe(3);
});
