// @vitest-environment node
import { describe, expect, it } from "vitest";
import { describeNow, whyNoLoan, type Now } from "../../scripts/lib/judge-now";

const HOUR = 3600;
const open: Now = {
  mintPrice: { value: 10_849_500n },
  limitBps: 9000,
  officialAge: 4 * HOUR,
  sources: [{ name: "Reflector", age: HOUR / 2 }, { name: "RedStone", age: HOUR / 2 }, { name: "Chainlink", age: null }],
  maxAgeSecs: 2 * HOUR,
  minSources: 2,
  paused: false,
  exitOnly: false,
  frozen: false,
  unbooked: 0n,
  capLeft: 1n,
};

describe("whether a loan is possible now", () => {
  it("is so when nothing refuses it, and says how old the prices are", () => {
    expect(whyNoLoan(open)).toEqual([]);
    expect(describeNow(open)).toContain("at $1.0849 a bond, up to 90% of it; ages of the price readings: Reflector 0.5 h, RedStone 0.5 h, Chainlink has none");
    expect(describeNow(open)).toContain("no loan was made");
  });

  it("is not when the sources are stale, and names their ages", () => {
    const sources = open.sources.map(({ name }) => ({ name, age: 5.2 * HOUR }));
    const [why, ...more] = whyNoLoan({ ...open, sources, mintPrice: { code: 7, reason: "HostError" } });
    expect(more).toEqual([]);
    expect(why).toContain("NotEnoughOracles, 7");
    expect(why).toContain("Reflector 5.2 h, RedStone 5.2 h, Chainlink 5.2 h; at least 2 must be 2.0 h old or less");
  });

  it.each([
    [{ limitBps: 0, officialAge: 97 * HOUR }, "the official value is 97.0 h old"],
    [{ paused: true }, "paused"],
    [{ exitOnly: true }, "exits"],
    [{ frozen: true }, "frozen"],
    [{ unbooked: 1n }, "not booked"],
    [{ capLeft: 0n }, "cap is full"],
    [{ mintPrice: { code: null, reason: "no such contract" } }, "no such contract"],
  ] as [Partial<Now>, string][])("is not with %o", (change, why) => {
    expect(whyNoLoan({ ...open, ...change })).toEqual([expect.stringContaining(why)]);
  });
});
