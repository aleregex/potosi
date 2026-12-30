// @vitest-environment node
import { describe, expect, it } from "vitest";
import { paramsInForce } from "./chain";

const params = (jump: number) => ({ max_nav_jump_bps: jump, min_report_gap_secs: 3_600n });

describe("the parameters a report is checked against", () => {
  it("are those inside the rules of the contract", () => {
    expect(paramsInForce(new Map([["Rules", { params: params(100) }]]), 1_000)).toEqual(params(100));
  });

  it("are those of the proposed rules from their time on, that second included, and not before", () => {
    const state = new Map<string, unknown>([
      ["Rules", { params: params(100) }],
      ["PendingRules", { rules: { params: params(50) }, effective_at: 2_000n }],
    ]);
    expect(paramsInForce(state, 1_999)).toEqual(params(100));
    expect(paramsInForce(state, 2_000)).toEqual(params(50));
    expect(paramsInForce(state, 2_001)).toEqual(params(50));
  });

  it("are read from where the contracts before the release kept them", () => {
    expect(paramsInForce(new Map([["Params", params(100)]]), 1_000)).toEqual(params(100));
  });

  it("are refused when the contract has none, so no report is sent blind", () => {
    expect(() => paramsInForce(new Map(), 1_000)).toThrow("the price contract has no rules");
  });
});
