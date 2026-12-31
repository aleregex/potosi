/**
 * A passkey account on testnet, with Chromium's virtual authenticator standing
 * in for the fingerprint reader. Everything else is real: the account contract,
 * the signatures the contract checks, and the sponsor that pays. The sponsor is
 * the app's own route, or with `E2E_SPONSOR=service` the standalone service.
 */
import { expect, test, type Page } from "@playwright/test";
import { SCALE, TEST_WALLET_BONDS, formatAmount } from "../../lib/potosi";
import { LIVE, bondsOf, chainPosition, chainPtsi, expectChainLimit, succeededOnTestnet } from "./mode";
import { expectDollars, goPlace, pressConfirm, receiptHash, takeBonds } from "./nav";
import { startSponsor, virtualAuthenticator, type RunningSponsor } from "./passkey-setup";

test.skip(!LIVE, "Passkey accounts exist on testnet only.");

let sponsor: RunningSponsor | undefined;
let sponsorAddress = "";

test.beforeAll(async ({ baseURL }) => {
  if (!LIVE) return;
  sponsor = await startSponsor(baseURL!);
  sponsorAddress = sponsor.address;
});

test.afterAll(() => sponsor?.stop());

/** Next.js keeps visited screens mounted but hidden, so only the visible one counts. */
function tid(page: Page, id: string) {
  return page.getByTestId(id).filter({ visible: true });
}

/** Types an amount, reviews it and confirms it, which asks the passkey. */
async function act(page: Page, id: string, amount: string) {
  await tid(page, `${id}-amount`).fill(amount);
  await tid(page, `${id}-review`).click();
  await expect(tid(page, `${id}-preview`)).toBeVisible();
  await tid(page, `${id}-confirm`).click();
  await expect(tid(page, `${id}-result`)).toContainText(/[0-9a-f]{64}/, { timeout: 120_000 });
  return (await tid(page, `${id}-result`).getByRole("link").innerText()).trim();
}

async function sourceOf(hash: string): Promise<string> {
  const response = await fetch(`https://horizon-testnet.stellar.org/transactions/${hash}`);
  return ((await response.json()) as { source_account: string }).source_account;
}

