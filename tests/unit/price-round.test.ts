// @vitest-environment node
/** The round that scripts/report-nav.ts and the web app share. */
import { describe, expect, it } from "vitest";
import deployment from "../../deployments/testnet.json";
import { classifyOracles, mintPrice, navAccrued, oracleMedian } from "../../lib/potosi/pricing";
import { DEFAULT_PARAMS, HOUR } from "../../lib/potosi/params";
import { followOf, mirrorRound, sourcePrice, type Follow, type NavPoint, type Reading, type RoundPorts, type Source } from "../../scripts/lib/report-nav";

const NOW = 1_798_200_000n;
const SOURCES: Source[] = [
  { standsFor: "Reflector", contractId: "A", decimals: 7, spreadBps: -2 },
  { standsFor: "Chainlink", contractId: "C", decimals: 14, spreadBps: 3 },
];

async function round(real: Reading, age = 46_800n, follow: Follow = "real") {
  let held: NavPoint;
  const done: string[] = [];
  const last: NavPoint = { nav: 10_000_000n, timestamp: NOW - age };
  held = last;
  const ports: RoundPorts = {
    lastReport: async () => held,
    reportRules: async () => ({ maxJumpBps: 100, minGapSecs: 3_600, recent: [{ nav: last.nav, since: Number(last.timestamp) }] }),
    readMainnet: async () => real,
    ledgerTime: async () => NOW,
    report: async ({ nav, timestamp }) => {
      done.push(`report ${nav} at ${timestamp}`);
      held = { nav, timestamp };
      return "ab";
    },
    publish: async ({ contractId }, price, timestamp) => void done.push(`${contractId} ${price} at ${timestamp}`),
    log: () => {},
  };
  return { problem: await mirrorRound(ports, SOURCES, follow), done, held };
}

describe("one price round", () => {
  it("reports first, with the feed's time, then sets the sources in order with testnet's", async () => {
    expect(await round({ value: 100_050_000n, timestamp: Number(NOW) - 60 })).toMatchObject({
      problem: null,
      done: [`report 10005000 at ${NOW - 60n}`, `A 10002999 at ${NOW}`, `C 100080015000000 at ${NOW}`],
    });
  });

  it("sets the sources around the real value, not testnet's, before it complains", async () => {
    const jump = await round({ value: 102_000_000n, timestamp: Number(NOW) - 60 });
    expect(jump.problem).toMatch(/more than 100 bps away/);
    expect(jump.done).toEqual([`A 10197960 at ${NOW}`, `C 102030600000000 at ${NOW}`]);
    expect((await round({ error: "timeout" }, 300_000n)).problem).toMatch(/over 72 h old/);
  });

  /** Finding S-14: a stolen reporter key signs 1.0, a minute ago, and the real value is 1.005. */
  it("never makes the sources repeat a value that only testnet has", async () => {
    const { done } = await round({ value: 100_500_000n, timestamp: Number(NOW) - 3_600 }, 60n);
    expect(done).toEqual([`A 10047990 at ${NOW}`, `C 100530150000000 at ${NOW}`]);
    expect((await round({ error: "timeout" }, 60n)).done).toEqual([]);
    expect((await round({ value: 0n, timestamp: Number(NOW) - 60 }, 60n)).done).toEqual([]);
  });

  it("rounds a source's price down", () => {
    expect(sourcePrice(10_848_410n, SOURCES[0])).toBe(10_846_240n);
  });

  /**
   * The contracts before docs/release.md stop lending when the sources are 0.50%
   * away or 2 hours old. A site on a record without the mark still serves them,
   * and whatever mainnet says a round has to leave them with a price.
   */
  it.each<[string, Reading, bigint]>([
    ["a new real value", { value: 100_050_000n, timestamp: Number(NOW) - 60 }, 46_800n],
    ["no answer from mainnet", { error: "timeout" }, 46_800n],
    ["a real value that may not be reported yet", { value: 100_900_000n, timestamp: Number(NOW) - 60 }, 600n],
    ["a real value too far to report", { value: 102_000_000n, timestamp: Number(NOW) - 60 }, 46_800n],
    ["a real value under an invented one", { value: 99_000_000n, timestamp: Number(NOW) - 90_000 }, 46_800n],
  ])("leaves the contracts before the release able to lend, with %s", async (_, real, age) => {
    const { done, held } = await round(real, age, "testnet");
    const params = { ...DEFAULT_PARAMS, oracleMaxAgeSecs: 2 * HOUR };
    const accrued = navAccrued(held.nav, Number(NOW - held.timestamp), params);
    const published = done.filter((line) => !line.startsWith("report")).map((line, at) => ({ name: line[0], price: BigInt(line.split(" ")[1]) / 10n ** BigInt(SOURCES[at].decimals - 7), timestamp: Number(NOW) }));
    expect(published).toHaveLength(SOURCES.length);
    expect(() => mintPrice(accrued, oracleMedian(classifyOracles(published, Number(NOW), accrued, params), params), params)).not.toThrow();
  });

  it("chooses by the mark in the deployment record, which today's has", () => {
    expect(followOf(deployment)).toBe("real");
    expect(followOf({})).toBe("testnet");
    expect(followOf({ release: "delays-and-bounds" })).toBe("real");
  });
});
