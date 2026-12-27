// @vitest-environment node
import { nativeToScVal, Address } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import record from "../../docs/evidence/february-2026.json";
import { checkHistory, checkRecords, toUnits, type Fact } from "../../scripts/lib/february-source";

const fact = (id: string) => record.facts.find((candidate) => candidate.id === id) as Fact;

describe("checking the February record against its sources", () => {
  it("cuts a value to 7 decimals", () => {
    expect(toUnits("106.73728301028137")).toBe("1067372830");
    expect(toUnits("0.16093480931573")).toBe("1609348");
    expect(toUnits("14000.0000000")).toBe("140000000000");
  });

  it("accepts a transfer only with its amount, its asset, its time and the pool", () => {
    const loan = fact("loan-1");
    const change = { asset_code: "USDC", asset_type: "credit_alphanum4", from: loan.check.from!, to: "G", amount: loan.value };
    const operation = { type: "invoke_host_function", transaction_successful: true, created_at: loan.at!, asset_balance_changes: [change] };
    expect(checkRecords(loan, [operation])).toBeNull();
    expect(checkRecords(loan, [{ ...operation, transaction_successful: false }])).toContain("did not succeed");
    expect(checkRecords(loan, [{ ...operation, created_at: "2026-02-23T00:00:00Z" }])).toContain("it was at");
    expect(checkRecords(loan, [{ ...operation, asset_balance_changes: [{ ...change, amount: "1.0000000" }] }])).toContain("it moved 1.0000000 USDC");
    expect(checkRecords(loan, [{ ...operation, asset_balance_changes: [{ ...change, from: "C" }] }])).toContain("not with the pool");
  });

  it("accepts the trade only at its price", () => {
    const trade = fact("pushed-trade");
    const effect = { type: "trade", created_at: trade.at!, sold_asset_code: "USDC", sold_amount: "5.3475699", bought_amount: "0.0501003" };
    expect(checkRecords(trade, [effect])).toBeNull();
    expect(checkRecords(trade, [{ ...effect, sold_amount: "0.0529789" }])).toContain("the trade was");
    expect(checkRecords(trade, [])).toContain("no such trade");
  });

  it("finds a reading in the feed's own update", () => {
    const reading = fact("reading-0020");
    const update = (price: bigint) => {
      const prices = Array.from({ length: 14 }, (_, index) => (index === 13 ? price : 0n));
      const values = [new Address(reading.check.feed!).toScVal(), nativeToScVal("set_price", { type: "symbol" }), nativeToScVal(prices, { type: "i128" }), nativeToScVal(BigInt(reading.unix!) * 1000n, { type: "u64" })];
      return { type: "invoke_host_function", transaction_successful: true, created_at: "", parameters: values.map((value) => ({ value: value.toXDR("base64") })) };
    };
    expect(checkRecords(reading, [update(10673728301028137n)])).toBeNull();
    expect(checkRecords(reading, [update(105742379403813n)])).toContain("the feed said 105742379403813");
  });

  it("places the official value between the points of the issuer's history", () => {
    const official = fact("official-value");
    const page = (before: string, after: string) => `\\"date\\":\\"2026-02-19T19:10:02Z\\",\\"tokenPrice\\":\\"${before}\\" \\"date\\":\\"2026-02-26T19:10:02Z\\",\\"tokenPrice\\":\\"${after}\\"`;
    expect(checkHistory(official, page("1.057736", "1.058359"))).toBeNull();
    expect(checkHistory(official, page("1.057900", "1.058359"))).toContain("the page has");
    expect(checkHistory(official, "")).toContain("no longer reaches");
  });
});
