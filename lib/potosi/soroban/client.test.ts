// @vitest-environment node
import { nativeToScVal, scValToNative, xdr } from "@stellar/stellar-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Backend } from "../backend";
import type { Operation, PotosiClient } from "../client";
import { PotosiError } from "../errors";
import { SCALE } from "../units";
import { testnetBackend, type TestnetOptions } from "./backend";
import { encodeAddress, encodeAmount, readTotals } from "./codec";
import { TESTNET_DEPLOYMENT } from "./deployment";
import { NOT_FOUND, fastOptions, recorded, stubNetwork } from "./testing";

vi.mock("./deployment", async (original) => {
  const actual = await original<typeof import("./deployment")>();
  // The recording names the vault and the oracles of its day, whatever is deployed now.
  const { default: recording } = await import("./recorded.fixture.json");
  return { ...actual, TESTNET_DEPLOYMENT: { ...actual.TESTNET_DEPLOYMENT, vault: recording.vault, oracles: recording.oracles, marketPrices: false } };
});

const AMOUNT = 20n * SCALE;

let network: ReturnType<typeof stubNetwork>;
let options: TestnetOptions;
let backend: Backend;

beforeEach(() => {
  network = stubNetwork();
  vi.stubGlobal("fetch", network.fetch);
  options = fastOptions();
  backend = testnetBackend(options);
});

const count = (name: string) => network.calls.filter((call) => call === name).length;

async function rejection(promise: Promise<unknown>): Promise<string> {
  const error: unknown = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(PotosiError);
  return (error as PotosiError).errorName;
}

/** Enters with the stub's replies, then clears the record and resets the replies to a deposit. */
async function entered(): Promise<{ address: string; client: PotosiClient; deposit: Operation }> {
  const address = await backend.enter(1_000n * SCALE);
  network.calls.length = 0;
  network.transaction = [NOT_FOUND, recorded.transactions.deposit];
  return { address, client: backend.client(address), deposit: { kind: "deposit", user: address, amount: AMOUNT } };
}

