// @vitest-environment node
import { describe, expect, it } from "vitest";
import { decide } from "@/lib/potosi/keeper";
import {
  demoFailures,
  logLine,
  parseKeeperArgs,
  readViews,
  shareBps,
  shortError,
  type CheckRecord,
  type DemoFindings,
  type Views,
} from "@/scripts/lib/keeper";

const USER = `G${"A".repeat(55)}`;
const AGENT = `G${"B".repeat(55)}`;
const ONE = 10_000_000n;
/** Some second of a day in December 2026. */
const NOW = 1_798_118_864;
const TODAY = Math.floor(NOW / 86_400);

/** What the CLI prints: i128 as text, smaller integers as numbers. */
function views(changes: Partial<Views> = {}): Views {
  const text = (amount: bigint) => `${amount * ONE}`;
  return {
    grant: {
      agent: AGENT,
      limits: { max_per_op: text(200n), max_per_day: text(400n), expires_at: NOW + 3_600 },
      topups: { day: TODAY, used: text(150n) },
      repayments: { day: TODAY - 1, used: text(150n) },
    },
    position: { collateral: text(1_000n), debt: text(873n), state: 0 },
    health: { bonds_expected: "0", bonds_held: "0", shortfall: "0", frozen: false },
    bonds: text(300n),
    allowance: text(500n),
    ptsi: text(873n),
    mintPrice: text(1n),
    maxLtvBps: 9000,
    lastReport: { nav: text(1n), timestamp: NOW - 60 },
    stalenessSecs: 60,
    ...changes,
  };
}

describe("parseKeeperArgs", () => {
  const user = ["--user", USER, "--helper", "my-helper"];

  it("reads the demo, a single check and a repeated one", () => {
    expect(parseKeeperArgs(["--", "--demo"])).toEqual({ mode: "demo" });
    expect(parseKeeperArgs(user)).toEqual({ mode: "user", user: USER, helper: "my-helper", every: null });
    expect(parseKeeperArgs([...user, "--once"])).toMatchObject({ every: null });
    expect(parseKeeperArgs([...user, "--every", "60"])).toMatchObject({ every: 60 });
    expect(parseKeeperArgs(["--help"])).toEqual({ mode: "help" });
  });

  it("refuses what is missing, mixed or unknown", () => {
    expect(() => parseKeeperArgs([])).toThrow("--demo");
    expect(() => parseKeeperArgs(["--user", USER])).toThrow("--helper");
    expect(() => parseKeeperArgs(["--demo", "--once"])).toThrow("no other option");
    expect(() => parseKeeperArgs([...user, "--once", "--every", "60"])).toThrow("not both");
    expect(() => parseKeeperArgs([...user, "--every", "0"])).toThrow("--every");
    expect(() => parseKeeperArgs([...user, "--every", "1.5"])).toThrow("--every");
    expect(() => parseKeeperArgs(["--user", "bob", "--helper", "x"])).toThrow("--user");
    expect(() => parseKeeperArgs([...user, "--network", "mainnet"])).toThrow();
  });

  it("does not take a key or a seed phrase for the helper, nor repeat it", () => {
    // Shaped like a secret key, and not one.
    for (const value of [`S${"A".repeat(55)}`, "word ".repeat(24).trim()]) {
      const attempt = () => parseKeeperArgs(["--user", USER, "--helper", value]);
      expect(attempt).toThrow("never a key");
      expect(attempt).not.toThrow(value);
    }
  });
});

