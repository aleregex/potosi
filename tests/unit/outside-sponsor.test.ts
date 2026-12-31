// @vitest-environment node
// Written by dexalien for the outside review of 30 December 2026 (github.com/aleregex/potosi/issues/1).
// The cases that start with "ours:" were added when the findings were fixed.
import { Address, StrKey, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it, vi } from "vitest";
import potosi from "../../deployments/testnet.json";
import type { Chain } from "../../services/sponsor/chain.ts";
import { sponsorHandler } from "../../services/sponsor/handler.ts";
import { Meter } from "../../services/sponsor/limits.ts";
import { Refusal } from "../../services/sponsor/refusal.ts";
import { ACCOUNT_WASM, ALLOWED_CALLS, checkRequest } from "../../services/sponsor/rules.ts";
import type { Operation } from "../../lib/potosi/client";
import { encodeOperation } from "../../lib/potosi/soroban/codec";
import { TESTNET_DEPLOYMENT } from "../../lib/potosi/soroban/deployment";

const VAULT = potosi.vault.contractId;
const contract = (fill: number) => StrKey.encodeContract(new Uint8Array(32).fill(fill));
function call(method: string, account: string, signature: xdr.ScVal = xdr.ScVal.scvVoid()) {
  const args = new xdr.InvokeContractArgs({ contractAddress: new Address(VAULT).toScAddress(), functionName: method, args: [new Address(account).toScVal()] });
  const entry = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(new xdr.SorobanAddressCredentials({ address: new Address(account).toScAddress(), nonce: 1n, signatureExpirationLedger: 100, signature })),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(args), subInvocations: [] }),
  });
  return { func: xdr.HostFunction.hostFunctionTypeInvokeContract(args).toXdr("base64"), auth: [entry.toXdr("base64")] };
}

const answer = (method: string) => { try { return checkRequest(call(method, contract(7))).label; } catch (e) { return (e as Error).message; } };

/** One of every operation the app can send. A kind that is missing here does not compile. */
const ME = contract(7);
const OTHER = contract(8);
const OPERATIONS: { [Kind in Operation["kind"]]: Extract<Operation, { kind: Kind }> } = {
  deposit: { kind: "deposit", user: ME, amount: 1n },
  mint: { kind: "mint", user: ME, amount: 1n },
  repay: { kind: "repay", user: ME, amount: 1n },
  withdraw: { kind: "withdraw", user: ME, amount: 1n },
  pay: { kind: "pay", user: ME, to: OTHER, amount: 1n },
  send: { kind: "send", user: ME, to: OTHER, amount: 1n },
  sell: { kind: "sell", user: ME, bondAmount: 1n },
  redeem: { kind: "redeem", caller: ME, ptsiAmount: 1n },
  redeem_from: { kind: "redeem_from", caller: ME, ptsiAmount: 1n, target: OTHER },
  exit: { kind: "exit", caller: ME, ptsiAmount: 1n, target: null },
  sync_freeze: { kind: "sync_freeze", user: ME },
  set_agent: { kind: "set_agent", user: ME, agent: OTHER, limits: { maxPerOp: 1n, maxPerDay: 1n, expiresAt: 1 } },
  revoke_agent: { kind: "revoke_agent", user: ME },
  approve_topups: { kind: "approve_topups", user: ME, amount: 1n, expiresAt: 1 },
  agent_topup: { kind: "agent_topup", agent: ME, user: OTHER, amount: 1n },
  agent_repay: { kind: "agent_repay", agent: ME, user: OTHER, amount: 1n },
};
/** Asks for nobody's signature, and the sponsor needs one to know whose call it pays for. */
const UNSIGNED: readonly string[] = ["sync_freeze"];

/** The sponsor with its documented limits, where only `real` runs the passkey account's code. */
function sponsor(real: string) {
  const wasmHashOf = vi.fn(async (id: string) => (id === real ? ACCOUNT_WASM : null));
  const handle = sponsorHandler({
    allows: () => true,
    meter: new Meter({ dailyPerAccount: 40, dailyTotal: 500, perMinute: 20 }),
    chain: { wasmHashOf, send: async (_func, _auth, _account, passed) => (passed(), { hash: "aa", validUntil: 1 }) },
  });
  const ask = (account: string, address: string | undefined) =>
    handle({ method: "POST", path: "/", origin: "https://app.test", address, body: (async function* () { yield new TextEncoder().encode(JSON.stringify(call("deposit", account))); })() });
  return { ask, wasmHashOf };
}

