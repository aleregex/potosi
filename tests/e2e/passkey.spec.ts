/**
 * A passkey account on testnet, with Chromium's virtual authenticator standing
 * in for the fingerprint reader. Everything else is real: the account contract,
 * the signatures the contract checks, and the sponsor that pays. The sponsor is
 * the standalone service, or with `E2E_SPONSOR=in-app` the app's own route.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { Keypair } from "@stellar/stellar-sdk";
import { expect, test, type CDPSession, type Page } from "@playwright/test";
import { SCALE, formatAmount } from "../../lib/potosi";
import { LIVE, bondsOf, chainPosition, chainPtsi, expectChainLimit, succeededOnTestnet } from "./mode";

const SPONSOR_PORT = Number(process.env.E2E_SPONSOR_PORT ?? 3187);
/** The key of the app's own sponsor, set by playwright.config.ts. */
const IN_APP_SECRET = process.env.E2E_SPONSOR_SECRET;

test.skip(!LIVE, "Passkey accounts exist on testnet only.");

let sponsor: ChildProcess | undefined;
let sponsorAddress = "";
const log: string[] = [];

test.beforeAll(async ({ baseURL }) => {
  if (!LIVE) return;
  // A new key for this run, funded by Friendbot and forgotten with it.
  const keypair = IN_APP_SECRET ? Keypair.fromSecret(IN_APP_SECRET) : Keypair.random();
  sponsorAddress = keypair.publicKey();
  const funded = await fetch(`https://friendbot.stellar.org/?addr=${sponsorAddress}`);
  // The app's key outlives this file, so a second worker finds it funded already.
  if (!IN_APP_SECRET) expect(funded.ok).toBe(true);
  if (IN_APP_SECRET) {
    expect((await fetch(`${baseURL}/api/sponsor/health`)).ok).toBe(true);
    return;
  }
  sponsor = spawn(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "services/sponsor/main.ts"], {
    env: {
      ...process.env,
      POTOSI_SPONSOR_SECRET: keypair.secret(),
      POTOSI_SPONSOR_PORT: String(SPONSOR_PORT),
      POTOSI_SPONSOR_ORIGINS: new URL(baseURL!).origin,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  for (const stream of [sponsor.stdout!, sponsor.stderr!]) stream.on("data", (chunk) => log.push(String(chunk)));
  await expect(async () => {
    expect((await fetch(`http://localhost:${SPONSOR_PORT}/health`)).ok).toBe(true);
  }).toPass({ timeout: 30_000 });
});

test.afterAll(() => {
  sponsor?.kill();
  if (log.length > 0) console.log(log.join(""));
});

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

/** A platform authenticator that keeps passkeys and always recognises its owner. */
async function virtualAuthenticator(page: Page): Promise<{ cdp: CDPSession; authenticatorId: string }> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return { cdp, authenticatorId };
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

test("the first screens with a fingerprint: enter, get dollars, give them back", async ({ page }) => {
  await virtualAuthenticator(page);
  await page.goto("/");
  await tid(page, "enter-passkey").click();
  await expect(tid(page, "go-get")).toBeVisible({ timeout: 180_000 });
  await expect(tid(page, "owed")).toHaveText("$0.00");
  await tid(page, "go-get").click();
  await tid(page, "get-amount").fill("300");
  await tid(page, "get-submit").click();
  await expect(tid(page, "receipt-amount")).toHaveText("$300.00", { timeout: 120_000 });
  expect(await sourceOf(page.url().split("/").pop()!)).toBe(sponsorAddress);
  await tid(page, "back-to-account").click();
  await tid(page, "go-give-back").click();
  await tid(page, "give-back-submit").click();
  await expect(tid(page, "ask-too-much")).toBeVisible({ timeout: 120_000 });

  // The address is on every Advanced page, and the bonds are back in that account.
  await page.goto("/vault");
  const address = (await tid(page, "passkey-address").getAttribute("title"))!;
  const { wallet, kept, owed } = await bondsOf(page, address);
  expect(wallet).toBeGreaterThan(0n);
  expect({ kept, owed }).toEqual({ kept: 0n, owed: 0n });
});
