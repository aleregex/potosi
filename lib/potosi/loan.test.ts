import { describe, expect, it } from "vitest";
import type { Activity, ActivityKind } from "./activity";
import { lastLoan, loanFrom, recordOf } from "./loan";

let count = 0;
/** One event, later than every one made before it. */
const event = (account: string, kind: ActivityKind, amount: number): Activity => {
  count += 1;
  return { id: String(count), kind, account, amount: BigInt(amount), other: null, on: null, time: count, hash: count.toString(16).padStart(64, "0"), explorerUrl: null };
};
const loan = (account: string) => [event(account, "deposit", 1_000), event(account, "mint", 300), event(account, "repay", 300), event(account, "withdraw", 1_000)];
/** As the network gives them. */
const newestFirst = (events: Activity[]) => [...events].sort((a, b) => b.time - a.time);

describe("the last complete loan", () => {
  it("is the one that ended last, with its steps in order", () => {
    const [older, newer] = [loan("a"), loan("b")];
    const found = lastLoan(newestFirst([...older, ...newer]))!;
    expect(found.account).toBe("b");
    expect(found.steps.map(({ hash }) => hash)).toEqual(newer.map(({ hash }) => hash));
  });

  it("is found among what other accounts did meanwhile, and before the bonds that went in and out for a refused request", () => {
    const own = loan("a");
    const others = [event("b", "deposit", 5), event("b", "mint", 1)];
    const attempt = [event("a", "deposit", 1_000), event("a", "withdraw", 1_000)];
    const mixed = newestFirst([...own, ...others, ...attempt]);
    expect(lastLoan(mixed)?.steps[3].hash).toBe(own[3].hash);
  });

  it.each<[string, () => Activity[]]>([
    ["only a part came back", () => [event("a", "deposit", 1_000), event("a", "mint", 300), event("a", "repay", 200), event("a", "withdraw", 1_000)]],
    ["some bonds stayed", () => [event("a", "deposit", 1_000), event("a", "mint", 300), event("a", "repay", 300), event("a", "withdraw", 900)]],
    ["the steps are of two accounts", () => [event("a", "deposit", 1_000), event("a", "mint", 300), event("b", "repay", 300), event("b", "withdraw", 1_000)]],
    ["its beginning is not remembered", () => loan("a").slice(1)],
    ["nothing happened", () => []],
  ])("is none when %s", (_, events) => expect(lastLoan(newestFirst(events()))).toBeNull());
});

describe("a recorded loan", () => {
  const kept = lastLoan(newestFirst(loan("a")))!;
  const record = recordOf(kept, "VAULT", "2026-12-27T06:21:30.377Z");

  it("is read back as it was", () => expect(loanFrom(JSON.parse(JSON.stringify(record)), "VAULT")).toEqual(kept));

  it("is refused when it is of another vault or not whole", () => {
    expect(() => loanFrom(record, "OTHER")).toThrow("another vault");
    expect(() => loanFrom({ ...record, steps: record.steps.slice(1) }, "VAULT")).toThrow("not complete");
    expect(() => loanFrom({ ...record, steps: record.steps.map((step) => ({ ...step, hash: "sim-1" })) }, "VAULT")).toThrow("not complete");
  });
});