describe("outside review: sponsor", () => {
  it.each(["redeem", "redeem_from", "exit", "settle"])("pays for %s, which leaves the vault", (method) => expect(answer(method)).toBe(method));

  it.each(Object.values(OPERATIONS).map((operation) => [operation.kind, operation] as const))("ours: the list of calls it pays for answers for the app's %s", (kind, operation) => {
    const { contract: name, method, authorizer } = encodeOperation(operation, { spender: VAULT, liveUntilLedger: 1 });
    const paid = ALLOWED_CALLS[TESTNET_DEPLOYMENT[name]].includes(method);
    expect({ paid, signed: authorizer !== null }).toEqual(UNSIGNED.includes(kind) ? { paid: false, signed: false } : { paid: true, signed: true });
  });

  it("ours: it pays for the desk's two calls and the bond's faucet, which the app sends too", () => {
    const { bond, desk } = TESTNET_DEPLOYMENT;
    expect(ALLOWED_CALLS[bond]).toContain("faucet");
    expect(ALLOWED_CALLS[desk!.contractId]).toContain("buy");
    expect(ALLOWED_CALLS[desk!.usdc]).toContain("faucet");
  });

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

/** The second round of the review: the account is real, and only the network can tell that the signature is missing. */
describe("outside review: sponsor, requests that the network refuses", () => {
  const REAL = contract(7);
  const VISITOR = contract(9);
  const LIMITS = { dailyPerAccount: 40, dailyTotal: 500, perMinute: 20 };

  /** The documented limits, and a network that refuses in its simulation whatever is not signed. */
  function sponsored({ limits = LIMITS, sending = async () => {} }: { limits?: typeof LIMITS; sending?: () => Promise<void> } = {}) {
    let now = 0;
    const simulated = vi.fn();
    const paid = vi.fn();
    const send: Chain["send"] = async (_func, [entry], _account, passed) => {
      simulated();
      const { credentials } = entry;
      if (credentials.type !== "sorobanCredentialsAddress" || credentials.address.signature.type === "scvVoid") throw new Refusal(422, "The network would refuse this call.", "Error(Auth, InvalidAction)");
      passed();
      await sending();
      paid();
      return { hash: "aa", validUntil: 1 };
    };
    const handle = sponsorHandler({ allows: () => true, meter: new Meter(limits, () => now), chain: { wasmHashOf: async () => ACCOUNT_WASM, send } });
    const post = (account: string, address: string, signature?: xdr.ScVal) =>
      handle({ method: "POST", path: "/", origin: "https://app.test", address, body: (async function* () { yield new TextEncoder().encode(JSON.stringify(call("deposit", account, signature))); })() }).then(({ status }) => status);
    return {
      unsigned: (account: string, address: string) => post(account, address),
      signed: (account: string, address: string) => post(account, address, xdr.ScVal.scvU32(1)),
      simulated,
      paid,
      minute: () => void (now += 60_000),
    };
  }

  it("a visitor is served after 20 unsigned requests from one other address, all for one passkey account", async () => {
    const { unsigned, signed, paid } = sponsored();
    const junk = [];
    for (let i = 0; i < 20; i += 1) junk.push(await unsigned(REAL, "10.0.0.1"));
    expect(junk).toEqual(Array(20).fill(422));
    expect(await signed(VISITOR, "192.0.2.1")).toBe(200);
    expect(paid).toHaveBeenCalledTimes(1);
  });

  it("ours: so is the owner of the account that the junk names, whoever sends it and however much", async () => {
    const { unsigned, signed, paid } = sponsored();
    for (let i = 0; i < 100; i += 1) expect(await unsigned(REAL, `10.0.0.${i}`)).toBe(422);
    expect(await signed(REAL, "192.0.2.1")).toBe(200);
    expect(paid).toHaveBeenCalledTimes(1);
  });

  it("ours: one address causes 20 simulations a minute at most, and pays nothing with them", async () => {
    const { unsigned, simulated, paid, minute } = sponsored();
    const flood = () => Promise.all(Array.from({ length: 50 }, () => unsigned(REAL, "10.0.0.1")));
    expect((await flood()).filter((status) => status === 429).length).toBeGreaterThanOrEqual(30);
    expect(simulated).toHaveBeenCalledTimes(20);
    minute();
    await flood();
    expect(simulated).toHaveBeenCalledTimes(40);
    expect(paid).not.toHaveBeenCalled();
  });

  it("ours: what passes the simulation is still bounded per origin, also when it all comes at once", async () => {
    const { signed, paid } = sponsored();
    const statuses = await Promise.all(Array.from({ length: 50 }, (_, i) => signed(contract(100 + i), `10.0.0.${i}`)));
    expect(statuses.filter((status) => status === 200)).toHaveLength(20);
    expect(statuses.filter((status) => status === 429)).toHaveLength(30);
    expect(paid).toHaveBeenCalledTimes(20);
  });

  it("ours: one that passes and is not taken by the network counts once against the origin, and not against the day", async () => {
    let down = true;
    const { signed, paid } = sponsored({ limits: { dailyPerAccount: 1, dailyTotal: 2, perMinute: 2 }, sending: async () => { if (down) throw new Refusal(503, "The network did not take the transaction."); } });
    expect(await signed(REAL, "10.0.0.1")).toBe(503);
    down = false;
    expect(await signed(REAL, "10.0.0.2")).toBe(200);
    expect(await signed(VISITOR, "10.0.0.3")).toBe(429);
    expect(paid).toHaveBeenCalledTimes(1);
  });

  it("ours: requests on their way that the network will refuse hold nobody's calls of the day", async () => {
    const { unsigned, signed } = sponsored({ limits: { dailyPerAccount: 1, dailyTotal: 1, perMinute: 20 } });
    const junk = Array.from({ length: 10 }, (_, i) => unsigned(REAL, `10.0.0.${i}`));
    expect(await signed(REAL, "192.0.2.1")).toBe(200);
    expect(await Promise.all(junk)).toEqual(Array(10).fill(422));
  });
});
