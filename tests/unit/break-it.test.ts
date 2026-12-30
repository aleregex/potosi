import { describe, expect, it } from "vitest";
import { ERROR_MESSAGES, ErrorCode, type ErrorName } from "@/lib/potosi/errors";
import { maxDebt as appMaxDebt } from "@/lib/potosi/pricing";
import {
  complete,
  contractErrorCode,
  describeRejection,
  exitCode,
  failures,
  maxDebt,
  parseBreakItArgs,
  plainLabel,
  REJECTIONS,
  show,
  type AttackResult,
} from "@/scripts/lib/break-it";
import {
  accrualTolerance,
  counted,
  lyingPrice,
  normalize,
  oracleTable,
  type Reading,
} from "@/scripts/lib/break-it-oracle-rules";
import {
  DOCUMENTED_SCHEDULE,
  maxLtvBps,
  scheduleTable,
} from "@/scripts/lib/break-it-schedule";
import { DEFAULT_PARAMS, LIVE_PARAMS } from "@/lib/potosi/params";
import { classifyOracles, maxLtvBps as appMaxLtvBps, navAccrued } from "@/lib/potosi/pricing";

describe("the expected limit", () => {
  it("gives the integers of the app's pricing rule", () => {
    for (const collateral of [1n, 1_000_000_000n, 3_333_333_333n]) {
      for (const price of [10_850_293n, 9_999_999n]) {
        for (const ltv of [0, 8_000, 8_999, 9_000]) {
          expect(maxDebt(collateral, price, ltv)).toBe(appMaxDebt(collateral, price, ltv));
        }
      }
    }
    expect(maxDebt(1_000n * 10_000_000n, 10_850_000n, 9_000)).toBe(9_765_000_000n);
  });
});

describe("rejections", () => {
  it("uses the codes of lib/potosi/errors.ts", () => {
    for (const [code, { name }] of Object.entries(REJECTIONS)) {
      expect(ErrorCode[name as ErrorName]).toBe(Number(code));
      expect(ERROR_MESSAGES[name as ErrorName]).toBeTruthy();
    }
  });

  it("reads the code from the CLI output", () => {
    expect(contractErrorCode("host invocation failed: Error(Contract, #4)")).toBe(4);
    expect(contractErrorCode("Error(Auth, InvalidAction)")).toBeNull();
    expect(describeRejection(4)).toContain("AboveLimit");
    expect(describeRejection(99)).toBe("Error(Contract, #99)");
  });
});

describe("verdicts", () => {
  const rejected: AttackResult = { id: "over-mint", status: "rejected", detail: "" };
  const skipped: AttackResult = { id: "lying-oracle", status: "skipped", detail: "" };
  const failed: AttackResult = { id: "weekend", status: "failed", detail: "" };

  it("fails an attack that checked nothing", () => {
    expect(failures([])).toEqual(["nothing was checked"]);
    expect(failures([{ ok: true, what: "a" }, { ok: false, what: "b" }])).toEqual(["b"]);
    expect(failures([{ ok: true, what: "a" }])).toEqual([]);
  });

  it("exits 0 only when everything that had to run was rejected", () => {
    expect(exitCode([rejected], false, true)).toBe(0);
    expect(exitCode([rejected, failed], false, true)).toBe(1);
    expect(exitCode([rejected, skipped], false, true)).toBe(1);
    expect(exitCode([rejected, skipped], true, true)).toBe(0);
    expect(exitCode([rejected, failed], true, true)).toBe(1);
    expect(exitCode([skipped], true, true)).toBe(1);
    expect(exitCode([rejected], false, false)).toBe(1);
  });
});

