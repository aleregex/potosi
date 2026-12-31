// @vitest-environment node
import { Account, Networks, TransactionBuilder, nativeToScVal, scValToNative, type Transaction } from "@stellar/stellar-sdk";
import { describe, expect, it, vi } from "vitest";
import type { Operation } from "../../lib/potosi/client";
import { SorobanClient } from "../../lib/potosi/soroban/client";
import { TESTNET_DEPLOYMENT } from "../../lib/potosi/soroban/deployment";
import { SorobanNetwork, type Invocation } from "../../lib/potosi/soroban/network";
import type { AccountSigner } from "../../lib/potosi/soroban/signer";
import { SessionStore, memoryStore } from "../../lib/potosi/soroban/store";
import { SCALE } from "../../lib/potosi/units";

const ME = "GC47VXJ6XZOCHK2Z25FGZNMZS52CQZDOAHO6O4AZMGGNRT76XDGOB2Z2";
const { payee: SHOP, ptsi, vault } = TESTNET_DEPLOYMENT;
const AMOUNT = 25n * SCALE;

/**
 * What an account writes for itself about dollars it sends stays in its browser
 * (lib/potosi/memos.ts, tests/unit/memos.test.ts). These are the two places it
 * could have gone to on testnet, and has no room in.
 */
describe("the memo of dollars sent, on testnet", () => {
  it("has no place in the call, which takes who sends, who receives and how much", async () => {
    const sent: Invocation[] = [];
    const network = new SorobanNetwork({ rpcUrl: "https://rpc.test" });
    vi.spyOn(network, "view").mockImplementation(async (contract, method) => {
      if (method === "balance") return contract === ptsi ? 300n * SCALE : 5n * SCALE;
      if (method === "position") return { collateral: 1_000n * SCALE, debt: 300n * SCALE, state: 0 };
      if (method === "mint_price") return SCALE;
      throw new Error(`unexpected ${method}`);
    });
    const events = [{ type: "contract", contractId: ptsi, topics: ["transfer", ME, SHOP], data: AMOUNT }] as never;
    const signing: AccountSigner = {
      address: ME,
      dryRun: async () => events,
      send: async (invocation, beforeSending) => {
        beforeSending?.(events);
        sent.push(invocation);
        return { hash: "abc", time: 1_800_000_000, events };
      },
    };
    const client = new SorobanClient(network, new SessionStore(memoryStore(), vault), ME, undefined, (address) => (address === ME ? signing : null));
    expect(client.send).toHaveLength(3);
    const receipt = await client.send(ME, SHOP, AMOUNT);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ contractId: ptsi, method: "transfer" });
    expect(sent[0].args!.map((arg) => scValToNative(arg) as unknown)).toEqual([ME, SHOP, AMOUNT]);
    const operation: Operation = receipt.operation;
    expect(Object.keys(operation).sort()).toEqual(["amount", "kind", "to", "user"]);
  });

  it("is not in the transaction either: the one that carries the transfer has no memo", () => {
    const network = new SorobanNetwork({ rpcUrl: "https://rpc.test" });
    // Every call of the app is built here.
    const build = (network as unknown as { build: (source: Account, what: Invocation, maxTime: number) => Transaction }).build.bind(network);
    const args = [nativeToScVal(ME, { type: "address" }), nativeToScVal(SHOP, { type: "address" }), nativeToScVal(AMOUNT, { type: "i128" })];
    const transaction = build(new Account(ME, "7"), { contractId: ptsi, method: "transfer", args }, 1_800_000_000);
    expect(transaction.memo.type).toBe("none");
    expect(transaction.memo.value).toBeNull();
    // And as it goes over the wire.
    const sentOver = TransactionBuilder.fromXdr(transaction.toXDR(), Networks.TESTNET) as Transaction;
    expect(sentOver.memo.type).toBe("none");
    expect(sentOver.operations.map(({ type }) => type)).toEqual(["invokeHostFunction"]);
  });
});