describe("reads", () => {
  it("reads the pool from its pair contract", async () => {
    const { ptsi, market } = TESTNET_DEPLOYMENT;
    network.views.get_reserves = nativeToScVal([5_011_141_815n, 4_991_492_729n], { type: "i128" }).toXdr("base64");
    network.views.token_0 = encodeAddress(ptsi).toXdr("base64");
    network.views.token_1 = encodeAddress(market!.usdc).toXdr("base64");
    expect(await backend.client(null).marketPrice()).toMatchObject({
      available: true,
      ptsiReserve: 5_011_141_815n,
      usdcReserve: 4_991_492_729n,
      price: 9_960_789n,
      pool: market!.pair,
    });
    expect(network.calls).toEqual(["views"]);
  });

  it("says the pool cannot be read when the network gives no answer", async () => {
    network.silent.add("views");
    expect(await rejection(backend.client(null).marketPrice())).toBe("NetworkUnavailable");
  });

  it("assembles the price from the contract's views", async () => {
    const price = await backend.client(null).price();
    expect(price).toMatchObject({
      nav: 10_850_077n,
      navTimestamp: 1_798_088_604,
      now: 1_798_088_604 + 90,
      navAccrued: 10_850_078n,
      oracleMedian: 10_850_077n,
      mintPrice: 10_850_077n,
      mintPriceError: null,
      maxLtvBps: 9000,
    });
    expect(price.oracles.map(({ name, status }) => `${name} ${status}`)).toEqual(["Reflector ok", "RedStone ok", "Chainlink ok"]);
  });

  /** docs/release.md: the contracts of the recording use the official value for both, whatever the market says. */
  it("shows the sale and redemption prices of the contracts that are deployed", async () => {
    const official = 10_850_078n;
    network.views.redeem_price = encodeAmount(10_860_000n).toXdr("base64");
    expect(await backend.client(null).price()).toMatchObject({ sellPrice: official, redeemPrice: official, redeemPriceError: null });
    network.views.mint_price = { error: "HostError: Error(Contract, #6)" };
    expect(await backend.client(null).price()).toMatchObject({ sellPrice: null, redeemPrice: official, redeemPriceError: null });
  });

  it("shows those of the release once the record has its mark", async () => {
    const deployment = TESTNET_DEPLOYMENT as { marketPrices: boolean };
    const before = deployment.marketPrices;
    deployment.marketPrices = true;
    try {
      network.views.redeem_price = encodeAmount(10_860_000n).toXdr("base64");
      expect(await backend.client(null).price()).toMatchObject({ sellPrice: 10_850_077n, redeemPrice: 10_860_000n, redeemPriceError: null });
      network.views.redeem_price = { error: "HostError: Error(Contract, #6)" };
      expect(await backend.client(null).price()).toMatchObject({ redeemPrice: null, redeemPriceError: "PriceDeviation" });
    } finally {
      deployment.marketPrices = before;
    }
  });

  it("reads what an exit charges also when the price sources fail, and finds none in the older contracts", async () => {
    const deployment = TESTNET_DEPLOYMENT as { marketPrices: boolean };
    const before = deployment.marketPrices;
    network.views.exit_price = encodeAmount(10_904_287n).toXdr("base64");
    network.views.redeem_price = encodeAmount(10_860_000n).toXdr("base64");
    const client = backend.client(null);
    expect(await client.exitTerms()).toMatchObject({ price: null, normalPrice: null });
    deployment.marketPrices = true;
    try {
      const terms = await client.exitTerms();
      expect(terms).toMatchObject({ price: 10_904_287n, normalPrice: 10_860_000n, maxExtraBps: 50 });
      expect(terms.reserve).toBe(readTotals(scValToNative(xdr.ScVal.fromXdr(recorded.views.totals, "base64"))).reserve);
      network.views.redeem_price = { error: "HostError: Error(Contract, #7)" };
      network.views.mint_price = { error: "HostError: Error(Contract, #7)" };
      expect(await client.exitTerms()).toMatchObject({ price: 10_904_287n, normalPrice: null });
    } finally {
      deployment.marketPrices = before;
    }
  });

  it("reads a whole screen in a handful of requests", async () => {
    const client = backend.client(recorded.account);
    const all = () =>
      Promise.all([client.price(), client.health(), client.balances(recorded.account), client.position(recorded.account), client.limit(recorded.account), client.withdrawable(recorded.account)]);
    await all();
    network.calls.length = 0;
    await all();
    expect(network.calls).toEqual(["views", "views"]);
  });

  it("reads when a loan was reported over the line, and the wait the vault has", async () => {
    const config = nativeToScVal({ close_delay_secs: 86_400n }, { type: { close_delay_secs: ["symbol", "u64"] } });
    network.views.config = config.toXdr("base64");
    network.views.over_limit_since = nativeToScVal(1_767_000_000n, { type: "u64" }).toXdr("base64");
    const client = backend.client(null);
    expect(await client.closeClock(recorded.account)).toEqual({ since: 1_767_000_000, delaySecs: 86_400 });
    network.views.over_limit_since = xdr.ScVal.scvVoid().toXdr("base64");
    expect(await client.closeClock(recorded.account)).toEqual({ since: null, delaySecs: 86_400 });
  });

  it("applies the limit rule to the values on chain", async () => {
    const limit = await backend.client(null).limit(recorded.account);
    // floor(999 bonds x 1.0850077 x 90%)
    expect(limit.maxDebt).toBe((9_990_000_000n * 10_850_077n * 9000n) / (SCALE * 10_000n));
    expect(limit.available).toBe(limit.maxDebt - 1_039_171_628n);
    expect(limit.overLimit).toBe(false);
  });

  it("keeps for the debt the bonds it needs at the price on chain", async () => {
    const most = await backend.client(null).withdrawable(recorded.account);
    const allowed = (kept: bigint) => (kept * 10_850_077n * 9000n) / (SCALE * 10_000n);
    expect(allowed(9_990_000_000n - most)).toBeGreaterThanOrEqual(1_039_171_628n);
    expect(allowed(9_990_000_000n - most - 1n)).toBeLessThan(1_039_171_628n);
  });

  it("keeps the reason when there is no mint price, and drops an oracle that fails", async () => {
    network.views.mint_price = { error: "HostError: Error(Contract, #6)" };
    network.views["lastprice:RedStone"] = { error: "HostError: Error(WasmVm, InvalidAction)" };
    const price = await backend.client(null).price();
    expect(price).toMatchObject({ mintPrice: null, mintPriceError: "PriceDeviation" });
    expect(price.oracles[1]).toMatchObject({ name: "RedStone", price: null, status: "failed" });
  });

  it("retries once and then says the network did not answer", async () => {
    network.silent.add("views");
    expect(await rejection(backend.client(null).health())).toBe("NetworkUnavailable");
    expect(count("views")).toBe(2);
    network.silent.clear();
    await expect(backend.client(null).health()).resolves.toMatchObject({ frozen: false });
  });
});

