import { describe, expect, it } from "vitest";
import {
  backingOf,
  borrowLimit,
  checkFaucet,
  claimDecision,
  claimsMade,
  collectClaims,
  fromBTokens,
  fromDTokens,
  healthFactor,
  meetsThreshold,
  mergeBlend,
  ONE,
  plannedLp,
  readBlend,
  requests,
  thresholdLp,
  type BlendMarket,
  type Comet,
} from "@/scripts/lib/blend";

describe("positions", () => {
  it("values bTokens down and dTokens up, as the pool does", () => {
    const rate = 1_000_000_000_001n;
    expect(fromBTokens(100n * ONE, rate)).toBe(100n * ONE);
    expect(fromDTokens(100n * ONE, rate)).toBe(100n * ONE + 1n);
    expect(fromDTokens(0n, rate)).toBe(0n);
  });

  it("applies both factors to the borrow limit", () => {
    expect(borrowLimit(100n * ONE, 7_500_000n, 9_000_000n)).toBe(675_000_000n);
  });

  it("gives the health factor the pool checks", () => {
    const hf = (debt: bigint) => healthFactor(100n * ONE, 7_500_000n, debt, 9_000_000n);
    expect(hf(0n)).toBeNull();
    expect(hf(60n * ONE)).toBe(11_249_999n);
    // At the borrow limit it is 1: under the 1.00001 the pool asks for.
    expect(hf(675_000_000n)).toBe(ONE);
    expect(hf(70n * ONE)! < ONE).toBe(true);
  });

  it("writes the requests of submit", () => {
    expect(JSON.parse(requests([4, "C", 5n]))).toEqual([
      { request_type: 4, address: "C", amount: "5" },
    ]);
  });
});

describe("the backstop threshold", () => {
  it("is BLND^4 * USDC against 100,000^5", () => {
    const all = 100_000n * ONE;
    expect(meetsThreshold({ blnd: all, usdc: all })).toBe(true);
    expect(meetsThreshold({ blnd: all, usdc: all - ONE })).toBe(false);
  });

  /** Close to Blend's testnet pool on 24 December 2026. */
  const comet: Comet = {
    blnd: 14_269_830n * ONE,
    usdc: 1_058_047n * ONE,
    supply: 1_771_890n * ONE,
    swapFee: 30_000n,
  };

  it("finds the fewest whole LP tokens that meet it", () => {
    const lp = thresholdLp(comet);
    expect(lp / ONE).toBeGreaterThan(20_800n);
    expect(lp / ONE).toBeLessThan(21_000n);
    expect(meetsThreshold(backingOf(lp, comet))).toBe(true);
    expect(meetsThreshold(backingOf(lp - ONE, comet))).toBe(false);
  });

  it("plans a join for what fits and a single deposit for the rest", () => {
    const planned = plannedLp(5_000n * ONE, 1_000n * ONE, comet);
    expect(planned.usdcLeft).toBeGreaterThan(600n * ONE);
    expect(planned.total / ONE).toBeGreaterThan(820n);
    expect(planned.total / ONE).toBeLessThan(840n);
    expect(plannedLp(0n, 0n, comet).total).toBe(0n);
  });
});

describe("the faucet's transaction", () => {
  const expected = { issuer: "I", account: "A", codes: ["USDC"] };
  const usdc = { credit_alphanum4: { asset_code: "USDC", issuer: "I" } };
  const trust = { source_account: "A", body: { change_trust: { line: usdc } } };
  const pay = {
    source_account: "I",
    body: { payment: { destination: "A", asset: usdc, amount: "10000000000" } },
  };
  const tx = (operations: unknown[], source = "I") => ({
    tx: { tx: { source_account: source, operations } },
  });

  it("is accepted when it only trusts and pays us", () => {
    expect(checkFaucet(tx([trust, pay]), expected)).toEqual({ USDC: 1_000n * ONE });
  });

  it.each([
    ["spends from our account", tx([{ ...pay, source_account: "A" }])],
    ["is sourced by us", tx([trust, pay], "A")],
    ["pays someone else", tx([{ ...pay, body: { payment: { ...pay.body.payment, destination: "B" } } }])],
    ["does anything else", tx([{ source_account: "A", body: { set_options: {} } }])],
    ["has nothing", tx([])],
  ])("is refused when it %s", (_, decoded) => {
    expect(() => checkFaucet(decoded, expected)).toThrow("not signed");
  });
});

