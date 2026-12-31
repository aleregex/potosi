/**
 * The app refreshes the prices itself. Runs only from `pnpm prices:rehearse
 * run`, which builds the app on throwaway contracts whose price sources nobody
 * refreshes: on the shared ones another process may be doing it.
 */
import { Account, Contract, Networks, StrKey, TransactionBuilder, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { expect, test, type Page } from "@playwright/test";
import deployment from "../../deployments/testnet.json";
import { COPY } from "../../lib/i18n/load";
import { SCALE } from "../../lib/potosi";
import { RECORDED_LOAN_PATH } from "../../lib/potosi/price-refresh";
import { chainPosition, chainPtsi, sourceOf, succeededOnTestnet } from "./mode";
import { pressConfirm, tid } from "./nav";
import { startSponsor, virtualAuthenticator } from "./passkey-setup";

const RUN = process.env.E2E_PRICES;
const TWELVE_HOURS = 43_200;
const server = new rpc.Server("https://soroban-testnet.stellar.org", { timeout: 15_000 });

/** An entry of a contract's storage, read without the app. */
async function stored(contractId: string, name: string): Promise<unknown> {
  const { val } = await server.getContractData(contractId, xdr.ScVal.scvLedgerKeyContractInstance());
  const value = val.type === "contractData" ? val.contractData.val : null;
  if (value?.type !== "scvContractInstance") throw new Error("not a contract");
  const found = (value.instance.storage ?? []).find(({ key }) => String(scValToNative(key)) === name);
  return found && scValToNative(found.val);
}

/** How old each source's reading is, in seconds. */
async function ages(): Promise<number[]> {
  const now = Number((await server.getLatestLedger()).closeTime);
  const readings = await Promise.all(deployment.testOracles.map(({ contractId }) => stored(contractId, "Last")));
  return readings.map((reading) => now - Number((reading as { timestamp: bigint }).timestamp));
}

/** Whether the price contract gives a price to take dollars at. */
async function hasPrice(): Promise<boolean> {
  const nobody = new Account(StrKey.encodeEd25519PublicKey(new Uint8Array(32)), "0");
  const transaction = new TransactionBuilder(nobody, { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(new Contract(deployment.price.contractId).call("mint_price"))
    .setTimebounds(0, 0)
    .build();
  return rpc.Api.isSimulationSuccess(await server.simulateTransaction(transaction));
}

const report = () => stored(deployment.price.contractId, "Nav") as Promise<{ nav: bigint; timestamp: bigint }>;

/** The status of each answer the page gets from the route. */
function answers(page: Page): number[] {
  const seen: number[] = [];
  page.on("response", (response) => {
    if (response.url().endsWith("/api/prices")) seen.push(response.status());
  });
  return seen;
}

test.describe("prices nobody refreshed for over twelve hours", () => {
  test.use({ locale: "es-AR" });

  test("the visitor's arrival refreshes them, and the visitor gets dollars", async ({ page, baseURL }) => {
    test.skip(RUN !== "on", "needs pnpm prices:rehearse run");
    const copy = COPY.es;
    const before = await ages();
    const old = await report();
    console.log(`readings at the start: ${before.join(", ")} s old; official value ${old.nav} of ${old.timestamp}`);
    for (const age of before) expect(age).toBeGreaterThan(TWELVE_HOURS);
    expect(await hasPrice()).toBe(false);
    const sponsor = await startSponsor(baseURL!);
    await virtualAuthenticator(page);
    const seen = answers(page);

    const started = Date.now();
    await page.goto("/");
    await expect(tid(page, "prices-updating")).toHaveText(copy.prices.updating);
    await page.screenshot({ path: "test-results/prices-updating.png" });
    // Nothing else waits for it.
    await expect(tid(page, "enter-start")).toBeVisible();
    await expect(tid(page, "prices-updating")).toHaveCount(0, { timeout: 60_000 });
    console.log(`prices updated in ${Math.round((Date.now() - started) / 1000)} s, answered ${seen.join(", ")}`);
    expect(seen).toEqual([200]);
    for (const age of await ages()) expect(age).toBeLessThan(180);
    expect(await hasPrice()).toBe(true);
    const now = await report();
    console.log(`official value now ${now.nav} of ${now.timestamp}`);

    await tid(page, "enter-start").click();
    await tid(page, "enter-own").locator("summary").click();
    await tid(page, "enter-passkey").click();
    await tid(page, "get-bonds").click({ timeout: 120_000 });
    await tid(page, "deposit-submit").click({ timeout: 120_000 });
    await pressConfirm(page, "get", { timeout: 120_000 });
    await expect(page).toHaveURL(/\/receipt\/[0-9a-f]{64}$/, { timeout: 120_000 });
    const hash = page.url().split("/").pop()!;
    expect(await succeededOnTestnet(hash)).toBe(true);
    expect(await sourceOf(hash)).toBe(sponsor.address);
    const account = await page.evaluate(
      (key) => (JSON.parse(window.localStorage.getItem(key)!) as { contractId: string }).contractId,
      `potosi.testnet.passkey.${deployment.vault.contractId}`,
    );
    const held = await chainPtsi(account);
    expect(held).toBeGreaterThan(0n);
    expect((await chainPosition(account)).debt).toBe(held);
    console.log(`${account} holds ${held / SCALE} dollars, tx ${hash}, ${Math.round((Date.now() - started) / 1000)} s after arriving`);
    await sponsor.stop();
  });

  test("without the keys the first screen says so, offers another try and the recorded loan", async ({ page }) => {
    test.skip(RUN !== "off", "needs pnpm prices:rehearse run --no-keys");
    expect(await hasPrice()).toBe(false);
    const seen = answers(page);
    await page.goto("/");
    await expect(tid(page, "prices-late")).toContainText(COPY.es.prices.failed);
    await expect(tid(page, "prices-recorded")).toHaveAttribute("href", RECORDED_LOAN_PATH);
    await page.screenshot({ path: "test-results/prices-late.png" });
    await tid(page, "prices-retry").click();
    await expect(async () => expect(seen).toEqual([503, 503])).toPass();
    await expect(tid(page, "prices-late")).toBeVisible();
    await tid(page, "enter-start").click();
    await tid(page, "enter-own").locator("summary").click();
    await expect(tid(page, "enter-passkey")).toBeVisible();
  });
});
