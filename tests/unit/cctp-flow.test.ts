// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  advance,
  Waiting,
  type Attestation,
  type Ports,
  type Signed,
  type Transfer,
  type Waits,
} from "../../scripts/lib/cctp-flow.ts";
import { REAL } from "./cctp-fixtures.ts";

const WAITS: Waits = { pollMs: 0, receiptPolls: 3, attestationPolls: 3 };
const SIGNED_MESSAGE = { status: "complete" as const, message: REAL.message, attestation: REAL.attestation };

const fresh = (): Transfer => ({
  version: 1,
  id: "t",
  createdAt: "2026-12-24T00:00:00.000Z",
  amount: String(REAL.amount),
  maxFee: "0",
  finality: 2000,
  owner: REAL.owner,
  destination: REAL.destination,
  step: "created",
});

/** The two chains and Circle, in memory, with a switch to die at any call. */
function world() {
  const state = {
    saved: undefined as Transfer | undefined,
    allowance: 0n,
    mined: new Map<string, "success" | "reverted">(),
    count: 7,
    signs: { approve: 0, burn: 0 },
    broadcasts: [] as string[],
    burns: new Set<string>(),
    minted: false,
    mints: 0,
    ledger: 100,
    attestation: SIGNED_MESSAGE as Attestation | null,
    reattested: 0,
    revert: "" as "" | "approve" | "burn",
    /** The call that throws `killed`, and whether it dies after doing its work. */
    die: undefined as undefined | { at: string; after: boolean },
  };
  const killable = async <T>(at: string, work: () => T): Promise<T> => {
    const die = state.die?.at === at ? state.die : undefined;
    if (die) state.die = undefined;
    if (die && !die.after) throw new Error("killed");
    const result = work();
    if (die) throw new Error("killed");
    return result;
  };
  const sign = (kind: "approve" | "burn"): Signed => {
    state.signs[kind]++;
    return { hash: `${kind}-${state.signs[kind]}`, raw: `${kind}-${state.signs[kind]}`, nonce: state.count };
  };
  const ports: Ports = {
    evm: {
      allowance: () => killable("allowance", () => state.allowance),
      signApprove: () => killable("signApprove", () => sign("approve")),
      signBurn: () => killable("signBurn", () => sign("burn")),
      broadcast: (raw) =>
        killable(`broadcast-${raw.split("-")[0]}`, () => {
          state.broadcasts.push(raw);
          if (state.mined.has(raw)) throw new Error("already known");
          const kind = raw.split("-")[0];
          const result = state.revert === kind ? "reverted" : "success";
          state.mined.set(raw, result);
          state.count++;
          if (result === "success" && kind === "approve") state.allowance = REAL.amount;
          if (result === "success" && kind === "burn") {
            state.burns.add(raw);
            state.allowance = 0n;
          }
        }),
      receipt: (hash) => killable(`receipt-${hash.split("-")[0]}`, () => state.mined.get(hash) ?? null),
      minedCount: () => killable("minedCount", () => state.count),
    },
    iris: {
      message: () => killable("iris", () => state.attestation),
      reattest: () =>
        killable("reattest", () => {
          state.reattested++;
        }),
    },
    stellar: {
      nonceUsed: () => killable("nonceUsed", () => state.minted),
      ledger: () => killable("ledger", () => state.ledger),
      prepare: () => killable("prepare", () => {}),
      mint: () =>
        killable("mint", () => {
          if (state.minted) throw new Error("nonce already used");
          state.minted = true;
          state.mints++;
          return "mint-1";
        }),
    },
    save: (transfer) => {
      state.saved = structuredClone(transfer);
    },
    log: () => {},
    sleep: async () => {},
  };
  const run = (transfer = state.saved ? structuredClone(state.saved) : fresh()) =>
    advance(transfer, ports, WAITS);
  return { state, ports, run };
}

