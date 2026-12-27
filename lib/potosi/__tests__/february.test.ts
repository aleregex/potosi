import { describe, expect, it } from "vitest";
import record from "../../../docs/evidence/february-2026.json";
import { FEBRUARY, naiveLenderLends, replayFebruary, worldOfFebruary } from "../february";
import { DEFAULT_PARAMS } from "../params";
import { SCALE } from "../units";

const { expected } = record;

describe("the February replay", () => {
  const replay = replayFebruary();

  it("reaches the figures of the record, the ones the contract test also has to reach", () => {
    expect(replay.problems).toEqual([]);
    expect(replay.passed).toBe(true);
    expect(`${FEBRUARY.bonds}`).toBe(expected.bonds);
    expect(`${replay.naiveLent}`).toBe(expected.naiveLent);
    expect(`${replay.bondsWorth}`).toBe(expected.bondsWorth);
    expect(`${replay.naiveShortfall}`).toBe(expected.naiveShortfall);
    expect(`${replay.potosiLent}`).toBe(expected.potosiLent);
  });

  it("gives every loan with the naive rule and refuses every one with Potosí's", () => {
    expect(replay.loans).toHaveLength(3);
    for (const loan of replay.loans) {
      expect(loan.naive).toBe(loan.asked);
      expect(loan).toMatchObject({ potosi: 0n, refusal: { errorName: "NotEnoughOracles", code: 7 } });
    }
  });

  it("keeps the honest price when one source of three is pushed", () => {
    expect(replay.oneSource).toEqual({
      price: BigInt(expected.oneSourcePrice),
      limit: BigInt(expected.oneSourceLimit),
      refusal: { errorName: "AboveLimit", code: 4 },
    });
    expect(replay.oneSource.limit).toBeLessThan(replay.bondsWorth);
  });

  it("gives dollars again when the market is back", () => {
    expect(replay.later).toEqual({ price: BigInt(expected.laterPrice), lent: BigInt(expected.laterLent) });
  });

  it("gives the same answer every time", () => {
    expect(replayFebruary()).toEqual(replay);
  });

  it("only refuses because of the price: at the price before the push the naive lender refuses too", () => {
    const [first] = FEBRUARY.asked;
    expect(naiveLenderLends(first, 0n, FEBRUARY.bonds / 1_000n, FEBRUARY.priceBefore, DEFAULT_PARAMS.ltvFreshBps)).toBe(false);
    const { priceBefore } = FEBRUARY;
    expect(worldOfFebruary([priceBefore, priceBefore, priceBefore]).price().mintPrice).toBe(priceBefore);
  });
});

describe("the February record", () => {
  it("has a source, a date and a plain status for every number", () => {
    expect(new Set(record.facts.map(({ id }) => id)).size).toBe(record.facts.length);
    for (const fact of record.facts) {
      expect(fact.source).toMatch(/^https:\/\//);
      expect(fact.readOn).toMatch(/^2026-\d{2}-\d{2}$/);
      expect(["chain", "issuer", "reported"]).toContain(fact.status);
      // A number that is only reported has no units, so the replay cannot use it.
      expect(fact.units === undefined).toBe(fact.status === "reported");
    }
  });

  it("shows the market moved about 100 times and the official value did not", () => {
    expect(FEBRUARY.pushedPrice / FEBRUARY.priceBefore).toBe(100n);
    expect(FEBRUARY.officialValue).toBeGreaterThan(SCALE);
    const values = ["official-before", "official-value", "official-after"].map((id) => Number(record.facts.find((fact) => fact.id === id)!.value));
    expect(values[2] / values[0]).toBeLessThan(1.001);
  });
});
