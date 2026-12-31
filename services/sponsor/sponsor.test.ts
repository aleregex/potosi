// @vitest-environment node
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Address, Keypair, Networks, StrKey, hash, xdr } from "@stellar/stellar-sdk";
import { DEFAULT_DEPLOYER_SEED } from "../../node_modules/smart-account-kit/dist/constants.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import passkey from "../../deployments/passkey-testnet.json";
import potosi from "../../deployments/testnet.json";
import type { Chain } from "./chain.ts";
import { readConfig } from "./config.ts";
import { Meter } from "./limits.ts";
import { Refusal } from "./refusal.ts";
import { ACCOUNT_WASM, checkRequest, deskCalls } from "./rules.ts";
import { sponsorServer } from "./server.ts";

const ORIGIN = "https://app.test";
const ACCOUNT = StrKey.encodeContract(new Uint8Array(32).fill(7));
const ELSEWHERE = StrKey.encodeContract(new Uint8Array(32).fill(9));
const VAULT = potosi.vault.contractId;

const bytes = (length: number, fill: number) => Buffer.alloc(length, fill);

function invoke(contractId: string, method: string) {
  return new xdr.InvokeContractArgs({
    contractAddress: new Address(contractId).toScAddress(),
    functionName: method,
    args: [new Address(ACCOUNT).toScVal()],
  });
}

function invocation(fn: xdr.SorobanAuthorizedFunction, subInvocations: xdr.SorobanAuthorizedInvocation[] = []) {
  return new xdr.SorobanAuthorizedInvocation({ function: fn, subInvocations });
}

const contractFn = (contractId: string, method: string) =>
  xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(invoke(contractId, method));

function signedBy(address: string, root: xdr.SorobanAuthorizedInvocation) {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(address).toScAddress(),
        nonce: 1n,
        signatureExpirationLedger: 100,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: root,
  });
}

interface CallParts {
  contractId?: string;
  method?: string;
  account?: string;
  root?: xdr.SorobanAuthorizedInvocation;
  auth?: xdr.SorobanAuthorizationEntry[];
}

function call({ contractId = VAULT, method = "deposit", account = ACCOUNT, root, auth }: CallParts = {}) {
  const tree = root ?? invocation(contractFn(contractId, method), [invocation(contractFn(potosi.bond.contractId, "transfer"))]);
  return {
    func: xdr.HostFunction.hostFunctionTypeInvokeContract(invoke(contractId, method)).toXdr("base64"),
    auth: (auth ?? [signedBy(account, tree)]).map((entry) => entry.toXdr("base64")),
  };
}

const CREDENTIAL = bytes(20, 3);

interface DeployParts {
  wasm?: string;
  salt?: Uint8Array;
  verifier?: string;
  deployer?: string;
}

function deploy({ wasm = ACCOUNT_WASM, salt = hash(CREDENTIAL), verifier = passkey.webauthnVerifier, deployer = passkey.kitDeployer }: DeployParts = {}) {
  const signer = xdr.ScVal.scvVec([
    xdr.ScVal.scvSymbol("External"),
    new Address(verifier).toScVal(),
    xdr.ScVal.scvBytes(Buffer.concat([bytes(65, 4), CREDENTIAL])),
  ]);
  const create = new xdr.CreateContractArgsV2({
    contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
      new xdr.ContractIdPreimageFromAddress({ address: new Address(deployer).toScAddress(), salt }),
    ),
    executable: xdr.ContractExecutable.contractExecutableWasm(Buffer.from(wasm, "hex")),
    constructorArgs: [xdr.ScVal.scvVec([signer]), xdr.ScVal.scvMap([])],
  });
  const root = invocation(xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeCreateContractV2HostFn(create));
  return {
    func: xdr.HostFunction.hostFunctionTypeCreateContractV2(create).toXdr("base64"),
    auth: [signedBy(deployer, root).toXdr("base64")],
  };
}

function refusal(body: unknown): string {
  try {
    checkRequest(body);
  } catch (error) {
    expect(error).toBeInstanceOf(Refusal);
    return (error as Refusal).message;
  }
  return "accepted";
}

describe("the desk that sells test bonds", () => {
  it("adds the two calls of a visitor, and nothing while no desk is recorded", () => {
    expect(deskCalls(undefined)).toEqual({});
    expect(deskCalls({ contractId: "DESK", usdc: { contractId: "USDC" } })).toEqual({ DESK: ["buy"], USDC: ["faucet"] });
  });
});

