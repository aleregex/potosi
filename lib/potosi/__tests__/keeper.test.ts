import { describe, expect, it } from "vitest";
import { TARGET_BPS, TRIGGER_BPS, allowanceFor, decide, leftToday, type KeeperInput } from "../keeper";
import { DAY } from "../params";
import { maxDebt } from "../pricing";
import { BPS, SCALE, formatAmount, mulDivFloor } from "../units";

const units = (whole: number) => BigInt(whole) * SCALE;

const PRICE = SCALE; // one dollar per bond
const LTV = 9_000;
const COLLATERAL = units(1_000);
const LIMIT = maxDebt(COLLATERAL, PRICE, LTV); // 900
const AT_TRIGGER = mulDivFloor(LIMIT, TRIGGER_BPS, BPS); // 855

function input(overrides: Partial<KeeperInput> = {}): KeeperInput {
  return {
    collateral: COLLATERAL,
    debt: units(873), // 97% of the limit
    price: PRICE,
    ltvBps: LTV,
    freeBonds: units(9_000),
    allowance: units(9_000),
    ptsi: units(873),
    canAddBonds: true,
    maxPerOp: units(500),
    leftToAdd: units(500),
    leftToRepay: units(500),
    now: 1_000,
    expiresAt: 2_000,
    ...overrides,
  };
}

/** The share of the limit after an action, checked without rounding. */
function atOrUnderTarget(debt: bigint, collateral: bigint, price = PRICE, ltv = LTV): boolean {
  return debt * BPS <= maxDebt(collateral, price, ltv) * TARGET_BPS;
}

describe("the helper's rule", () => {
  it("does nothing below the trigger", () => {
    const decision = decide(input({ debt: units(800) }));
    expect(decision.action).toBeNull();
    expect(decision.reason).toBe("Debt is 88.89% of the limit. The helper only acts above 95%.");
  });

  it("does nothing exactly at the trigger, and acts one unit above it", () => {
    expect(decide(input({ debt: AT_TRIGGER })).action).toBeNull();
    expect(decide(input({ debt: AT_TRIGGER + 1n })).action?.kind).toBe("topup");
  });

  it("adds just enough bonds to reach the target, rounded up", () => {
    const debt = units(873);
    const { action, reason } = decide(input({ debt }));
    expect(action?.kind).toBe("topup");
    const amount = action!.amount;
    expect(atOrUnderTarget(debt, COLLATERAL + amount)).toBe(true);
    expect(atOrUnderTarget(debt, COLLATERAL + amount - 1n)).toBe(false);
    expect(reason).toBe(`Debt is 97% of the limit; adding ${formatAmount(amount)} bonds brings it to 85%.`);
  });

  it("rounds in the vault's favor at a price that does not divide evenly", () => {
    const price = 10_850_917n;
    const debt = maxDebt(COLLATERAL, price, 8_500) - 1n;
    const { action } = decide(input({ debt, price, ltvBps: 8_500 }));
    const amount = action!.amount;
    expect(atOrUnderTarget(debt, COLLATERAL + amount, price, 8_500)).toBe(true);
    expect(atOrUnderTarget(debt, COLLATERAL + amount - 1n, price, 8_500)).toBe(false);
  });

  it("is capped by the most per action", () => {
    const { action, reason } = decide(input({ maxPerOp: units(10) }));
    expect(action).toEqual({ kind: "topup", amount: units(10) });
    expect(reason).toContain("adding 10.00 bonds, the most per action, brings it to");
  });

  it("is capped by what is left for today", () => {
    const { action, reason } = decide(input({ leftToAdd: units(7) }));
    expect(action).toEqual({ kind: "topup", amount: units(7) });
    expect(reason).toContain("all that is left for today");
  });

  it("is capped by what the vault is allowed to take", () => {
    expect(decide(input({ allowance: units(3) })).action).toEqual({ kind: "topup", amount: units(3) });
  });

  it("pays back when there are no free bonds, rounded up to the target", () => {
    const debt = units(873);
    const { action, reason } = decide(input({ freeBonds: 0n }));
    expect(action).toEqual({ kind: "repay", amount: debt - mulDivFloor(LIMIT, TARGET_BPS, BPS) });
    expect((debt - action!.amount) * BPS <= LIMIT * TARGET_BPS).toBe(true);
    expect(reason).toContain("there are no free bonds, so paying back 108.00 PTSI brings it to 85%.");
  });

  it("pays back while frozen, when bonds cannot be locked", () => {
    expect(decide(input({ canAddBonds: false })).action?.kind).toBe("repay");
  });

  it("pays back when today's limit for adding bonds is used up", () => {
    const { action, reason } = decide(input({ leftToAdd: 0n }));
    expect(action?.kind).toBe("repay");
    expect(reason).toContain("today's limit for adding bonds is used up");
  });

  it("caps paying back by the wallet, the action and the day", () => {
    const none = { freeBonds: 0n };
    expect(decide(input({ ...none, ptsi: units(5) })).action).toEqual({ kind: "repay", amount: units(5) });
    expect(decide(input({ ...none, maxPerOp: units(6) })).action).toEqual({ kind: "repay", amount: units(6) });
    expect(decide(input({ ...none, leftToRepay: units(7) })).action).toEqual({ kind: "repay", amount: units(7) });
  });

  it("says why when neither is possible", () => {
    const { action, reason } = decide(input({ freeBonds: 0n, ptsi: 0n }));
    expect(action).toBeNull();
    expect(reason).toBe(
      "Debt is 97% of the limit, but the helper cannot act: there are no free bonds, and there is no PTSI to pay back with.",
    );
  });

  it("does nothing once its time has ended, and still acts in the last second", () => {
    expect(decide(input({ now: 2_000 })).action).not.toBeNull();
    const late = decide(input({ now: 2_001 }));
    expect(late.action).toBeNull();
    expect(late.reason).toContain("time has ended");
  });

  it("does nothing when nothing is owed", () => {
    expect(decide(input({ debt: 0n })).action).toBeNull();
    expect(decide(input({ debt: 0n, ltvBps: 0 })).reason).toContain("Nothing is owed");
  });

  it.each([{ ltvBps: 0 }, { price: null }])("pays back what the limits allow when the limit is 0 (%o)", (stale) => {
    const { action, reason } = decide(input({ ...stale, maxPerOp: units(100) }));
    expect(action).toEqual({ kind: "repay", amount: units(100) });
    expect(reason).toContain("The limit is 0 right now");
    expect(reason).toContain("lowers what is owed to 773.00 PTSI");
  });

  it("never pays back more than is owed", () => {
    expect(decide(input({ ltvBps: 0, debt: units(3) })).action).toEqual({ kind: "repay", amount: units(3) });
  });

  it("works out what is left today and what the vault may take", () => {
    expect(leftToday(units(300), units(100))).toBe(units(200));
    expect(leftToday(units(100), units(300))).toBe(0n);
    // From noon of one day to noon two days later touches three UTC days.
    expect(allowanceFor({ maxPerDay: units(300), expiresAt: DAY * 12 + DAY / 2 }, DAY * 10 + DAY / 2)).toBe(units(900));
    expect(allowanceFor({ maxPerDay: units(300), expiresAt: DAY }, DAY * 3)).toBe(0n);
  });
});
