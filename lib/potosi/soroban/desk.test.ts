// @vitest-environment node
import { nativeToScVal, type SorobanEvent } from "@stellar/stellar-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import testnet from "../../../deployments/testnet.json";
import { SCALE } from "../units";
import { SorobanClient } from "./client";
import { TESTNET_DEPLOYMENT, recordedDesk, type Deployment } from "./deployment";
import { decodeEvent } from "./events";
import { SorobanNetwork, type Invocation } from "./network";
import type { AccountSigner } from "./signer";
import { SessionStore, memoryStore } from "./store";

const ME = "GC47VXJ6XZOCHK2Z25FGZNMZS52CQZDOAHO6O4AZMGGNRT76XDGOB2Z2";
// Any two contracts will do: nothing here reaches a network.
const DESK = { contractId: testnet.testOracles[0].contractId, usdc: testnet.testOracles[1].contractId };
const VALUE = 10_850_000n;
const units = (whole: number) => BigInt(whole) * SCALE;

const bought = (usdc: bigint, bonds: bigint): SorobanEvent =>
  ({ type: "contract", contractId: DESK.contractId, topics: ["bought", ME], data: { usdc, bonds, price: VALUE } }) as unknown as SorobanEvent;

let sent: Invocation[];
let views: Record<string, unknown>;
let events: { dryRun: SorobanEvent[]; applied: SorobanEvent[] };

function clientWith(desk: Deployment["desk"], signer = ME) {
  const network = new SorobanNetwork({ rpcUrl: "https://rpc.test", deployment: { ...TESTNET_DEPLOYMENT, desk } });
  const view = vi.spyOn(network, "view").mockImplementation(async (contract, method) => {
    const name = method === "balance" ? (contract === DESK.usdc ? "usdc" : "stock") : method;
    return views[name];
  });
  const signing: AccountSigner = {
    address: ME,
    dryRun: async () => events.dryRun,
    send: async (invocation, beforeSending) => {
      beforeSending?.(events.dryRun);
      sent.push(invocation);
      return { hash: "abc", time: 1_800_000_000, events: events.applied };
    },
  };
  const session = new SessionStore(memoryStore(), TESTNET_DEPLOYMENT.vault);
  const client = new SorobanClient(network, session, signer, undefined, (address) => (address === ME ? signing : null));
  return { network, view, client, session };
}

beforeEach(() => {
  sent = [];
  views = { nav_accrued: VALUE, max_ltv_bps: 9_000, stock: units(5_000), usdc: units(1_000) };
  events = { dryRun: [bought(units(100), 921_658_986n)], applied: [bought(units(100), 921_658_900n)] };
});

describe("without a desk in the record", () => {
  it("says that there is none, reads nothing and sends nothing", async () => {
    const { client, view } = clientWith(null);
    expect(client.sellsBonds).toBe(false);
    expect(await client.desk(ME)).toEqual({ available: false });
    await expect(client.buyBonds(ME, SCALE, 0n)).rejects.toMatchObject({ errorName: "NotAvailable" });
    await expect(client.takeTestUsdc(ME, SCALE)).rejects.toMatchObject({ errorName: "NotAvailable" });
    expect(view).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });

  it("takes only a desk for this bond and this price contract", () => {
    const from = { bond: { contractId: "BOND" }, price: { contractId: "PRICE" } };
    const desk = { contractId: "DESK", bond: "BOND", price: "PRICE", usdc: { contractId: "USDC" } };
    expect(recordedDesk(from)).toBeNull();
    expect(recordedDesk({ ...from, desk })).toEqual({ contractId: "DESK", usdc: "USDC" });
    expect(recordedDesk({ ...from, desk: { ...desk, bond: "OLD" } })).toBeNull();
    expect(recordedDesk({ ...from, desk: { ...desk, price: "OLD" } })).toBeNull();
  });
});

describe("the desk on testnet", () => {
  it("is read from the desk, the price contract and the USDC", async () => {
    const { client } = clientWith(DESK);
    expect(client.sellsBonds).toBe(true);
    expect(await client.desk(ME)).toEqual({ available: true, contract: DESK.contractId, simulated: false, price: VALUE, stock: units(5_000), usdc: units(1_000) });
    views.max_ltv_bps = 0;
    expect(await client.desk(ME)).toMatchObject({ price: null });
  });

  it("buys with the least that is accepted, and tells what the contract says it gave", async () => {
    const { client, session, network } = clientWith(DESK);
    const purchase = await client.buyBonds(ME, units(100), 900_000_000n);
    expect(purchase).toEqual({
      buyer: ME,
      usdc: units(100),
      bonds: 921_658_900n,
      time: 1_800_000_000,
      hash: "abc",
      simulated: false,
      explorerUrl: "https://stellar.expert/explorer/testnet/tx/abc",
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ contractId: DESK.contractId, method: "buy" });
    expect(sent[0].args.slice(1)).toEqual([units(100), 900_000_000n].map((amount) => nativeToScVal(amount, { type: "i128" })));

    // The receipt finds it before the network lists its event, and only for its buyer.
    expect(session.purchases()).toEqual([purchase]);
    vi.spyOn(network, "eventRange").mockResolvedValue({ oldest: 1, latest: 500 });
    const reading = vi.spyOn(network, "contractEvents").mockResolvedValue({ events: [], oldestTime: 1, latestTime: 2 });
    expect((await client.activityOf(ME)).items).toMatchObject([{ kind: "buy", amount: 921_658_900n, other: units(100), hash: "abc" }]);
    expect(reading.mock.calls[0][0]).toEqual([TESTNET_DEPLOYMENT.vault, TESTNET_DEPLOYMENT.bond, DESK.contractId]);
    session.clearHistory();
    expect(session.purchases()).toEqual([]);
  });

  it("sends nothing when the answer cannot be read, or for somebody else", async () => {
    events.dryRun = [];
    const { client } = clientWith(DESK);
    await expect(client.buyBonds(ME, SCALE, 0n)).rejects.toThrow();
    const other = clientWith(DESK, "somebody else").client;
    await expect(other.buyBonds(ME, SCALE, 0n)).rejects.toMatchObject({ errorName: "NotAuthorized" });
    await expect(other.takeTestUsdc(ME, SCALE)).rejects.toMatchObject({ errorName: "NotAuthorized" });
    expect(sent).toEqual([]);
  });

  it("asks the faucet of the USDC only for what is missing", async () => {
    const { client } = clientWith(DESK);
    await client.takeTestUsdc(ME, units(1_000));
    expect(sent).toEqual([]);
    await client.takeTestUsdc(ME, units(1_500));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ contractId: DESK.usdc, method: "faucet" });
    expect(sent[0].args[1]).toEqual(nativeToScVal(units(500), { type: "i128" }));
  });

  it("reads a purchase back from its event", () => {
    const event = {
      id: "1",
      topic: [nativeToScVal("bought", { type: "symbol" }), nativeToScVal(ME, { type: "address" })],
      value: nativeToScVal({ usdc: units(100), bonds: 5n, price: VALUE }, { type: { usdc: ["symbol", "i128"], bonds: ["symbol", "i128"], price: ["symbol", "i128"] } }),
      ledgerClosedAt: "2026-12-28T00:00:00Z",
      txHash: "abc",
    };
    expect(decodeEvent(event)).toMatchObject({ kind: "buy", account: ME, amount: 5n, other: units(100) });
  });
});