describe("what is paid for", () => {
  it("is a call of the vault by one account", () => {
    expect(checkRequest(call())).toMatchObject({ kind: "call", account: ACCOUNT, label: "deposit" });
  });

  it("includes the bond's faucet and PTSI transfers", () => {
    for (const [contractId, method] of [
      [potosi.bond.contractId, "faucet"],
      [potosi.ptsi.contractId, "transfer"],
    ]) {
      expect(refusal(call({ contractId, method, root: invocation(contractFn(contractId, method)) }))).toBe("accepted");
    }
  });

  it("is not another contract, nor an administrator's function", () => {
    expect(refusal(call({ contractId: ELSEWHERE }))).toBe("This is not a Potosí contract.");
    expect(refusal(call({ method: "pause" }))).toBe("The sponsor does not pay for this function.");
    expect(refusal(call({ contractId: potosi.bond.contractId, method: "clawback" }))).toBe("The sponsor does not pay for this function.");
  });

  it("is not an authorization for something else, or one that reaches outside", () => {
    expect(refusal(call({ root: invocation(contractFn(VAULT, "mint")) }))).toBe("The authorization is not for this call.");
    const outside = invocation(contractFn(VAULT, "deposit"), [invocation(contractFn(ELSEWHERE, "transfer"))]);
    expect(refusal(call({ root: outside }))).toBe("The authorization reaches outside Potosí.");
  });

  it("needs exactly one signature, of a contract account, never the payer's", () => {
    expect(refusal(call({ auth: [] }))).toBe("Exactly one authorization is expected.");
    expect(refusal(call({ account: Keypair.random().publicKey() }))).toBe("Only passkey accounts are sponsored.");
    const source = new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
      rootInvocation: invocation(contractFn(VAULT, "deposit")),
    });
    expect(refusal(call({ auth: [source] }))).toBe("The authorization has to be signed by the account itself.");
  });

  it("is the deployment of a passkey account at the address of its passkey", () => {
    const asked = checkRequest(deploy());
    expect(asked).toMatchObject({ kind: "deploy", label: "create account" });
    expect(StrKey.isValidContract(asked.account)).toBe(true);
  });

  it("is not any other deployment", () => {
    expect(refusal(deploy({ wasm: "11".repeat(32) }))).toBe("This is not the account contract Potosí uses.");
    expect(refusal(deploy({ salt: bytes(32, 1) }))).toBe("The account address does not belong to this passkey.");
    expect(refusal(deploy({ verifier: ELSEWHERE }))).toBe("A new account needs exactly one passkey signer.");
    expect(refusal(deploy({ deployer: Keypair.random().publicKey() }))).toBe("This is not a passkey account deployment.");
  });

  it("uses the kit's own deployer", () => {
    const seed = hash(new TextEncoder().encode(DEFAULT_DEPLOYER_SEED));
    expect(Keypair.fromRawEd25519Seed(seed).publicKey()).toBe(passkey.kitDeployer);
  });

  it("is not something it cannot read", () => {
    for (const body of [null, 4, {}, { func: "AAAA" }, { xdr: "AAAA" }, { func: "not xdr", auth: [] }, { ...call(), more: 1 }]) {
      expect(refusal(body)).toMatch(/not readable|Send \{ func, auth \}/);
    }
  });
});

describe("limits", () => {
  const limits = { dailyPerAccount: 2, dailyTotal: 3, perMinute: 2 };
  let now = 0;
  beforeEach(() => {
    now = 1_000;
  });

  it("stops one account at its daily allowance, until the next day", () => {
    const meter = new Meter(limits, () => now);
    meter.reserve("a");
    meter.reserve("a");
    expect(() => meter.reserve("a")).toThrow("This account has used all");
    now += 86_400_000;
    expect(() => meter.reserve("a")).not.toThrow();
  });

  it("stops everybody at the total, and gives back what was not sent", () => {
    const meter = new Meter(limits, () => now);
    meter.reserve("a");
    meter.reserve("b");
    const release = meter.reserve("c");
    expect(() => meter.reserve("d")).toThrow("paid all it will today");
    release();
    expect(() => meter.reserve("d")).not.toThrow();
  });

  it("gives an address its call of the day back with the account's, and forgets both the next day", () => {
    const meter = new Meter({ ...limits, dailyPerAddress: 1 }, () => now);
    const release = meter.reserve("a", "10.0.0.1");
    expect(() => meter.reserve("b", "10.0.0.1")).toThrow("This network address has used all");
    expect(() => meter.reserve("b", "10.0.0.2")).not.toThrow();
    // Whoever has no address has no day of their own.
    expect(() => meter.reserve("c")).not.toThrow();
    release();
    expect(() => meter.reserve("a", "10.0.0.1")).not.toThrow();
    now += 86_400_000;
    expect(() => meter.reserve("b", "10.0.0.1")).not.toThrow();
  });

  it("stops a burst from one caller for a minute", () => {
    const meter = new Meter(limits, () => now);
    meter.request("origin", "one");
    meter.request("origin", "two");
    expect(() => meter.request("origin", "three")).toThrow("Too many requests");
    now += 60_000;
    expect(() => meter.request("origin", "three")).not.toThrow();
  });
});