describe("the test account", () => {
  it("is funded, given bonds and remembered by the tab", async () => {
    const address = await backend.enter(1_000n * SCALE);
    expect(address).toMatch(/^G[A-Z2-7]{55}$/);
    expect(count("friendbot")).toBe(1);
    expect(count("sendTransaction")).toBe(1);
    expect(testnetBackend(options).restore()).toBe(address);
    // Entering again gives the same account and sends nothing.
    expect(await testnetBackend(options).enter()).toBe(address);
    expect(count("sendTransaction")).toBe(1);
  });

  it("tells its steps while it creates the account", async () => {
    const steps: string[] = [];
    await backend.enter(0n, (step) => steps.push(step));
    expect(steps).toEqual(["creating", "confirming"]);
  });

  it("two clicks create one account", async () => {
    const [first, second] = await Promise.all([backend.enter(), backend.enter()]);
    expect(second).toBe(first);
    expect(count("friendbot")).toBe(1);
  });

  it("says that Friendbot is down, and finishes the same account later", async () => {
    network.friendbot = () => new Response("", { status: 503 });
    network.horizon = () => new Response("", { status: 404 });
    const failure = await backend.enter().catch((error: unknown) => error as PotosiError);
    expect(failure).toMatchObject({ errorName: "NetworkUnavailable", message: expect.stringContaining("Friendbot") as string });
    expect(backend.restore()).toBeNull();
    expect(count("sendTransaction")).toBe(0);

    network.friendbot = () => new Response("{}");
    const address = await backend.enter();
    expect(backend.restore()).toBe(address);
  });

  it("can start with nothing, and asks the faucet only when told to", async () => {
    network.views["balance:bond"] = encodeAmount(0n).toXdr("base64");
    const address = await backend.enter(0n);
    expect(backend.restore()).toBe(address);
    expect(count("sendTransaction")).toBe(0);
    let changes = 0;
    backend.subscribe(() => (changes += 1));
    await backend.takeTestBonds(address, 1_000n * SCALE);
    expect(count("sendTransaction")).toBe(1);
    expect(changes).toBe(1);
    // The bonds arrived although the answer was lost: another try sends nothing.
    network.views["balance:bond"] = encodeAmount(1_000n * SCALE).toXdr("base64");
    await backend.takeTestBonds(address, 1_000n * SCALE);
    expect(count("sendTransaction")).toBe(1);
  });

  it("gives no bonds to an account that nothing here signs for", async () => {
    expect(await rejection(backend.takeTestBonds(recorded.account, 1n))).toBe("NotAuthorized");
  });

  it("is forgotten on reset", async () => {
    await backend.enter();
    expect(backend.reset().restore()).toBeNull();
  });
});