describe("a transfer", () => {
  it("approves, burns once, waits and mints once", async () => {
    const { state, run } = world();
    expect(await run()).toMatchObject({ step: "done", mintHash: "mint-1" });
    expect(state.signs).toEqual({ approve: 1, burn: 1 });
    expect([state.burns.size, state.mints]).toEqual([1, 1]);
  });

  it("skips the approval when the allowance is already there", async () => {
    const { state, run } = world();
    state.allowance = REAL.amount;
    await run();
    expect(state.signs).toEqual({ approve: 0, burn: 1 });
  });

  it("saves a transaction before sending it", async () => {
    const { state, ports, run } = world();
    const broadcast = ports.evm.broadcast;
    ports.evm.broadcast = async (raw) => {
      const saved = raw.startsWith("approve") ? state.saved?.approve : state.saved?.burn;
      expect(saved?.raw).toBe(raw);
      return broadcast(raw);
    };
    await run();
    expect(state.broadcasts).toEqual(["approve-1", "burn-1"]);
  });

  const interruptions = [
    "allowance",
    "signApprove",
    "broadcast-approve",
    "receipt-approve",
    "signBurn",
    "broadcast-burn",
    "receipt-burn",
    "minedCount",
    "iris",
    "nonceUsed",
    "prepare",
    "mint",
  ].flatMap((at) => [
    { at, after: false },
    { at, after: true },
  ]);

  it.each(interruptions)("resumes after dying at %o without burning twice", async (die) => {
    const { state, run } = world();
    state.die = die;
    // Some deaths are absorbed, as a node's or Circle's failure to answer.
    await run().catch(() => {});
    expect(await run()).toMatchObject({ step: "done" });
    expect([state.burns.size, state.mints]).toEqual([1, 1]);
  });

  it("does nothing when resumed after completion", async () => {
    const { state, run } = world();
    await run();
    const sent = state.broadcasts.length;
    await run();
    await run();
    expect([state.broadcasts.length, state.burns.size, state.mints]).toEqual([sent, 1, 1]);
  });

  it("waits while the attestation is pending, then completes", async () => {
    const { state, run } = world();
    state.attestation = { status: "pending" };
    await expect(run()).rejects.toThrow(Waiting);
    expect(state.saved?.step).toBe("burned");
    state.attestation = null;
    await expect(run()).rejects.toThrow(Waiting);
    state.attestation = SIGNED_MESSAGE;
    expect(await run()).toMatchObject({ step: "done" });
    expect([state.signs.burn, state.mints]).toEqual([1, 1]);
  });

  it("keeps the burn when the mint fails", async () => {
    const { state, ports, run } = world();
    const mint = ports.stellar.mint;
    ports.stellar.mint = async () => {
      throw new Error("no trustline");
    };
    await expect(run()).rejects.toThrow(/burn is safe[\s\S]*no trustline/);
    expect(state.saved).toMatchObject({ step: "attested", note: expect.stringContaining("no trustline") });
    ports.stellar.mint = mint;
    expect(await run()).toMatchObject({ step: "done" });
    expect(state.signs.burn).toBe(1);
  });

  it("takes a mint made by somebody else as done", async () => {
    const { state, run } = world();
    state.minted = true;
    state.attestation = { ...SIGNED_MESSAGE, mintHash: "theirs" };
    expect(await run()).toMatchObject({ step: "done", mintHash: "theirs" });
    expect(state.mints).toBe(0);
  });

  it("does not mint a message that is not this transfer", async () => {
    const { state, run } = world();
    await expect(run({ ...fresh(), amount: "5" })).rejects.toThrow(/does not match/);
    expect(state.mints).toBe(0);
    expect(state.saved?.step).toBe("burned");
  });

  it.each(["approve", "burn"] as const)("stops when the %s reverts", async (kind) => {
    const { state, run } = world();
    state.revert = kind;
    expect(await run()).toMatchObject({ step: "failed" });
    expect([state.burns.size, state.mints]).toEqual([0, 0]);
  });

  it("sends the same signed burn again while it is not in a block", async () => {
    const { state, ports, run } = world();
    const broadcast = ports.evm.broadcast;
    // The node takes the burn and drops it.
    ports.evm.broadcast = async (raw) => {
      if (raw.startsWith("burn")) state.broadcasts.push(raw);
      else await broadcast(raw);
    };
    await expect(run()).rejects.toThrow(Waiting);
    ports.evm.broadcast = broadcast;
    await run();
    expect(state.broadcasts).toEqual(["approve-1", "burn-1", "burn-1"]);
    expect(state.signs.burn).toBe(1);
  });

  it("never signs a second burn when another transaction took the nonce", async () => {
    const { state, run } = world();
    const signed = { hash: "burn-9", raw: "burn-9", nonce: 3 };
    await expect(run({ ...fresh(), step: "burn-signed", burn: signed })).rejects.toThrow(/nonce 3/);
    expect([state.signs.burn, state.broadcasts.length]).toEqual([0, 0]);
  });

  it("asks for a new attestation when the old one expired", async () => {
    const { state, ports, run } = world();
    // The body starts at byte 148; its expiry ledger is the 32 bytes at 196.
    const bytes = Buffer.from(REAL.message.slice(2), "hex");
    bytes.writeUInt32BE(50, 148 + 196 + 28);
    const burn = { hash: "burn-1", raw: "burn-1", nonce: 7 };
    const expired = { ...fresh(), step: "attested" as const, burn, message: `0x${bytes.toString("hex")}`, attestation: "0x01" };
    state.attestation = { status: "pending" };
    await expect(run(expired)).rejects.toThrow(Waiting);
    expect([state.reattested, state.mints, state.saved?.step]).toEqual([1, 0, "burned"]);
    state.attestation = SIGNED_MESSAGE;
    ports.stellar.ledger = async () => 40;
    expect(await run()).toMatchObject({ step: "done" });
  });
});