describe("settings", () => {
  const secret = Keypair.random().secret();

  it("gives one address a part of what everybody shares, and follows the limits that are set", () => {
    expect(readConfig({ POTOSI_SPONSOR_SECRET: secret }).limits).toEqual({ dailyPerAccount: 40, dailyTotal: 500, perMinute: 20, originPerMinute: 60, paidPerMinute: 10, dailyPerAddress: 60 });
    expect(readConfig({ POTOSI_SPONSOR_SECRET: secret, POTOSI_SPONSOR_PER_MINUTE: "7", POTOSI_SPONSOR_DAILY_PER_ACCOUNT: "5" }).limits).toMatchObject({ originPerMinute: 21, paidPerMinute: 4, dailyPerAddress: 8 });
    expect(readConfig({ POTOSI_SPONSOR_SECRET: secret, POTOSI_SPONSOR_ORIGIN_PER_MINUTE: "30", POTOSI_SPONSOR_PAID_PER_MINUTE: "3", POTOSI_SPONSOR_DAILY_PER_ADDRESS: "9" }).limits).toMatchObject({ perMinute: 20, originPerMinute: 30, paidPerMinute: 3, dailyPerAddress: 9 });
    expect(() => readConfig({ POTOSI_SPONSOR_SECRET: secret, POTOSI_SPONSOR_DAILY_PER_ADDRESS: "0" })).toThrow("POTOSI_SPONSOR_DAILY_PER_ADDRESS");
  });

  it("refuses the mainnet passphrase", () => {
    expect(() => readConfig({ POTOSI_SPONSOR_SECRET: secret, POTOSI_SPONSOR_NETWORK_PASSPHRASE: Networks.PUBLIC })).toThrow("testnet only");
    expect(() => readConfig({ POTOSI_SPONSOR_SECRET: secret, POTOSI_SPONSOR_NETWORK_PASSPHRASE: Networks.TESTNET })).not.toThrow();
  });

  it("needs a secret key, and never repeats it", () => {
    expect(() => readConfig({})).toThrow("POTOSI_SPONSOR_SECRET");
    expect(() => readConfig({ POTOSI_SPONSOR_SECRET: "nonsense" })).toThrow("is not a Stellar secret key");
  });

  it("refuses an open list of origins", () => {
    expect(() => readConfig({ POTOSI_SPONSOR_SECRET: secret, POTOSI_SPONSOR_ORIGINS: "*" })).toThrow("*");
  });
});

describe("over HTTP", () => {
  let server: Server;
  let url: string;
  let chain: Chain;

  beforeEach(async () => {
    chain = {
      wasmHashOf: vi.fn(async () => ACCOUNT_WASM),
      send: vi.fn<Chain["send"]>(async (_func, _auth, _account, passed) => (passed(), { hash: "ab".repeat(32), validUntil: 123 })),
    };
    server = sponsorServer({ config: { origins: [ORIGIN], limits: { dailyPerAccount: 1, dailyTotal: 5, perMinute: 6 } }, chain });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    url = `http://localhost:${(server.address() as AddressInfo).port}`;
  });

  afterEach(() => new Promise((resolve) => server.close(resolve)));

  const post = async (body: unknown, origin = ORIGIN) => {
    const response = await fetch(url, { method: "POST", headers: { origin }, body: typeof body === "string" ? body : JSON.stringify(body) });
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  };

  it("sends an accepted call and answers with its hash", async () => {
    expect(await post(call())).toEqual({ status: 200, body: { success: true, hash: "ab".repeat(32), validUntil: 123 } });
  });

  it("does not listen to another origin", async () => {
    expect((await post(call(), "https://other.test")).status).toBe(403);
    expect(chain.send).not.toHaveBeenCalled();
  });

  it("refuses an account that runs other code", async () => {
    chain.wasmHashOf = async () => "00".repeat(32);
    expect(await post(call())).toMatchObject({ status: 422, body: { error: "Only passkey accounts are sponsored." } });
    expect(chain.send).not.toHaveBeenCalled();
  });

  it("refuses over the daily limit, and malformed or huge bodies", async () => {
    await post(call());
    expect((await post(call())).status).toBe(429);
    expect((await post("{")).status).toBe(400);
    expect((await post("x".repeat(60_000))).status).toBe(413);
  });

  it("refuses a burst", async () => {
    for (let i = 0; i < 6; i += 1) await post("{");
    expect((await post(call())).status).toBe(429);
  });

  it("passes on what a contract said, and does not count it", async () => {
    chain.send = vi.fn(async () => Promise.reject(new Refusal(422, "The network would refuse this call.", "Error(Contract, #4)")));
    expect(await post(call())).toMatchObject({ status: 422, body: { contractError: "Error(Contract, #4)" } });
    expect((await post(call())).status).toBe(422);
  });
});
