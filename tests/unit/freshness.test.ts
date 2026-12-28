// @vitest-environment node
import { describe, expect, it } from "vitest";
import { nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { DEFAULT_PARAMS, HOUR } from "../../lib/potosi/params";
import type { Point } from "../../scripts/lib/accrual";
import { analyseFreshness, packDay, percent, TARGET, unpackDay, type Reading } from "../../scripts/lib/freshness";
import { recheckFreshness } from "../../scripts/lib/freshness-main";
import { byDay, MARKET, readUpdate } from "../../scripts/lib/freshness-source";

const START = 1_800_000_000;
const PRICE = 10_850_000n;
const official = (timestamp: number, writtenAt = timestamp): Point => ({ timestamp, writtenAt, value: PRICE * 10n });
/** A market reading every five minutes, stored at once. */
const market = (hours: number, price: (at: number) => bigint | null = () => PRICE): Reading[] =>
  Array.from({ length: hours * 12 + 1 }, (_, i) => START + i * 300).map((timestamp) => ({ timestamp, writtenAt: timestamp, price: price(timestamp) }));

describe("the share of time a price was recent enough", () => {
  // One official value a day for two days, and a market that never stops.
  const points = [0, 24, 48].map((hours) => official(START + hours * HOUR));

  it("counts to the second, with a reading exactly as old as the limit still good", () => {
    const f = analyseFreshness(points, market(48), DEFAULT_PARAMS);
    const twelve = f.results.find(({ limitSecs }) => limitSecs === 12 * HOUR)!;
    expect(twelve.official).toEqual({ secs: 2 * (12 * HOUR + 1), longestGapSecs: 12 * HOUR - 1 });
    expect(twelve.market.secs).toBe(48 * HOUR);
    expect(twelve.both).toEqual(twelve.official);
    expect(f.chosen).toBe(24 * HOUR);
  });

  it("needs both sources: a silent market stops it whatever the official value does", () => {
    // The market stops for good after ten hours, and one last reading closes the period.
    const readings = [...market(10), { timestamp: START + 48 * HOUR, writtenAt: START + 48 * HOUR, price: PRICE }];
    const two = analyseFreshness(points, readings, DEFAULT_PARAMS).results[0];
    expect(two.market.secs).toBe(12 * HOUR + 1);
    expect(two.both.secs).toBe(2 * HOUR + 1);
  });

  it("does not count a time when the market contradicts the official value, or gives no price", () => {
    const far = (PRICE * 9_900n) / 10_000n;
    const f = analyseFreshness(points, market(48, (at) => (at < START + 3 * HOUR ? far : at < START + 5 * HOUR ? null : PRICE)), DEFAULT_PARAMS);
    const day = f.results.find(({ limitSecs }) => limitSecs === 24 * HOUR)!;
    expect(day.both.secs).toBe(46 * HOUR);
    expect(day.works.secs).toBe(43 * HOUR);
    expect(day.works.longestGapSecs).toBe(5 * HOUR);
    expect(f.withoutPrice).toBe(24);
    expect(f.chosen).toBeNull();
  });

  it("counts a value from the ledger that stored it, not from its own time", () => {
    const late = [official(START), official(START + 24 * HOUR, START + 30 * HOUR), official(START + 48 * HOUR)];
    const f = analyseFreshness(late, market(48), DEFAULT_PARAMS);
    expect(f.results.find(({ limitSecs }) => limitSecs === 24 * HOUR)!.official.longestGapSecs).toBe(6 * HOUR - 1);
  });

  it("never rounds a share up", () => {
    expect(percent(98_999_999, 100_000_000)).toBe("98.999%");
    expect(percent(1, 1)).toBe("100.000%");
  });
});

describe("the recorded readings", () => {
  const day: Reading[] = [
    { timestamp: START, writtenAt: START + 32, price: 10_633_243n },
    { timestamp: START + 300, writtenAt: START + 327, price: null },
    { timestamp: START + 1_200, writtenAt: START + 1_224, price: 10_633_240n },
  ];

  it("come back as they were written", () => {
    const packed = packDay({ cursor: "7", readings: day });
    expect(packed).toEqual(["7", START, "32:10633243 27:- 3^24:-3"]);
    expect(unpackDay(packed)).toEqual({ cursor: "7", readings: day });
  });

  it("refuse text that is not a reading and times that go back", () => {
    expect(() => unpackDay(["7", START, "32:1 x"])).toThrow('"x" is not a reading');
    expect(() => packDay({ cursor: "7", readings: [...day].reverse() })).toThrow("does not follow");
  });

  it("are read from the feed's own transactions, by the bit of the bond in the mask", () => {
    const mask = new Uint8Array(32);
    mask[0] = 0b0000_0101;
    mask[1] = 0b0110_0000; // assets 0, 2, 13 and 14
    const update = (bits: Uint8Array, prices: bigint[]) => ({
      paging_token: "9",
      created_at: "2026-05-12T10:10:32Z",
      transaction_successful: true,
      type: "invoke_host_function",
      parameters: [
        nativeToScVal(MARKET.feed, { type: "address" }),
        xdr.ScVal.scvSymbol("set_price"),
        nativeToScVal({ mask: bits, prices }, { type: { mask: ["symbol", "bytes"], prices: ["symbol", "i128"] } }),
        nativeToScVal(1_778_580_600_000n, { type: "u64" }),
      ].map((value) => ({ value: value.toXdr("base64") })),
    });
    const prices = [1n, 2n, 106_332_435_184_344n, 4n];
    const found = { cursor: "9", timestamp: 1_778_580_600, writtenAt: 1_778_580_632, price: 10_633_243n };
    expect(readUpdate(update(mask, prices))).toEqual(found);
    expect(readUpdate({ ...update(mask, prices), transaction_successful: false })).toBeNull();
    const without = mask.slice();
    without[1] = 0b0100_0000;
    expect(readUpdate(update(without, [1n, 2n, 4n]))).toEqual({ ...found, price: null });
    expect(byDay([found, { ...found, timestamp: found.timestamp + 86_400 }])).toHaveLength(2);
  });
});

describe("the committed evidence", () => {
  const { freshness, problems } = recheckFreshness();

  it("matches the page, and the default is the shortest limit that reaches the target", () => {
    expect(problems).toEqual([]);
    expect(freshness.chosen).toBe(DEFAULT_PARAMS.oracleMaxAgeSecs);
    const total = freshness.to - freshness.from;
    for (const { limitSecs, works } of freshness.results) {
      expect(works.secs / total >= TARGET).toBe(limitSecs >= DEFAULT_PARAMS.oracleMaxAgeSecs);
    }
  });
});