describe("readViews", () => {
  it("builds the rule's input, counting only what was used today", () => {
    expect(readViews(views())).toEqual({
      agent: AGENT,
      input: {
        collateral: 1_000n * ONE,
        debt: 873n * ONE,
        price: ONE,
        ltvBps: 9000,
        freeBonds: 300n * ONE,
        allowance: 500n * ONE,
        ptsi: 873n * ONE,
        canAddBonds: true,
        maxPerOp: 200n * ONE,
        leftToAdd: 250n * ONE,
        leftToRepay: 400n * ONE,
        now: NOW,
        expiresAt: NOW + 3_600,
      },
    });
  });

  it("gives the rule what it needs to act", () => {
    const { input } = readViews(views())!;
    expect(decide(input).action?.kind).toBe("topup");
  });

  it("has no input without a grant, and no price when the contract gives none", () => {
    expect(readViews(views({ grant: null }))).toBeNull();
    expect(readViews(views({ mintPrice: null }))!.input.price).toBeNull();
  });

  it("cannot add bonds to a frozen position or a frozen vault", () => {
    const position = { collateral: "0", debt: "0", state: 1 };
    expect(readViews(views({ position }))!.input.canAddBonds).toBe(false);
    const health = { bonds_expected: "0", bonds_held: "0", shortfall: "0", frozen: true };
    expect(readViews(views({ health }))!.input.canAddBonds).toBe(false);
  });

  it("throws on a reading it does not understand rather than guess", () => {
    expect(() => readViews(views({ bonds: null }))).toThrow("bond balance");
    expect(() => readViews(views({ position: { collateral: "1", debt: "1", state: 7 } }))).toThrow("state");
    expect(() => readViews(views({ health: {} }))).toThrow("frozen");
  });
});

describe("shareBps", () => {
  it("rounds up and has no value without a limit", () => {
    expect(shareBps(85n, 100n)).toBe(8_500);
    expect(shareBps(1n, 3n)).toBe(3_334);
    expect(shareBps(1n, 0n)).toBeNull();
  });
});

describe("shortError", () => {
  it("keeps the reason of a long failed call and the function called", () => {
    const message = `stellar contract invoke --id ${"C".repeat(400)} -- allowance --owner x failed:\n❌ error: connection closed`;
    expect(shortError(message)).toBe("❌ error: connection closed (allowance)");
  });

  it("keeps a one-line message as it is", () => {
    expect(shortError("unexpected health.frozen")).toBe("unexpected health.frozen");
  });
});

describe("logLine", () => {
  const record: CheckRecord = {
    time: "2026-12-24T13:00:00.000Z",
    user: USER,
    helper: AGENT,
    input: readViews(views())!.input,
    decision: { action: { kind: "topup", amount: 15n * (ONE / 10n) }, reason: "Because." },
    hash: "ab".repeat(32),
    error: null,
  };

  it("is one line of JSON with amounts as decimal text", () => {
    const line = logLine(record);
    expect(line).not.toContain("\n");
    expect(JSON.parse(line)).toMatchObject({
      time: record.time,
      user: USER,
      helper: AGENT,
      inputs: { collateral: "1000", debt: "873", price: "1", ltvBps: 9000, leftToAdd: "250" },
      decision: "topup",
      amount: "1.5",
      reason: "Because.",
      hash: record.hash,
      error: null,
    });
  });

  it("says so when nothing was read or decided", () => {
    const failed = { ...record, input: null, decision: { action: null, reason: "No." }, hash: null, error: "down" };
    expect(JSON.parse(logLine(failed))).toMatchObject({
      inputs: null,
      decision: "none",
      amount: null,
      hash: null,
      error: "down",
    });
  });
});

describe("demoFailures", () => {
  const topup = (amount: bigint) => ({ action: { kind: "topup" as const, amount }, hash: "h", error: null });
  const idle = { action: null, hash: null, error: null };
  const good: DemoFindings = {
    first: { ...topup(141n), shareAfterBps: 8_501 },
    second: idle,
    capped: { ...topup(10n), cap: 10n },
  };

  it("passes only when the three checks did what they had to", () => {
    expect(demoFailures(good)).toEqual([]);
  });

  it.each<[string, Partial<DemoFindings>]>([
    ["no first action", { first: { ...idle, shareAfterBps: 8_500 } }],
    ["a first action that failed", { first: { ...topup(1n), error: "x", shareAfterBps: 8_500 } }],
    ["a share above 85.01%", { first: { ...topup(1n), shareAfterBps: 8_502 } }],
    ["an unknown share", { first: { ...topup(1n), shareAfterBps: null } }],
    ["a second action", { second: topup(1n) }],
    ["a second check that failed", { second: { ...idle, error: "x" } }],
    ["a capped action below the cap", { capped: { ...topup(9n), cap: 10n } }],
    ["a capped action above the cap", { capped: { ...topup(11n), cap: 10n } }],
    ["a capped action never sent", { capped: { ...topup(10n), hash: null, cap: 10n } }],
  ])("fails on %s", (_, change) => {
    expect(demoFailures({ ...good, ...change })).toHaveLength(1);
  });
});