describe("arguments and amounts", () => {
  it("parses --no-admin, with or without the separator", () => {
    expect(parseBreakItArgs([])).toEqual({ noAdmin: false, record: false, help: false });
    expect(parseBreakItArgs(["--record"]).record).toBe(true);
    expect(parseBreakItArgs(["--", "--no-admin"]).noAdmin).toBe(true);
    expect(() => parseBreakItArgs(["--mainnet"])).toThrow();
  });

  it("keeps a run only when every attack was rejected", () => {
    const rejected: AttackResult = { id: "over-mint", status: "rejected", detail: "as expected" };
    const skipped: AttackResult = { id: "lying-oracle", status: "skipped", detail: "needs the issuer identity" };
    expect(complete([rejected], 0)).toBe(true);
    expect(complete([rejected], 1)).toBe(false);
    expect(complete([rejected, skipped], 0)).toBe(false);
  });

  it("words a recorded step as the app does", () => {
    expect(plainLabel("mint one unit above the limit")).toBe("get one unit above the limit");
    expect(plainLabel("setup: the user mints 100 PTSI")).toBe("setup: the user gets 100 PTSI");
    expect(plainLabel("setup: faucet 100.0000000 TBOND")).toBe("setup: faucet 100.00 TBOND");
    expect(plainLabel("tops up 10.0000001 bonds")).toBe("tops up 10.0000001 bonds");
  });

  it("prints amounts with 7 decimals", () => {
    expect(show(1n)).toBe("0.0000001");
    expect(show(-10_000_001n)).toBe("-1.0000001");
  });
});

describe("the lying oracle", () => {
  const params = {
    accrual_rate_per_day: "800",
    accrual_cap_secs: 604_800,
    oracle_range_bps: 500,
    oracle_max_age_secs: 43_200,
  };
  const nav = 10_850_293n;
  const now = 1_000_000;
  const reading = (name: string, price: bigint, decimals: number): Reading => ({
    name,
    price,
    decimals,
    timestamp: now - 60,
  });
  const honest = [
    reading("RedStone", 108_502_930n, 8),
    reading("Chainlink", 108_535_480_879_000n, 14),
  ];

  it("tells a price the contract drops, also after the accrual has grown", () => {
    for (const accrued of [nav, nav + 80n, (nav * 1_005n) / 1_000n]) {
      const lie = reading("Reflector", lyingPrice(honest, accrued, 7), 7);
      expect(counted(lie, accrued, now, params)).toBe(false);
      expect(lie.price).toBeGreaterThanOrEqual((normalize(honest[1].price, 14) * 105n) / 100n);
    }
  });

  it("classifies readings as the app's pricing rule does", () => {
    for (const price of [nav, (nav * 105n) / 100n, (nav * 105n) / 100n + 1n, 0n]) {
      for (const timestamp of [now, now - 43_200, now - 43_201, now + 1]) {
        const found = classifyOracles(
          [{ name: "a", price, timestamp }],
          now,
          nav,
          LIVE_PARAMS,
        )[0].status;
        const one = { name: "a", price, decimals: 7, timestamp };
        expect(counted(one, nav, now, params)).toBe(found === "ok");
      }
    }
  });

  it("allows for the accrual of the seconds elapsed and no more", () => {
    for (const [from, to] of [[0, 1], [100, 160], [6_000, 9_600]]) {
      const moved = navAccrued(nav, to, DEFAULT_PARAMS) - navAccrued(nav, from, DEFAULT_PARAMS);
      expect(accrualTolerance(nav, to - from, params)).toBeGreaterThanOrEqual(moved);
      expect(accrualTolerance(nav, to - from, params)).toBeLessThanOrEqual(moved + 1n);
    }
  });

  it("marks the dropped source in the table", () => {
    const readings = [reading("Reflector", 11_400_000n, 7), ...honest];
    const [first, second] = oracleTable(readings, nav, now, params, "Reflector").split("\n");
    expect(first).toMatch(/Reflector\s+1\.1400000\s+DROPPED\s+<- lying/);
    expect(second).toMatch(/RedStone\s+1\.0850293\s+counted$/);
  });
});

describe("the weekend schedule", () => {
  it("is the app's rule at every age", () => {
    for (let age = 0; age <= 100 * 3600; age += 59) {
      expect(maxLtvBps(age, DOCUMENTED_SCHEDULE)).toBe(appMaxLtvBps(age, DEFAULT_PARAMS));
    }
    for (const age of [43_200, 43_201, 259_199, 259_200, 345_600, 345_601]) {
      expect(maxLtvBps(age, DOCUMENTED_SCHEDULE)).toBe(appMaxLtvBps(age, DEFAULT_PARAMS));
    }
  });

  it("prints the documented points", () => {
    const table = scheduleTable(DOCUMENTED_SCHEDULE);
    expect(table).toMatch(/42 h\s+8500 bps/);
    expect(table).toMatch(/96 h \+ 1 s\s+0 bps/);
  });
});