describe("the record in deployments/testnet.json", () => {
  const market: BlendMarket = {
    poolFactory: "F",
    backstop: "B",
    backstopToken: "L",
    blnd: "N",
    usdc: "U",
    ptsi: "P",
    transactions: { deploy: "a" },
  };
  const file = JSON.stringify({ network: "testnet", markets: { soroswap: { pair: "S" } } });

  it("merges beside the other markets", () => {
    const once = mergeBlend(file, market);
    const twice = mergeBlend(once, { ...market, pool: "X", transactions: { backstop: "b" } });
    expect(JSON.parse(twice).markets.soroswap).toEqual({ pair: "S" });
    expect(readBlend(twice)).toMatchObject({ pool: "X", transactions: { deploy: "a", backstop: "b" } });
  });

  it("moves a pool of another PTSI to superseded", () => {
    const old = mergeBlend(file, { ...market, pool: "X" });
    const next = mergeBlend(old, { ...market, ptsi: "Q", transactions: {} });
    expect(readBlend(next)).toEqual({ ...market, ptsi: "Q", transactions: {} });
    expect(JSON.parse(next).superseded.markets).toEqual([{ ...market, pool: "X" }]);
  });

  it("counts the faucet claims of the current and the replaced pools", () => {
    const replaced = { poolFactory: "F", transactions: { faucet1: "a", deploy: "b" } };
    const found = JSON.stringify({
      network: "testnet",
      markets: { blend: { ...market, claims: [{ account: "A", tx: "t" }] } },
      superseded: { markets: [{ router: "R", transactions: { faucet: "x" } }, replaced] },
    });
    expect(claimsMade(found)).toBe(2);
    expect(claimsMade(file)).toBe(0);
  });

  it("refuses a file of another network", () => {
    expect(() => mergeBlend(JSON.stringify({ network: "public" }), market)).toThrow();
  });
});

describe("the faucet claims", () => {
  const short = { made: 0, planned: 10n, missing: 100n, usdc: 5n, usdcToLend: 5n, perClaim: 90n };

  it("asks while the backstop or the USDC to lend is short", () => {
    expect(claimDecision(short)).toBe("claim");
    expect(claimDecision({ ...short, planned: 100n })).toBe("claim");
    expect(claimDecision({ ...short, planned: 101n })).toBe("enough");
    expect(claimDecision({ ...short, planned: 101n, usdc: 4n })).toBe("claim");
    expect(claimDecision({ ...short, missing: 0n, planned: 0n })).toBe("enough");
  });

  it("stops at the cap, counting earlier claims", () => {
    expect(claimDecision({ ...short, made: 39 })).toBe("claim");
    expect(claimDecision({ ...short, made: 40 })).toBe("cap");
  });

  it("asks for nothing when the claims left could not fill the backstop", () => {
    expect(claimDecision({ ...short, made: 39, perClaim: 89n })).toBe("cap");
    expect(claimDecision({ ...short, made: 27, perClaim: 6n })).toBe("cap");
    expect(claimDecision({ ...short, made: 27, perClaim: 7n })).toBe("claim");
  });

  it("claims one at a time, pausing between, until there is enough", async () => {
    const calls: string[] = [];
    let made = 0;
    const count = await collectClaims({
      next: () => (made === 3 ? "enough" : "claim"),
      claim: async () => {
        made++;
        calls.push("claim");
      },
      pause: () => calls.push("pause"),
    });
    expect(count).toBe(3);
    expect(calls).toEqual(["claim", "pause", "claim", "pause", "claim"]);
  });

  it("stops at once when the faucet refuses", async () => {
    let asked = 0;
    const collected = collectClaims({
      next: () => "claim",
      claim: async () => {
        if (++asked === 2) throw new Error("Blend's faucet answered 429");
      },
      pause: () => {},
    });
    await expect(collected).rejects.toThrow("429");
    expect(asked).toBe(2);
  });

  it("fails at the cap without asking", async () => {
    let asked = 0;
    const claim = async () => void asked++;
    await expect(collectClaims({ next: () => "cap", claim, pause: () => {} })).rejects.toThrow("40");
    expect(asked).toBe(0);
  });
});
