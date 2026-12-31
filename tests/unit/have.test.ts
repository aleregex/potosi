// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MockWorld, SCALE, firstStep, haveWithUsdc, statementOf, usdcOf, worthOf, type Desk } from "@/lib/potosi";

/** The one figure of Home: `have` of the statement. */
describe("what an account has in all", () => {
  const price = new MockWorld().price();
  const have = (bond: bigint, ptsi: bigint, collateral: bigint, debt: bigint) => statementOf({ balances: { bond, ptsi }, position: { collateral, debt, state: "active" } }, price).have;
  const all = worthOf(1_000n * SCALE, price);

  it("is zero with nothing, and the dollars alone when there is nothing else", () => {
    expect(have(0n, 0n, 0n, 0n)).toBe(0n);
    expect(have(0n, 25n * SCALE, 0n, 0n)).toBe(25n * SCALE);
  });

  it("is the same with the bonds set aside or not, and after borrowing: the dollars come with the debt", () => {
    expect(all).toBeGreaterThan(0n);
    expect(have(1_000n * SCALE, 0n, 0n, 0n)).toBe(all);
    expect(have(400n * SCALE, 300n * SCALE, 600n * SCALE, 300n * SCALE)).toBe(all);
  });

  it("goes under zero, to the last digit, when more is owed than there is", () => {
    expect(have(1_000n * SCALE, 0n, 0n, 1n)).toBe(all - 1n);
    expect(have(0n, 0n, 1_000n * SCALE, all + 7n)).toBe(-7n);
    expect(have(0n, 0n, 0n, 5n * SCALE)).toBe(-5n * SCALE);
  });
});

const desk = (usdc: bigint, stock = 100n * SCALE, price: bigint | null = SCALE): Desk => ({ available: true, contract: "sim-desk", simulated: true, price, stock, usdc });
const NO_DESK: Desk = { available: false };

/** Home's figure where the wallet also holds the desk's test USDC. */
describe("what an account has with its test USDC", () => {
  it("counts each USDC as one dollar, to the last digit", () => {
    expect(haveWithUsdc({ have: 0n }, 1_000n * SCALE)).toBe(1_000n * SCALE);
    expect(haveWithUsdc({ have: 25n * SCALE }, 3n)).toBe(25n * SCALE + 3n);
    expect(haveWithUsdc({ have: 7n }, 0n)).toBe(7n);
  });

  it("goes over zero or stays under it with a debt", () => {
    expect(haveWithUsdc({ have: -5n * SCALE }, 8n * SCALE)).toBe(3n * SCALE);
    expect(haveWithUsdc({ have: -5n * SCALE }, 2n * SCALE)).toBe(-3n * SCALE);
  });

  it("reads the USDC of the desk, and none where there is no desk or no reading", () => {
    expect(usdcOf(desk(42n))).toBe(42n);
    expect([usdcOf(NO_DESK), usdcOf(null)]).toEqual([0n, 0n]);
  });
});

/** How an account with no bonds gets its first ones. */
describe("the first step of an account", () => {
  const none = { bonds: 0n };

  it("is test USDC without any, and buying once there is some", () => {
    expect(firstStep(none, desk(0n), true)).toBe("usdc");
    expect(firstStep(none, desk(1n), true)).toBe("buy");
    expect(firstStep(none, desk(1_000n * SCALE), false)).toBe("buy");
  });

  it("goes through the desk even when the bond's faucet has no more, and while the value is too old to sell at", () => {
    expect(firstStep(none, desk(0n), false)).toBe("usdc");
    expect(firstStep(none, desk(0n, 1n, null), true)).toBe("usdc");
  });

  it("is the free test bonds where nobody sells any, or the desk sold everything", () => {
    expect(firstStep(none, NO_DESK, true)).toBe("testBonds");
    expect(firstStep(none, null, true)).toBe("testBonds");
    expect(firstStep(none, desk(5n * SCALE, 0n), true)).toBe("testBonds");
  });

  it("is nothing where there is no way to bonds, and with bonds", () => {
    expect(firstStep(none, NO_DESK, false)).toBeNull();
    expect(firstStep(none, desk(0n, 0n), false)).toBeNull();
    for (const at of [desk(0n), desk(9n), NO_DESK, null]) expect(firstStep({ bonds: 1n }, at, true)).toBeNull();
  });
});
