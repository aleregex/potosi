// @vitest-environment node
// Written by dexalien for the outside review of 30 December 2026 (github.com/aleregex/potosi/issues/1).
// The cases that start with "ours:" were added when the findings were fixed.
import { Address, StrKey, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it, vi } from "vitest";
import potosi from "../../deployments/testnet.json";
import { sponsorHandler } from "../../services/sponsor/handler.ts";
import { Meter } from "../../services/sponsor/limits.ts";
import { ACCOUNT_WASM } from "../../services/sponsor/rules.ts";

const VAULT = potosi.vault.contractId;
const contract = (fill: number) => StrKey.encodeContract(new Uint8Array(32).fill(fill));
function call(method: string, account: string) {
  const args = new xdr.InvokeContractArgs({ contractAddress: new Address(VAULT).toScAddress(), functionName: method, args: [new Address(account).toScVal()] });
  const entry = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(new xdr.SorobanAddressCredentials({ address: new Address(account).toScAddress(), nonce: 1n, signatureExpirationLedger: 100, signature: xdr.ScVal.scvVoid() })),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(args), subInvocations: [] }),
  });
  return { func: xdr.HostFunction.hostFunctionTypeInvokeContract(args).toXdr("base64"), auth: [entry.toXdr("base64")] };
}

/** The sponsor with its documented limits, where only `real` runs the passkey account's code. */
function sponsor(real: string) {
  const wasmHashOf = vi.fn(async (id: string) => (id === real ? ACCOUNT_WASM : null));
  const handle = sponsorHandler({
    allows: () => true,
    meter: new Meter({ dailyPerAccount: 40, dailyTotal: 500, perMinute: 20 }),
    chain: { wasmHashOf, send: async () => ({ hash: "aa", validUntil: 1 }) } as never,
  });
  const ask = (account: string, address: string | undefined) =>
    handle({ method: "POST", path: "/", origin: "https://app.test", address, body: (async function* () { yield new TextEncoder().encode(JSON.stringify(call("deposit", account))); })() });
  return { ask, wasmHashOf };
}

describe("outside review: sponsor", () => {
  it("a visitor is served after 20 unsigned requests from 20 other addresses", async () => {
    const real = contract(7);
    const { ask } = sponsor(real);
    const junk = [];
    for (let i = 0; i < 20; i += 1) junk.push((await ask(contract(100 + i), `10.0.0.${i}`)).status);
    expect(new Set(junk)).toEqual(new Set([422]));
    expect(await ask(real, "192.0.2.1")).toMatchObject({ status: 200 });
  });

  it("ours: one address that names accounts that are not passkeys is stopped, looked up 20 times at most, and stops nobody else", async () => {
    const real = contract(7);
    const { ask, wasmHashOf } = sponsor(real);
    const junk = [];
    for (let i = 0; i < 30; i += 1) junk.push((await ask(contract(100 + i), "10.0.0.1")).status);
    expect(junk).toEqual([...Array<number>(20).fill(422), ...Array<number>(10).fill(429)]);
    expect(wasmHashOf).toHaveBeenCalledTimes(20);
    expect((await ask(real, "192.0.2.1")).status).toBe(200);
  });

  it("ours: requests of passkey accounts still count against the origin, and a full origin costs no more lookups", async () => {
    const real = contract(7);
    const { ask, wasmHashOf } = sponsor(real);
    for (let i = 0; i < 20; i += 1) expect((await ask(real, `10.0.0.${i}`)).status).toBe(200);
    expect((await ask(real, "192.0.2.1")).status).toBe(429);
    expect(wasmHashOf).toHaveBeenCalledTimes(20);
  });
});
