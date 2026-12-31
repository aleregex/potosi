// @vitest-environment node
/** The sponsor's transactions when the network does not say whether it took one. */
import { Address, Keypair, SorobanDataBuilder, StrKey, xdr } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import potosi from "../../deployments/testnet.json";
import { SponsorClient } from "../../lib/potosi/soroban/passkey/sponsor";
import { NOT_FOUND, recorded, stubNetwork } from "../../lib/potosi/soroban/testing";
import { testnetChain, type Chain } from "./chain.ts";
import { sponsorHandler } from "./handler.ts";
import { Meter } from "./limits.ts";
import { Refusal } from "./refusal.ts";
import { ACCOUNT_WASM } from "./rules.ts";

const ACCOUNT = StrKey.encodeContract(new Uint8Array(32).fill(7));
const args = new xdr.InvokeContractArgs({ contractAddress: new Address(potosi.vault.contractId).toScAddress(), functionName: "deposit", args: [new Address(ACCOUNT).toScVal()] });
const func = xdr.HostFunction.hostFunctionTypeInvokeContract(args);
const auth = new xdr.SorobanAuthorizationEntry({
  credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
    new xdr.SorobanAddressCredentials({ address: new Address(ACCOUNT).toScAddress(), nonce: 1n, signatureExpirationLedger: 100, signature: xdr.ScVal.scvVoid() }),
  ),
  rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(args), subInvocations: [] }),
});

let stub: ReturnType<typeof stubNetwork>;
let chain: Chain;
/** How many of the next sendings get no answer. */
let dropped: number;

beforeEach(() => {
  vi.useFakeTimers();
  stub = stubNetwork();
  stub.transaction = [NOT_FOUND];
  // The recording names the contracts of an earlier release, which the sponsor takes for strangers.
  stub.simulation = { ...recorded.simulations.deposit, transactionData: new SorobanDataBuilder().build().toXdr("base64") };
  dropped = 1;
  vi.stubGlobal("fetch", async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const answer = await stub.fetch(input, init);
    if (stub.calls.at(-1) === "sendTransaction" && dropped > 0) {
      dropped -= 1;
      throw new TypeError("fetch failed");
    }
    return answer;
  });
  chain = testnetChain("https://rpc.test", Keypair.random(), 10n ** 12n);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const sendings = () => stub.calls.filter((name) => name === "sendTransaction").length;

it("no answer to the sending is told as sent, with the hash to look it up by", async () => {
  const handle = sponsorHandler({ allows: () => true, meter: new Meter({ dailyPerAccount: 1, dailyTotal: 1, perMinute: 20 }), chain: { ...chain, wasmHashOf: async () => ACCOUNT_WASM } });
  const request = { func: func.toXdr("base64"), auth: [auth.toXdr("base64")] };
  const pending = handle({ method: "POST", path: "/", origin: "https://app.test", address: "192.0.2.1", body: (async function* () { yield new TextEncoder().encode(JSON.stringify(request)); })() });
  await vi.advanceTimersByTimeAsync(2_000);
  // At once: a host stops a request that takes a minute, and then the hash would be lost.
  const reply = await Promise.race([pending, Promise.resolve(null)]);
  expect(reply).toMatchObject({ status: 200, body: { success: true, hash: expect.stringMatching(/^[0-9a-f]{64}$/) as string, validUntil: expect.any(Number) as number } });

  // What the browser makes of it: a transaction to look for, and no error that says that nothing was sent.
  const { hash, validUntil } = reply!.body as { hash: string; validUntil: number };
  vi.stubGlobal("fetch", async () => Response.json(reply!.body, { status: reply!.status }));
  await expect(new SponsorClient("https://sponsor.test").submit(request.func, request.auth)).resolves.toEqual({ hash, validUntil });
});

it("the next transaction waits until that one is found", async () => {
  void chain.send(func, [auth], ACCOUNT, () => {}).catch(() => {});
  const next = chain.send(func, [auth], ACCOUNT, () => {});
  await vi.advanceTimersByTimeAsync(10_000);
  expect(sendings()).toBe(1);
  stub.transaction = [recorded.transactions.deposit];
  await vi.advanceTimersByTimeAsync(5_000);
  expect(sendings()).toBe(2);
  await expect(next).resolves.toMatchObject({ hash: expect.any(String) as string });
});

it("or until it can no longer be applied", async () => {
  void chain.send(func, [auth], ACCOUNT, () => {}).catch(() => {});
  void chain.send(func, [auth], ACCOUNT, () => {}).catch(() => {});
  await vi.advanceTimersByTimeAsync(50_000);
  expect(sendings()).toBe(1);
  await vi.advanceTimersByTimeAsync(20_000);
  expect(sendings()).toBe(2);
});

it("a transaction that the network refused is still told as not sent", async () => {
  dropped = 0;
  stub.send = { status: "TRY_AGAIN_LATER", hash: "", latestLedger: 1, latestLedgerCloseTime: 1 };
  await expect(chain.send(func, [auth], ACCOUNT, () => {})).rejects.toMatchObject({ status: 503 });
});

it("a call that the simulation refuses is not sent, does not count as passed and does not wait in line", async () => {
  void chain.send(func, [auth], ACCOUNT, () => {}).catch(() => {});
  await vi.advanceTimersByTimeAsync(100);
  expect(sendings()).toBe(1);
  // The first one is still looked for, which keeps the line busy.
  stub.simulation = { error: "HostError: Error(Auth, InvalidAction)" };
  const passed = vi.fn();
  const refused = expect(chain.send(func, [auth], ACCOUNT, passed)).rejects.toMatchObject({ status: 422, contractError: "HostError: Error(Auth, InvalidAction)" });
  await vi.advanceTimersByTimeAsync(100);
  await refused;
  expect(passed).not.toHaveBeenCalled();
  expect(sendings()).toBe(1);
});

it("a call that passed and is over a limit is not sent", async () => {
  const send = chain.send(func, [auth], ACCOUNT, () => {
    throw new Refusal(429, "Too many requests in a minute.");
  });
  const refused = expect(send).rejects.toMatchObject({ status: 429 });
  await vi.advanceTimersByTimeAsync(5_000);
  await refused;
  expect(sendings()).toBe(0);
});

it("a call that stopped being valid while it waited is not sent, and counted once", async () => {
  void chain.send(func, [auth], ACCOUNT, () => {}).catch(() => {});
  const passed = vi.fn();
  const refused = expect(chain.send(func, [auth], ACCOUNT, passed)).rejects.toMatchObject({ status: 422 });
  await vi.advanceTimersByTimeAsync(100);
  expect(passed).toHaveBeenCalledTimes(1);
  stub.simulation = { error: "HostError: Error(Contract, #4)" };
  stub.transaction = [recorded.transactions.deposit];
  await vi.advanceTimersByTimeAsync(5_000);
  await refused;
  expect(passed).toHaveBeenCalledTimes(1);
  expect(sendings()).toBe(1);
});
