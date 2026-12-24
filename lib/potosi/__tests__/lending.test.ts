// @vitest-environment node
import { readFileSync } from "node:fs";
import { scValToNative, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { STELLAR } from "../../../scripts/lib/cctp";
import { CCTP_USDC, RECORDED_TRANSFER } from "../bridge";
import { PotosiError } from "../errors";
import { borrowLimit, checkLending, lendingAccount, lendingChanges, poolRefusal, type LendingHoldings } from "../lending";
import { MockClient } from "../mock/client";
import { MockWorld } from "../mock/world";
import { readPoolConfig, readPoolPositions, readPoolReserve } from "../soroban/codec";
import { TESTNET_DEPLOYMENT, type Deployment } from "../soroban/deployment";
import recording from "../soroban/lending.fixture.json";
import { prepareLending, readLending } from "../soroban/lending";
import type { SorobanNetwork } from "../soroban/network";
import { SCALE } from "../units";

const units = (whole: number) => BigInt(whole) * SCALE;
const reply = (name: keyof typeof recording.views): unknown => scValToNative(xdr.ScVal.fromXdr(recording.views[name], "base64"));

/** The addresses of the day of the recording, whatever is deployed now. */
const PTSI = "CDBAWJLVW4XGDXLWWXHE7QKU643G5NDIY3BO7YHGQONZMRZ3O5HB5T6F";
const USDC = "CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU";
const deployment: Deployment = {
  ...TESTNET_DEPLOYMENT,
  ptsi: PTSI,
  lending: { pool: "CAZLZTMU3TSXGFTNNAH4T3Z3MV2ZKEWYVGG6ESG2OHZHC6WLU4RA54RD", usdc: USDC },
};
/** Ten minutes after the pool's price was written. */
const NOW = Number((reply("oracle.lastprice:ptsi") as { timestamp: bigint }).timestamp) + 600;

const nameOf = (address: unknown) => (address === PTSI ? "ptsi" : "usdc");

/** A network that gives the recorded replies. `refused` is what the dry run of a call would say. */
function replay(options: { now?: number; refused?: string | null; usdcBalance?: Error } = {}): SorobanNetwork {
  return {
    deployment,
    ledgerTime: async () => options.now ?? NOW,
    refusal: async () => options.refused ?? null,
    view: async (contract: string, method: string, args: xdr.ScVal[] = []) => {
      const first = args[0] ? scValToNative(args[0]) : null;
      if (method === "get_reserve") return reply(`pool.get_reserve:${nameOf(first)}`);
      if (method === "lastprice") return reply(`oracle.lastprice:${nameOf((first as string[])[1])}`);
      if (method === "decimals") return reply("oracle.decimals");
      if (method === "get_config") return reply("pool.get_config");
      if (method === "get_positions") return reply("pool.get_positions");
      if (method === "name") return reply("usdc.name");
      if (contract === PTSI) return reply("ptsi.balance");
      if (options.usdcBalance) throw options.usdcBalance;
      return reply("usdc.balance");
    },
  } as unknown as SorobanNetwork;
}

describe("the pool's replies, as testnet gave them", () => {
  it("decodes a reserve, the pool's settings and an account's positions", () => {
    expect(readPoolReserve(reply("pool.get_reserve:ptsi"))).toMatchObject({ index: 0, cFactor: 7_500_000n, maxUtil: 9_000_000n });
    expect(readPoolReserve(reply("pool.get_reserve:usdc"))).toMatchObject({ index: 1, lFactor: 9_000_000n });
    expect(readPoolConfig(reply("pool.get_config"))).toEqual({
      oracle: "CBPPHHZSV5IKVPDT4RBC2RILZEBBW7LS4UCA5CPYW5FWDZN4LJUEIBNQ",
      status: 0,
      minCollateral: SCALE,
    });
    const positions = readPoolPositions(reply("pool.get_positions"));
    expect([positions.collateral(0), positions.collateral(1), positions.liabilities(0)]).toEqual([units(100), 0n, 0n]);
    expect(positions.liabilities(1)).toBeGreaterThan(units(59));
  });

  it("reads an account that supplied 100 PTSI and borrowed 60 USDC", async () => {
    const read = await readLending(replay(), recording.account);
    expect(read).toMatchObject({
      available: true,
      simulated: false,
      lends: true,
      priceAgeSecs: 600,
      totals: { ptsiSupplied: units(300), usdcBorrowed: 600_000_001n },
      account: { ptsiWallet: units(50), usdcWallet: units(60), supplied: units(100), owed: 600_000_001n },
    });
    if (!read.available) return;
    // 100 x 0.75 x 0.90 / 1.00001, less what is owed.
    expect(read.account!.canBorrow).toBe(74_993_149n);
    expect(read.account!.canWithdraw).toBeGreaterThan(units(11));
    expect(read.account!.canWithdraw).toBeLessThan(units(12));
  });

  it("lends nothing once the pool's price is more than a day old", async () => {
    const read = await readLending(replay({ now: NOW + 86_400 }), recording.account);
    expect(read).toMatchObject({ lends: false, account: { canBorrow: 0n } });
  });

  it("shows no wallet where the token refuses the account, and throws when there is no answer", async () => {
    const refused = replay({ usdcBalance: new PotosiError("AmountTooSmall") });
    expect(await readLending(refused, recording.account)).toMatchObject({ account: { usdcWallet: null } });
    await expect(readLending(replay({ usdcBalance: new PotosiError("NetworkUnavailable") }), recording.account)).rejects.toThrow(
      "did not answer",
    );
  });

  it("turns the pool's refusal into its own words", async () => {
    const network = replay({ refused: "HostError: Error(Contract, #1205)" });
    const action = { kind: "borrow" as const, user: recording.account, amount: units(10) };
    await expect(prepareLending(network, recording.account, action)).rejects.toThrow(
      "The pool refused: you would owe more than your supplied PTSI allows. Nothing changed. Its error: InvalidHf, 1205.",
    );
  });

  it("asks for the trustline before a first loan, and builds the pool's submit", async () => {
    const network = replay({ usdcBalance: new PotosiError("AmountTooSmall"), refused: "HostError: Error(Contract, #13)" });
    const action = { kind: "borrow" as const, user: recording.account, amount: units(1) };
    const prepared = await prepareLending(network, recording.account, action);
    expect(prepared.trust).toBe("USDC:GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56");
    expect(prepared.invocation.method).toBe("submit");
    const [from, spender, to, requests] = prepared.invocation.args.map((arg) => scValToNative(arg));
    expect([from, spender, to]).toEqual([recording.account, recording.account, recording.account]);
    expect(requests).toEqual([{ address: USDC, amount: units(1), request_type: 4 }]);
  });

  it("is signed only by the account it is about", async () => {
    const action = { kind: "supply" as const, user: recording.account, amount: units(1) };
    await expect(prepareLending(replay(), "GCIZPJR63O2WD3CJC5QQTHDFD4ZQY4KVBV3DK5MOBXTCOJN6ILJQUKYU", action)).rejects.toThrow(
      "not allowed",
    );
  });
});

const held: LendingHoldings = { ptsiWallet: units(10), usdcWallet: units(5), supplied: units(100), owed: units(6) };
const terms = { cFactor: 7_500_000n, lFactor: 9_000_000n, maxUtil: 9_000_000n, minCollateral: SCALE, ptsiPrice: SCALE, usdcPrice: SCALE };
const totals = { ptsiSupplied: units(200), usdcSupplied: units(500), usdcBorrowed: 0n };

describe("lending rules", () => {
  it("never offers more than the pool's factors or its liquidity allow", () => {
    expect(borrowLimit(units(100), terms.cFactor, terms.lFactor)).toBe(675_000_000n);
    expect(lendingAccount({ ...held, owed: 0n }, terms, totals).canBorrow).toBeLessThan(675_000_000n);
    expect(lendingAccount(held, terms, { ...totals, usdcBorrowed: units(449) }).canBorrow).toBe(units(1));
    // Too little collateral to back any loan at all.
    expect(lendingAccount({ ...held, supplied: SCALE, owed: 0n }, terms, totals).canBorrow).toBe(0n);
    // With a dust of debt the pool's smallest collateral has to stay.
    expect(lendingAccount({ ...held, owed: 4n }, terms, totals).canWithdraw).toBeLessThan(units(99));
    expect(lendingAccount({ ...held, owed: 0n }, terms, totals).canWithdraw).toBe(units(100));
  });

  it("takes no more than is owed or supplied", () => {
    const user = "x";
    expect(lendingChanges({ kind: "repay", user, amount: units(50) }, held).map((change) => change.delta)).toEqual([units(-6), units(-6)]);
    expect(lendingChanges({ kind: "withdraw", user, amount: units(500) }, held)[0].delta).toBe(units(-100));
  });

  it("names the reason before asking the pool", () => {
    const user = "x";
    expect(() => checkLending({ kind: "supply", user, amount: units(11) }, held)).toThrow("Your wallet holds only 10.00 PTSI.");
    expect(() => checkLending({ kind: "repay", user, amount: units(6) }, held)).toThrow("only 5.00 of the pool's USDC");
    expect(() => checkLending({ kind: "repay", user, amount: 1n }, { ...held, owed: 0n })).toThrow("You owe the pool nothing.");
    expect(() => checkLending({ kind: "borrow", user, amount: 0n }, held)).toThrow("greater than zero");
    expect(poolRefusal(9999).message).toBe("The pool refused with its error 9999. Nothing changed.");
  });
});

describe("the simulated pool", () => {
  async function account() {
    const world = new MockWorld();
    world.faucet("me");
    const client = new MockClient(world, "me");
    await client.deposit("me", units(1_000));
    await client.mint("me", units(500));
    const act = (kind: "supply" | "borrow" | "repay" | "withdraw", whole: number) => client.lend({ kind, user: "me", amount: units(whole) });
    const read = async () => {
      const state = await client.lending("me");
      if (!state.available) throw new Error("no pool");
      return state;
    };
    return { world, client, act, read };
  }

  it("supplies, borrows, refuses too much, repays and gives the PTSI back", async () => {
    const { world, act, read, client } = await account();
    await act("supply", 100);
    await act("borrow", 60);
    await expect(act("borrow", 10)).rejects.toThrow("InvalidHf, 1205");
    await expect(act("withdraw", 100)).rejects.toThrow("InvalidHf, 1205");
    expect((await read()).account).toMatchObject({ supplied: units(100), owed: units(60), usdcWallet: units(60), ptsiWallet: units(400) });
    expect((await read()).totals.usdcBorrowed).toBe(units(60));
    await act("repay", 60);
    const done = await act("withdraw", 100);
    expect(done).toMatchObject({ simulated: true, explorerUrl: null });
    expect(done.hash).toMatch(/^sim-/);
    expect(world.balances("me").ptsi).toBe(units(500));
    expect(await client.bridge("me")).toMatchObject({ simulated: true, own: { circle: 0n, lendingPool: 0n } });
  });

  it("changes nothing when it only simulates, and only the owner signs", async () => {
    const { client, read } = await account();
    await client.simulateLending({ kind: "supply", user: "me", amount: units(100) });
    expect((await read()).account!.supplied).toBe(0n);
    await expect(client.as("other").lend({ kind: "supply", user: "me", amount: units(1) })).rejects.toThrow("not allowed");
  });
});

describe("the recorded transfer from another chain", () => {
  it("is the one of the evidence file, in the token the CCTP script uses", () => {
    const evidence = readFileSync("docs/evidence/cctp.txt", "utf8");
    for (const text of [RECORDED_TRANSFER.burnTx, RECORDED_TRANSFER.mintTx, RECORDED_TRANSFER.recipient]) {
      expect(evidence).toContain(text);
    }
    expect(evidence).toContain("received 1.000000 USDC");
    expect(RECORDED_TRANSFER.amount).toBe(SCALE);
    expect(RECORDED_TRANSFER.burnUrl.endsWith(RECORDED_TRANSFER.burnTx)).toBe(true);
    expect(RECORDED_TRANSFER.mintUrl.endsWith(RECORDED_TRANSFER.mintTx)).toBe(true);
    expect(CCTP_USDC).toBe(STELLAR.usdcContract);
    // Three different tokens: the screen says so.
    expect(new Set([CCTP_USDC, TESTNET_DEPLOYMENT.swapUsdc, TESTNET_DEPLOYMENT.lending!.usdc]).size).toBe(3);
  });
});
