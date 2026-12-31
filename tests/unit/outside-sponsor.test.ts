// @vitest-environment node
// Written by dexalien for the outside review of 30 December 2026 (github.com/aleregex/potosi/issues/1).
// The cases that start with "ours:" were added when the findings were fixed.
import { Address, Keypair, StrKey, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it, vi } from "vitest";
import potosi from "../../deployments/testnet.json";
import type { Chain } from "../../services/sponsor/chain.ts";
import { readConfig } from "../../services/sponsor/config.ts";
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

/**
 * What stayed open after the second round: calls that are valid. Anybody can have passkey accounts
 * of their own, so one sender could fill the minute of the origin and use up the day for everybody.
 * The blocks above keep the limits of their time; here they are the ones the sponsor starts with.
 */
describe("outside review: sponsor, valid calls that one address sends for its own accounts", () => {
  const SENDER = "10.0.0.1";
  const VISITOR_AT = "192.0.2.1";
  const VISITOR = contract(9);
  /** One of the sender's own passkey accounts: they cost nothing to make. */
  const own = (i: number) => StrKey.encodeContract(new Uint8Array(32).fill(0).map((_, at) => (at === 0 ? 200 : at === 1 ? i >> 8 : at === 2 ? i & 255 : 0)));

  /** The sponsor as it starts with these settings, where every account is a passkey account and every call is signed. */
  function sponsored({ env = {}, sending = async () => {} }: { env?: Record<string, string>; sending?: () => Promise<void> } = {}) {
    let now = 0;
    const paid = vi.fn();
    const { limits } = readConfig({ POTOSI_SPONSOR_SECRET: Keypair.random().secret(), ...env });
    const send: Chain["send"] = async (_func, _auth, _account, passed) => {
      passed();
      await sending();
      paid();
      return { hash: "aa", validUntil: 1 };
    };
    const handle = sponsorHandler({ allows: () => true, meter: new Meter(limits, () => now), chain: { wasmHashOf: async () => ACCOUNT_WASM, send } });
    const ask = async (account: string, address: string | undefined) => {
      const { status, body } = await handle({ method: "POST", path: "/", origin: "https://app.test", address, body: (async function* () { yield new TextEncoder().encode(JSON.stringify(call("deposit", account, xdr.ScVal.scvU32(1)))); })() });
      return { status, error: (body as { error?: string }).error };
    };
    return { ask, paid, limits, minute: () => void (now += 60_000) };
  }

  it("ours: a visitor is served in the same minute in which one other address sent all it could, each call for another account of its own", async () => {
    const { ask, paid } = sponsored();
    const statuses = [];
    for (let i = 0; i < 40; i += 1) statuses.push((await ask(own(i), SENDER)).status);
    const served = statuses.filter((status) => status === 200).length;
    expect(served).toBeGreaterThan(0);
    expect(statuses.slice(served)).toEqual(Array(40 - served).fill(429));
    expect(await ask(VISITOR, VISITOR_AT)).toMatchObject({ status: 200 });
    expect(paid).toHaveBeenCalledTimes(served + 1);
  });

  it("ours: so is one when those calls come all at once", async () => {
    const { ask } = sponsored();
    await Promise.all(Array.from({ length: 40 }, (_, i) => ask(own(i), SENDER)));
    expect(await ask(VISITOR, VISITOR_AT)).toMatchObject({ status: 200 });
  });

  it("ours: one address with accounts enough cannot use up the day: a visitor is served after it took all it could, minute after minute", async () => {
    const { ask, paid, limits, minute } = sponsored();
    let account = 0;
    // Three hours of it, with a new account for every call, so that no account's own day is in the way.
    for (let passed = 0; passed < 180; passed += 1) {
      for (let i = 0; i < 25; i += 1) await ask(own(account++), SENDER);
      minute();
    }
    const taken = paid.mock.calls.length;
    expect(taken).toBeGreaterThan(0);
    expect(taken).toBeLessThan(limits.dailyTotal / 2);
    expect(await ask(VISITOR, VISITOR_AT)).toMatchObject({ status: 200 });
    expect(paid).toHaveBeenCalledTimes(taken + 1);
  });

  it("ours: the answer says that it was the limit of the sender's address, for the minute and for the day", async () => {
    const { ask, minute } = sponsored();
    let account = 0;
    const refusals = new Set<string>();
    for (let passed = 0; passed < 180; passed += 1) {
      for (let i = 0; i < 25; i += 1) {
        const { status, error } = await ask(own(account++), SENDER);
        if (status === 429) refusals.add(error!);
      }
      minute();
    }
    const words = [...refusals];
    expect(words.find((text) => /network address/.test(text) && /minute/.test(text))).toBeDefined();
    expect(words.find((text) => /network address/.test(text) && /today/.test(text))).toBeDefined();
    // Nothing that names the sponsor's own day: it was never reached.
    expect(words.filter((text) => /sponsor has paid all/.test(text))).toEqual([]);
  });

  it("ours: the numbers: ten of the origin's sixty calls of a minute, and sixty of the five hundred of a day", async () => {
    const { ask, paid, limits, minute } = sponsored();
    expect(limits).toMatchObject({ paidPerMinute: 10, originPerMinute: 60, dailyPerAddress: 60, dailyTotal: 500 });
    for (let passed = 0; passed < 10; passed += 1) {
      const statuses = [];
      for (let i = 0; i < 20; i += 1) statuses.push((await ask(own(passed * 20 + i), SENDER)).status);
      expect(statuses).toEqual(passed < 6 ? [...Array<number>(10).fill(200), ...Array<number>(10).fill(429)] : Array<number>(20).fill(429));
      minute();
    }
    expect(paid).toHaveBeenCalledTimes(60);
  });

  it("ours: the origin's minute still holds for everybody together, and it takes six addresses to fill it", async () => {
    const { ask } = sponsored();
    for (let sender = 0; sender < 6; sender += 1) for (let i = 0; i < 10; i += 1) expect((await ask(own(sender * 10 + i), `10.0.0.${sender}`)).status).toBe(200);
    expect(await ask(VISITOR, VISITOR_AT)).toMatchObject({ status: 429, error: "Too many requests in a minute. Wait a moment and try again." });
  });

  it("ours: with no address to tell callers apart nobody has a part of their own, and the shared limits are the only ones", async () => {
    const { ask, paid } = sponsored();
    const statuses = [];
    for (let i = 0; i < 30; i += 1) statuses.push((await ask(own(i), undefined)).status);
    // Twenty readable requests a minute, which all of them share, as before.
    expect(statuses).toEqual([...Array<number>(20).fill(200), ...Array<number>(10).fill(429)]);
    expect(paid).toHaveBeenCalledTimes(20);
  });

  it("ours: a call that passes and that the network does not take gives the address its call of the day back", async () => {
    let down = true;
    const { ask, paid } = sponsored({ env: { POTOSI_SPONSOR_DAILY_PER_ADDRESS: "1" }, sending: async () => { if (down) throw new Refusal(503, "The network did not take the transaction."); } });
    expect((await ask(own(1), SENDER)).status).toBe(503);
    down = false;
    expect((await ask(own(2), SENDER)).status).toBe(200);
    // The one of the day is used now, whichever account asks from there, and only there.
    expect(await ask(own(3), SENDER)).toMatchObject({ status: 429, error: expect.stringMatching(/network address.*today/) });
    expect((await ask(VISITOR, VISITOR_AT)).status).toBe(200);
    expect(paid).toHaveBeenCalledTimes(2);
  });
});
