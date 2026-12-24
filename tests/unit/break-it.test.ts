import { describe, expect, it } from "vitest";
import { ERROR_MESSAGES, ErrorCode, type ErrorName } from "@/lib/potosi/errors";
import { maxDebt as appMaxDebt } from "@/lib/potosi/pricing";
import {
  contractErrorCode,
  describeRejection,
  exitCode,
  failures,
  maxDebt,
  parseBreakItArgs,
  REJECTIONS,
  show,
  type AttackResult,
} from "@/scripts/lib/break-it";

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
    expect(parseBreakItArgs([])).toEqual({ noAdmin: false, help: false });
    expect(parseBreakItArgs(["--", "--no-admin"]).noAdmin).toBe(true);
    expect(() => parseBreakItArgs(["--mainnet"])).toThrow();
  });

  it("prints amounts with 7 decimals", () => {
    expect(show(1n)).toBe("0.0000001");
    expect(show(-10_000_001n)).toBe("-1.0000001");
  });
});