describe("submit", () => {
  it("returns the receipt of a confirmed transaction and keeps it", async () => {
    const { address, client, deposit } = await entered();
    let changes = 0;
    backend.subscribe(() => (changes += 1));
    const receipt = await client.submit(deposit);
    expect(receipt).toMatchObject({
      operation: deposit,
      signer: address,
      simulated: false,
      time: Number(recorded.transactions.deposit.createdAt),
      effects: { subject: address, bondDelta: -AMOUNT, collateralDelta: AMOUNT, debtDelta: 0n },
    });
    expect(receipt.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(receipt.explorerUrl).toBe(`https://stellar.expert/explorer/testnet/tx/${receipt.hash}`);
    expect(changes).toBe(1);
    // Also after a reload, with its amounts intact.
    expect(await testnetBackend(options).client(address).history()).toEqual([receipt]);
  });

  it("a rejected dry run is never sent", async () => {
    const { address, client } = await entered();
    network.simulation = recorded.simulations.aboveLimit;
    expect(await rejection(client.mint(address, 10n ** 12n))).toBe("AboveLimit");
    expect(await rejection(client.simulate({ kind: "mint", user: address, amount: 10n ** 12n }))).toBe("AboveLimit");
    expect(count("sendTransaction")).toBe(0);
    expect(await client.history()).toEqual([]);
  });

  it("a transaction that fails after being sent carries the contract's code and leaves no receipt", async () => {
    const { address, client } = await entered();
    network.simulation = recorded.simulations.repay;
    network.transaction = [NOT_FOUND, recorded.transactions.failed];
    expect(await rejection(client.repay(address, 6n * SCALE))).toBe("RepayExceedsDebt");
    expect(count("sendTransaction")).toBe(1);
    expect(await client.history()).toEqual([]);
  });

  it("a second submit while one is in flight is refused, and only one is sent", async () => {
    const { client, deposit } = await entered();
    const [first, second] = await Promise.allSettled([client.submit(deposit), client.submit(deposit)]);
    expect(first.status).toBe("fulfilled");
    expect(second).toMatchObject({ status: "rejected", reason: { errorName: "AlreadySending" } });
    expect(count("sendTransaction")).toBe(1);
    // Once it is over the account can send again.
    network.transaction = [recorded.transactions.deposit];
    await expect(client.submit(deposit)).resolves.toMatchObject({ simulated: false });
  });

  it("never claims success when no confirmation comes", async () => {
    const { client, deposit } = await entered();
    network.silent.add("getTransaction");
    const failure = await client.submit(deposit).catch((error: unknown) => error as PotosiError);
    expect(failure).toMatchObject({ errorName: "Unconfirmed", message: expect.stringContaining("/tx/") as string });
    expect(await client.history()).toEqual([]);
  });

  it("knows a transaction is dead once its time is over", async () => {
    const { client, deposit } = await entered();
    network.transaction = [{ ...NOT_FOUND, latestLedgerCloseTime: "9999999999" }];
    expect(await rejection(client.submit(deposit))).toBe("NetworkUnavailable");
  });

  it("no answer to the sending is settled by looking for the transaction", async () => {
    const { client, deposit } = await entered();
    network.silent.add("sendTransaction");
    await expect(client.submit(deposit)).resolves.toMatchObject({ simulated: false });
    expect(count("sendTransaction")).toBe(1);
  });

  it("a network that refuses the transaction says so", async () => {
    const { client, deposit } = await entered();
    network.send = { status: "ERROR", hash: "", latestLedger: 1, latestLedgerCloseTime: 1 };
    expect(await rejection(client.submit(deposit))).toBe("TransactionRejected");
  });

  it("does not read from a node that has not seen the last transaction", async () => {
    const { address, client, deposit } = await entered();
    await client.submit(deposit);
    network.calls.length = 0;
    network.behind = 2;
    await client.position(address);
    expect(count("views")).toBe(3);
  });

  it("only signs for its own account, and sends nothing for the rest", async () => {
    const { client } = await entered();
    const theirs: Operation = { kind: "withdraw", user: TESTNET_DEPLOYMENT.payee, amount: 1n };
    expect(await rejection(client.submit(theirs))).toBe("NotAuthorized");
    expect(await rejection(client.simulate(theirs))).toBe("NotAuthorized");
    expect(await rejection(client.as(TESTNET_DEPLOYMENT.payee).submit(theirs))).toBe("NotAuthorized");
    expect(network.calls).toEqual([]);
  });

  it("a call that needs somebody else's signature is not sent", async () => {
    const { client, deposit } = await entered();
    network.simulation = recorded.simulations.notMine;
    expect(await rejection(client.submit(deposit))).toBe("NotAuthorized");
    expect(count("sendTransaction")).toBe(0);
  });

});