test("a passkey account: create, lock bonds, get dollars, sign out, sign back in, cancel", async ({ page }) => {
  const { cdp, authenticatorId } = await virtualAuthenticator(page);
  const recognise = (isUserVerified: boolean) => cdp.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified });
  await page.goto("/vault");

  // A cancelled prompt before there is anything: the gate stays usable.
  await recognise(false);
  await tid(page, "passkey-create").click();
  await expect(tid(page, "passkey-problem")).toContainText("cancelled");
  await expect(tid(page, "passkey-create")).toBeEnabled();
  await recognise(true);

  await tid(page, "passkey-create").click();
  await expect(tid(page, "stat-bond-balance")).toHaveText("10,000.00", { timeout: 180_000 });
  const address = (await tid(page, "passkey-address").getAttribute("title"))!;
  expect(address).toMatch(/^C[A-Z2-7]{55}$/);
  await expect(tid(page, "passkey-address")).toHaveText(`${address.slice(0, 4)}…${address.slice(-4)}`);
  const { credentials } = await cdp.send("WebAuthn.getCredentials", { authenticatorId });
  expect(credentials).toHaveLength(1);

  const deposit = await act(page, "deposit", "1000");
  await expect(tid(page, "stat-collateral")).toHaveText("1,000.00");
  await expectChainLimit(tid(page, "limit-max"), 1_000n * SCALE, formatAmount);
  await tid(page, "tab-mint").click();
  const mint = await act(page, "mint", "500");
  await expect(tid(page, "stat-debt")).toHaveText("500.00");

  // The chain agrees, and the sponsor was the one that sent and paid.
  expect(await chainPosition(address)).toMatchObject({ collateral: 1_000n * SCALE, debt: 500n * SCALE });
  expect(await chainPtsi(address)).toBe(500n * SCALE);
  for (const hash of [deposit, mint]) {
    expect(await succeededOnTestnet(hash)).toBe(true);
    expect(await sourceOf(hash)).toBe(sponsorAddress);
  }
  console.log(`passkey account ${address}\n  deposit ${deposit}\n  mint ${mint}\n  sponsor ${sponsorAddress}`);

  // Signing out sits in the account chip's menu.
  await tid(page, "passkey-address").click();
  await tid(page, "passkey-sign-out").click();
  await expect(tid(page, "account-gate")).toBeVisible();
  await expect(tid(page, "passkey-account")).toHaveCount(0);
  await page.reload();
  await expect(tid(page, "account-gate")).toBeVisible();

  await recognise(false);
  await tid(page, "passkey-sign-in").click();
  await expect(tid(page, "passkey-problem")).toContainText("cancelled");
  await recognise(true);
  await tid(page, "passkey-sign-in").click();
  await expect(tid(page, "stat-debt")).toHaveText("500.00", { timeout: 120_000 });
  await expect(tid(page, "passkey-address")).toHaveAttribute("title", address);

  // A cancelled signature: nothing is sent, and the same form works right after.
  await page.reload();
  await expect(tid(page, "stat-debt")).toHaveText("500.00", { timeout: 60_000 });
  await tid(page, "tab-mint").click();
  await recognise(false);
  await tid(page, "mint-amount").fill("10");
  await tid(page, "mint-review").click();
  await tid(page, "mint-confirm").click();
  await expect(tid(page, "mint-rejection")).toContainText("cancelled", { timeout: 60_000 });
  await expect(tid(page, "stat-debt")).toHaveText("500.00");
  expect((await chainPosition(address)).debt).toBe(500n * SCALE);
  await recognise(true);
  await act(page, "mint", "10");
  await expect(tid(page, "stat-debt")).toHaveText("510.00");
});

test("the first screens with a fingerprint: enter, get test bonds, get dollars, give them back", async ({ page }) => {
  await virtualAuthenticator(page);
  await page.goto("/");
  await tid(page, "enter-start").click();
  await tid(page, "enter-own").locator("summary").click();
  await tid(page, "enter-passkey").click();
  // The account opens with nothing. Its test bonds are a signature of their own.
  await expect(tid(page, "get-bonds")).toBeVisible({ timeout: 180_000 });
  await tid(page, "start-skip").click();
  await expect(tid(page, "value")).toHaveText("$0.00");
  await takeBonds(page, { timeout: 120_000 });
  await expect(tid(page, "row-bonds-figure")).toHaveText("1,000 bonds", { timeout: 120_000 });
  await goPlace(page, "account");
  await expectDollars(page, "$0.00");
  await goPlace(page, "loan");
  await tid(page, "go-get").click();
  await tid(page, "get-amount").fill("300");
  await pressConfirm(page, "get");
  await expect(tid(page, "receipt-amount")).toHaveText("$300", { timeout: 120_000 });
  // The receipt is in the sheet, and its transaction with it.
  expect(await sourceOf(await receiptHash(page))).toBe(sponsorAddress);
  await tid(page, "back-to-account").click();
  await tid(page, "go-give-back").click();
  await pressConfirm(page, "give-back");
  await tid(page, "receipt-withdraw").click({ timeout: 120_000 });
  await pressConfirm(page, "withdraw");
  await expect(tid(page, "go-free")).toBeVisible({ timeout: 120_000 });

  // The address is on every Advanced page, and the bonds are back in that account.
  await page.goto("/vault");
  const address = (await tid(page, "passkey-address").getAttribute("title"))!;
  const { wallet, kept, owed } = await bondsOf(page, address);
  expect(wallet).toBe(TEST_WALLET_BONDS);
  expect({ kept, owed }).toEqual({ kept: 0n, owed: 0n });
});
