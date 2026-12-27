import { describe, expect, it } from "vitest";
import { ATTACKS, runAttack, type AttackId } from "../break-it";
import { ErrorCode, type ErrorName } from "../errors";
import { replayFebruary } from "../february";
import { formatAmount } from "../units";

const EXPECTED: Array<[AttackId, ErrorName, number]> = [
  ["over-mint", "AboveLimit", 4],
  ["lying-oracle", "AboveLimit", 4],
  ["frozen-collateral", "PositionFrozen", 8],
  ["thieving-agent", "NotAuthorized", 1],
  ["weekend", "StalePrice", 5],
  ["february", "NotEnoughOracles", 7],
];

describe("Break It attacks", () => {
  it("lists exactly six attacks with unique ids", () => {
    expect(ATTACKS).toHaveLength(6);
    expect(new Set(ATTACKS.map((attack) => attack.id)).size).toBe(6);
    expect(ATTACKS.map((attack) => [attack.id, attack.expected, ErrorCode[attack.expected]])).toEqual(EXPECTED);
  });

  it.each(EXPECTED)("%s is rejected with %s and the legitimate version works", (id, name, code) => {
    const outcome = runAttack(id);
    expect(outcome).toMatchObject({ id, rejected: true, errorName: name, code, gotThrough: false });
    expect(outcome.message).toBeTruthy();
    expect(outcome.control.ok).toBe(true);
  });

  it.each(EXPECTED)("%s gives the same outcome when run twice", (id) => {
    expect(runAttack(id)).toEqual(runAttack(id));
  });

  it("over-mint asks for one unit more than the control", () => {
    const outcome = runAttack("over-mint");
    expect(outcome.call).toBe("mint(attacker, 976.5000001)");
    expect(outcome.control.call).toBe("mint(attacker, 976.50)");
  });

  it("lying oracle does not raise the mint price", () => {
    const note = runAttack("lying-oracle").notes.find((line) => line.startsWith("Price for getting dollars before"));
    const [before, after] = [...(note ?? "").matchAll(/\$([\d.]+\d)/g)].map((match) => Number(match[1]));
    expect(before).toBeGreaterThan(0);
    expect(after).toBeGreaterThan(0);
    expect(after).toBeLessThanOrEqual(before);
  });

  it("lying oracle: the lying source is dropped, the other two count and the price is unchanged", () => {
    const { oracles } = runAttack("lying-oracle");
    expect(oracles).not.toBeNull();
    expect(oracles!.readings).toEqual([
      { name: "Reflector", price: 21_700_000n, counted: false, reason: "too far from the official price" },
      { name: "RedStone", price: 10_850_000n, counted: true, reason: null },
      { name: "Chainlink", price: 10_853_255n, counted: true, reason: null },
    ]);
    expect(oracles).toMatchObject({ priceBefore: 10_850_000n, priceAfter: 10_850_000n, unchanged: true });
  });

  it("only the attack on the price carries oracle evidence", () => {
    for (const id of ["over-mint", "frozen-collateral", "thieving-agent", "weekend", "february"] as const) {
      expect(runAttack(id).oracles).toBeNull();
    }
  });

  it("february asks for the largest loan of that day, and dollars can be had five minutes later", () => {
    const replay = replayFebruary();
    const outcome = runAttack("february");
    expect(outcome.call).toBe(`mint(borrower, ${formatAmount(replay.loans[2].asked, { maxDecimals: 7 })})`);
    expect(outcome.control.call).toBe(`mint(borrower, ${formatAmount(replay.later.lent, { maxDecimals: 7 })})`);
  });

  it("weekend runs on 100 hour old data and still lets the debt be repaid", () => {
    const outcome = runAttack("weekend");
    expect(outcome.notes[0]).toBe("The last official price is 4 d 4 h old.");
    expect(outcome.control).toEqual({ call: "repay(attacker, 500.00)", ok: true });
  });
});
