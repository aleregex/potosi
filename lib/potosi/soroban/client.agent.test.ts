// @vitest-environment node
import { Networks, TransactionBuilder, scValToNative } from "@stellar/stellar-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Backend } from "../backend";
import type { Operation } from "../client";
import { PotosiError } from "../errors";
import { SCALE } from "../units";
import { testnetBackend } from "./backend";
import { TESTNET_DEPLOYMENT } from "./deployment";
import { NOT_FOUND, fastOptions, recorded, stubNetwork } from "./testing";

vi.mock("./deployment", async (original) => {
  const actual = await original<typeof import("./deployment")>();
  // The recording names the contracts and the oracles of its day, whatever is deployed now, and they had one price for everything.
  const { default: recording } = await import("./recorded.fixture.json");
  const { vault, bond } = recording.agentAndFreeze;
  return { ...actual, TESTNET_DEPLOYMENT: { ...actual.TESTNET_DEPLOYMENT, vault, bond, oracles: recording.oracles, marketPrices: false } };
});

const run = recorded.agentAndFreeze;
const HUNDRED = 100n * SCALE;
const limits = { maxPerOp: HUNDRED, maxPerDay: 150n * SCALE, expiresAt: run.limits.expiresAt };

let network: ReturnType<typeof stubNetwork>;
let backend: Backend;
/** The calls that were dry run, as the contract would receive them. */
let calls: Array<{ method: string; args: unknown[] }>;

beforeEach(() => {
  network = stubNetwork();
  calls = [];
  vi.stubGlobal("fetch", (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as { method?: string; params?: { transaction: string } }) : null;
    if (body?.method === "simulateTransaction") {
      const transaction = TransactionBuilder.fromXdr(body.params!.transaction, Networks.TESTNET);
      const operation = "operations" in transaction ? transaction.operations[0] : null;
      if (operation?.type === "invokeHostFunction" && operation.func.type === "hostFunctionTypeInvokeContract") {
        const call = operation.func.value;
        calls.push({ method: call.functionName.toString(), args: call.args.map((arg) => scValToNative(arg)) });
      }
    }
    return network.fetch(input, init);
  });
  backend = testnetBackend(fastOptions());
});

/** A tab with an account, and the stub set to answer with the recording of one call. */
async function tab(name: "set_agent" | "approve" | "agent_topup" | "agent_repay" | "sync_freeze" | "revoke_agent") {
  const address = await backend.enter(1_000n * SCALE);
  network.calls.length = 0;
  calls.length = 0;
  network.simulation = run.simulations[name];
  network.transaction = [NOT_FOUND, run.transactions[name]];
  return { address, client: backend.client(address) };
}

const sends = () => network.calls.filter((call) => call === "sendTransaction").length;

async function rejection(promise: Promise<unknown>): Promise<string> {
  const error: unknown = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(PotosiError);
  return (error as PotosiError).errorName;
}

const nothing = { bondDelta: 0n, ptsiDelta: 0n, collateralDelta: 0n, debtDelta: 0n };

describe("the user's side of the agent permission", () => {
  it("sends the limits as the contract's struct", async () => {
    const { address, client } = await tab("set_agent");
    const receipt = await client.setAgent(address, run.agent, limits);
    expect(receipt).toMatchObject({ signer: address, simulated: false, effects: { subject: address, ...nothing } });
    expect(calls[0]).toEqual({
      method: "set_agent",
      args: [address, run.agent, { max_per_op: HUNDRED, max_per_day: 150n * SCALE, expires_at: BigInt(limits.expiresAt) }],
    });
    expect(sends()).toBe(1);
  });

  it("revokes, also when there was nothing to revoke", async () => {
    const { address, client } = await tab("revoke_agent");
    await expect(client.revokeAgent(address)).resolves.toMatchObject({ effects: nothing });
    network.simulation = run.simulations.sync_freeze; // no event at all
    network.transaction = [run.transactions.sync_freeze];
    await expect(client.revokeAgent(address)).resolves.toMatchObject({ effects: nothing });
  });

  it("approves the vault at the bond, turning the expiry into a last ledger", async () => {
    const { address, client } = await tab("approve");
    const { now } = await client.price();
    calls.length = 0;
    await client.approveTopups(address, 2n * HUNDRED, now + 86_400);
    // 86,400 seconds at about 5 seconds per ledger.
    expect(calls[0]).toEqual({ method: "approve", args: [address, run.vault, 2n * HUNDRED, network.ledger + 17_280] });
  });

  it("takes the allowance back with zero, and refuses a past expiry before sending", async () => {
    const { address, client } = await tab("approve");
    await client.simulate({ kind: "approve_topups", user: address, amount: 0n, expiresAt: 0 });
    expect(calls[0].args[3]).toBe(0);
    expect(network.calls).not.toContain("getHealth");
    expect(await rejection(client.approveTopups(address, HUNDRED, 1))).toBe("InvalidAmount");
    expect(await rejection(client.approveTopups(address, -1n, 1))).toBe("InvalidAmount");
    expect(sends()).toBe(0);
  });
});

describe("the agent's side", () => {
  it.each([
    ["agent_topup", { ...nothing, bondDelta: -HUNDRED, collateralDelta: HUNDRED }],
    ["agent_repay", { ...nothing, ptsiDelta: -HUNDRED, debtDelta: -HUNDRED }],
  ] as const)("%s is signed by the agent and is about the user", async (kind, moved) => {
    const { address, client } = await tab(kind);
    const operation: Operation = { kind, agent: address, user: run.user, amount: HUNDRED };
    const receipt = await client.submit(operation);
    expect(receipt).toMatchObject({ signer: address, effects: { subject: run.user, ...moved } });
    expect(calls[0]).toEqual({ method: kind, args: [address, run.user, HUNDRED] });
  });

  it("says that a top-up lacks the allowance, and sends nothing", async () => {
    const { address, client } = await tab("agent_topup");
    network.simulation = run.simulations.noAllowance;
    expect(await rejection(client.agentTopup(address, run.user, HUNDRED))).toBe("InsufficientAllowance");
    expect(sends()).toBe(0);
  });

  it("cannot be signed by anybody but the agent", async () => {
    const { client } = await tab("agent_repay");
    expect(await rejection(client.agentRepay(run.agent, run.user, 1n))).toBe("NotAuthorized");
    expect(await rejection(client.setAgent(run.user, run.agent, limits))).toBe("NotAuthorized");
    expect(network.calls).toEqual([]);
  });
});

describe("sync_freeze", () => {
  it("can be sent for anybody, and finds nothing to book", async () => {
    const { client } = await tab("sync_freeze");
    const receipt = await client.syncFreeze(TESTNET_DEPLOYMENT.payee);
    expect(receipt.effects).toMatchObject({ subject: TESTNET_DEPLOYMENT.payee, ...nothing });
    expect(sends()).toBe(1);
  });

  it("reports the loss the vault booked, although the dry run saw none", async () => {
    const { client } = await tab("sync_freeze");
    network.transaction = [NOT_FOUND, run.transactions.loss_booked];
    const receipt = await client.syncFreeze(run.user);
    expect(receipt.effects).toMatchObject({ ...nothing, collateralDelta: -50n * SCALE });
  });
});
