// @vitest-environment node
/** The round that scripts/report-nav.ts and the web app share. */
import { describe, expect, it } from "vitest";
import { mirrorRound, sourcePrice, type NavPoint, type Reading, type RoundPorts, type Source } from "../../scripts/lib/report-nav";

const NOW = 1_798_200_000n;
const SOURCES: Source[] = [
  { standsFor: "Reflector", contractId: "A", decimals: 7, spreadBps: -2 },
  { standsFor: "Chainlink", contractId: "C", decimals: 14, spreadBps: 3 },
];

async function round(real: Reading, age = 46_800n) {
  const done: string[] = [];
  const last: NavPoint = { nav: 10_000_000n, timestamp: NOW - age };
  const ports: RoundPorts = {
    lastReport: async () => last,
    reportRules: async () => ({ maxJumpBps: 100, minGapSecs: 3_600, recent: [{ nav: last.nav, since: Number(last.timestamp) }] }),
    readMainnet: async () => real,
    ledgerTime: async () => NOW,
    report: async ({ nav, timestamp }) => {
      done.push(`report ${nav} at ${timestamp}`);
      return "ab";
    },
    publish: async ({ contractId }, price, timestamp) => void done.push(`${contractId} ${price} at ${timestamp}`),
    log: () => {},
  };
  return { problem: await mirrorRound(ports, SOURCES), done };
}

describe("one price round", () => {
  it("reports first, with the feed's time, then sets the sources in order with testnet's", async () => {
    expect(await round({ value: 100_050_000n, timestamp: Number(NOW) - 60 })).toEqual({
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
});
