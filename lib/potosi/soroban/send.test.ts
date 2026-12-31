// @vitest-environment node
import { Account, Networks, TransactionBuilder, nativeToScVal, scValToNative, xdr, type SorobanEvent, type Transaction } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Operation } from "../client";
import { PotosiError } from "../errors";
import { SCALE } from "../units";
import { SorobanClient } from "./client";
import { TESTNET_DEPLOYMENT } from "./deployment";
import { decodeTransfer } from "./events";
import { SorobanNetwork, type Invocation } from "./network";
import type { AccountSigner } from "./signer";
import { SessionStore, memoryStore } from "./store";

const ME = "GC47VXJ6XZOCHK2Z25FGZNMZS52CQZDOAHO6O4AZMGGNRT76XDGOB2Z2";
const { payee: SHOP, ptsi, vault, bond, price, desk } = TESTNET_DEPLOYMENT;
const units = (whole: number) => BigInt(whole) * SCALE;
const sending = (to: string, amount: bigint): Operation => ({ kind: "send", user: ME, to, amount });

/** As the deployed PTSI answered on testnet: the amount alone, with both addresses in the topics. */
const transfer = (amount: bigint, contractId = ptsi) => ({ type: "contract", contractId, topics: ["transfer", ME, SHOP], data: amount }) as unknown as SorobanEvent;

const told = (from: string, to: string, value: xdr.ScVal, contractId: string | undefined = ptsi) => ({
  id: `${from}-${to}`,
  contractId,
  topic: [nativeToScVal("transfer", { type: "symbol" }), nativeToScVal(from, { type: "address" }), nativeToScVal(to, { type: "address" })],
  value,
  ledgerClosedAt: "2026-12-30T10:00:00Z",
  txHash: "abc",
});
const i128 = (amount: bigint) => nativeToScVal(amount, { type: "i128" });

let sent: Invocation[];
let events: SorobanEvent[];
let refusal: PotosiError | null;

function clientWith(signer = ME) {
  const network = new SorobanNetwork({ rpcUrl: "https://rpc.test" });
  vi.spyOn(network, "view").mockImplementation(async (contract, method) => {
    if (method === "balance") return contract === ptsi ? units(300) : units(5);
    if (method === "position") return { collateral: units(1_000), debt: units(300), state: 0 };
    if (method === "mint_price") return SCALE;
    throw new Error(`unexpected ${method}`);
  });
  const signing: AccountSigner = {
    address: ME,
    dryRun: async () => {
      if (refusal !== null) throw refusal;
      return events;
    },
    send: async (invocation, beforeSending) => {
      if (refusal !== null) throw refusal;
      beforeSending?.(events);
      sent.push(invocation);
      return { hash: "abc", time: 1_800_000_000, events };
    },
  };
  const session = new SessionStore(memoryStore(), vault);
  return { network, client: new SorobanClient(network, session, signer, undefined, (address) => (address === ME ? signing : null)) };
}

beforeEach(() => {
  sent = [];
  events = [transfer(units(25))];
  refusal = null;
});
afterEach(() => vi.unstubAllGlobals());

describe("sending dollars on testnet", () => {
  it("is the token's own transfer, and moves nothing but the balance", async () => {
    const { client } = clientWith();
    const receipt = await client.send(ME, SHOP, units(25));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ contractId: ptsi, method: "transfer" });
    expect(sent[0].args!.map((arg) => scValToNative(arg) as unknown)).toEqual([ME, SHOP, units(25)]);
    expect(sent[0].args!.map(({ type }) => type)).toEqual(["scvAddress", "scvAddress", "scvI128"]);
    expect(receipt).toMatchObject({ operation: sending(SHOP, units(25)), hash: "abc", simulated: false });
    expect(receipt.effects).toMatchObject({ ptsiDelta: -units(25), debtDelta: 0n, bondDelta: 0n, collateralDelta: 0n, priceUsed: null, paidTo: SHOP, paidAmount: units(25) });
    expect(await client.simulate(sending(SHOP, units(25)))).toEqual(receipt.effects);
  });

  it("asks for nothing when it goes to oneself or to a contract of Potosí, or has no amount", async () => {
    const { client, network } = clientWith();
    for (const to of [ME, vault, bond, ptsi, price]) {
      await expect(client.submit(sending(to, 1n))).rejects.toMatchObject({ errorName: "InvalidRecipient" });
      await expect(client.simulate(sending(to, 1n))).rejects.toMatchObject({ errorName: "InvalidRecipient" });
    }
    for (const amount of [0n, -1n]) await expect(client.submit(sending(SHOP, amount))).rejects.toMatchObject({ errorName: "InvalidAmount" });
    await expect(clientWith(SHOP).client.submit(sending(SHOP, 1n))).rejects.toMatchObject({ errorName: "NotAuthorized" });
    expect(network.view).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });

  it("says that the account has too little, in the words for a wallet and not for the vault", async () => {
    // The token's 100 is what the vault answers when it is short of bonds.
    refusal = new PotosiError("VaultShort");
    const { client } = clientWith();
    await expect(client.submit(sending(SHOP, units(301)))).rejects.toMatchObject({ errorName: "InsufficientBalance" });
    await expect(client.simulate(sending(SHOP, units(301)))).rejects.toMatchObject({ errorName: "InsufficientBalance" });
    await expect(client.withdraw(ME, 1n)).rejects.toMatchObject({ errorName: "VaultShort" });
    refusal = new PotosiError("Unconfirmed");
    await expect(client.submit(sending(SHOP, 1n))).rejects.toMatchObject({ errorName: "Unconfirmed" });
  });

  it("leaves the receipt in the list at once, with who received it", async () => {
    const { client, network } = clientWith();
    vi.spyOn(network, "eventRange").mockResolvedValue({ oldest: 1, latest: 500 });
    vi.spyOn(network, "contractEvents").mockResolvedValue({ events: [], oldestTime: 1, latestTime: 2 });
    await client.send(ME, SHOP, units(25));
    expect((await client.activityOf(ME)).items).toMatchObject([{ kind: "send", party: SHOP, amount: units(25), hash: "abc" }]);
  });
});

describe("what an account writes for itself about dollars it sends", () => {
  it("has no place in the call, which takes who sends, who receives and how much", async () => {
    const { client } = clientWith();
    // Whatever is written on the form stays in the browser (lib/potosi/memos.ts): the client is given three things.
    expect(client.send).toHaveLength(3);
    await client.send(ME, SHOP, units(25));
    expect(sent[0].args).toHaveLength(3);
    expect(Object.keys(sending(SHOP, units(25))).sort()).toEqual(["amount", "kind", "to", "user"]);
  });

  it("is not in the transaction either: the one that carries the transfer has no memo", () => {
    const network = new SorobanNetwork({ rpcUrl: "https://rpc.test" });
    const build = (network as unknown as { build: (source: Account, what: Invocation, maxTime: number) => Transaction }).build.bind(network);
    const args = [nativeToScVal(ME, { type: "address" }), nativeToScVal(SHOP, { type: "address" }), i128(units(25))];
    const transaction = build(new Account(ME, "7"), { contractId: ptsi, method: "transfer", args }, 1_800_000_000);
    expect(transaction.memo.type).toBe("none");
    expect(transaction.memo.value).toBeNull();
    // And as it goes over the wire.
    const sentOver = TransactionBuilder.fromXdr(transaction.toXDR(), Networks.TESTNET) as Transaction;
    expect(sentOver.memo.type).toBe("none");
    expect(sentOver.operations).toHaveLength(1);
    expect(sentOver.operations[0].type).toBe("invokeHostFunction");
  });
});

describe("the transfers of the token", () => {
  it("are read with the amount alone, or beside the id of a muxed address", () => {
    const muxed = nativeToScVal({ amount: 7n, to_muxed_id: 3n }, { type: { amount: ["symbol", "i128"], to_muxed_id: ["symbol", "u64"] } });
    expect(decodeTransfer(told(ME, SHOP, i128(5n)))).toMatchObject({ kind: "send", account: ME, party: SHOP, amount: 5n, hash: "abc" });
    expect(decodeTransfer(told(ME, SHOP, muxed))).toMatchObject({ amount: 7n });
    expect(decodeTransfer({ ...told(ME, SHOP, i128(5n)), topic: [nativeToScVal("mint", { type: "symbol" }), nativeToScVal(SHOP, { type: "address" })] })).toBeNull();
  });

  it("are listed for whoever sent and whoever received, and those of the bond are not", async () => {
    const listed = async (user: string) => {
      const { client, network } = clientWith(user);
      vi.spyOn(network, "eventRange").mockResolvedValue({ oldest: 1, latest: 500 });
      const replies = [told(ME, SHOP, i128(units(25))), { ...told(ME, vault, i128(units(9)), bond), id: "2", txHash: "def" }] as never;
      const reading = vi.spyOn(network, "contractEvents").mockResolvedValue({ events: replies, oldestTime: 1, latestTime: 2 });
      const { items } = await client.activityOf(user);
      expect(reading.mock.calls[0].slice(3)).toEqual([user, ptsi]);
      return items;
    };
    expect(await listed(ME)).toMatchObject([{ kind: "send", account: ME, party: SHOP, amount: units(25) }]);
    expect(await listed(SHOP)).toMatchObject([{ kind: "receive", account: SHOP, party: ME, amount: units(25) }]);
  });

  it("are asked for in both directions, in the same request as the vault's events", async () => {
    let asked: { filters: Array<{ contractIds: string[]; topics: string[][] }> } | null = null;
    vi.stubGlobal("fetch", async (_url: unknown, init: { body: string }) => {
      const request = JSON.parse(init.body);
      asked = request.params;
      const result = { events: [], cursor: `${(500n << 32n).toString()}-0`, latestLedger: 500, latestLedgerCloseTime: "2", oldestLedger: 1, oldestLedgerCloseTime: "1" };
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: request.id, result }), { headers: { "content-type": "application/json" } });
    });
    await new SorobanNetwork({ rpcUrl: "https://rpc.test" }).contractEvents([vault, bond, desk!.contractId], 1, 100, ME, ptsi);
    const who = nativeToScVal(ME, { type: "address" }).toXdr("base64");
    const name = nativeToScVal("transfer", { type: "symbol" }).toXdr("base64");
    expect(asked!.filters.map(({ contractIds, topics }) => ({ contractIds, topics }))).toEqual([
      { contractIds: [vault, bond, desk!.contractId], topics: [["*", who, "**"], ["*", "*", who, "**"]] },
      { contractIds: [ptsi], topics: [[name, who, "**"], [name, "*", who, "**"]] },
    ]);
  });
});
