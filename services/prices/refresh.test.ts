// @vitest-environment node
/** When the prices are refreshed and how often, on a chain that applies one transaction per place in a sequence. */
import { describe, expect, it } from "vitest";
import type { Source } from "../../scripts/lib/report-nav.ts";
import type { ChainState, PriceCall, PriceChain, Role, Sent } from "./chain.ts";
import { DAILY_REFRESHES, RENEW_AFTER_SECS, RETRY_AFTER_SECS, priceRefresher } from "./refresh.ts";

const HOUR = 3_600;
const START = 1_798_200_000;
const PRICE = "PRICE";
const SOURCES: Source[] = [
  { standsFor: "Reflector", contractId: "A", decimals: 7, spreadBps: -2 },
  { standsFor: "RedStone", contractId: "B", decimals: 8, spreadBps: 0 },
  { standsFor: "Chainlink", contractId: "C", decimals: 14, spreadBps: 3 },
];

/** Testnet and mainnet in memory, with a clock the test moves. */
class FakeChain implements PriceChain {
  readonly priceContract = PRICE;
  time = START;
  reads = 0;
  /** What was applied, in order. */
  applied: PriceCall[] = [];
  /** Transactions that arrived too late for their place. */
  lost = 0;
  last = { nav: 10_000_000n, timestamp: BigInt(START - 13 * HOUR) };
  since = START - 13 * HOUR;
  readings: Map<string, number>;
  sequences: Record<Role, bigint> = { sources: 5n, reporter: 9n };
  real = { value: 100_050_000n, timestamp: START - HOUR };
  /** Fails the next sends this way. */
  trouble: ((call: PriceCall) => Sent | Error | null) | null = null;
  silent = false;

  constructor(ageSecs: number) {
    this.readings = new Map(SOURCES.map(({ contractId }) => [contractId, START - ageSecs]));
  }

  async read(): Promise<ChainState> {
    this.reads += 1;
    await Promise.resolve();
    if (this.silent) throw new Error("testnet does not answer");
    return {
      now: this.time,
      last: { ...this.last },
      rules: { maxJumpBps: 100, minGapSecs: HOUR, recent: [{ nav: this.last.nav, since: this.since }] },
      readings: new Map(this.readings),
      sequences: { sources: `${this.sequences.sources}`, reporter: `${this.sequences.reporter}` },
    };
  }

  async send(role: Role, sequence: string, call: PriceCall): Promise<Sent> {
    await Promise.resolve();
    const trouble = this.trouble?.(call);
    if (trouble instanceof Error) throw trouble;
    if (trouble) return trouble;
    if (BigInt(sequence) !== this.sequences[role]) {
      this.lost += 1;
      return { kind: "lost" };
    }
    this.sequences[role] += 1n;
    this.applied.push(call);
    if (call.method === "report_nav") {
      this.last = { nav: call.value, timestamp: call.timestamp };
      this.since = this.time;
    } else {
      this.readings.set(call.contractId, Number(call.timestamp));
    }
    return { kind: "applied", hash: "ab".repeat(32) };
  }

  /** One more server, which shares nothing with the others but the chain. */
  server(log: (line: string) => void = () => {}) {
    return priceRefresher({
      chain: this,
      sources: SOURCES,
      readMainnet: async () => {
        await Promise.resolve();
        return this.real;
      },
      log,
      now: () => this.time * 1000,
      // The mainnet limit is a sleep too, and must not win the race.
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms / 1000)),
    });
  }

  methods = () => this.applied.map(({ method, contractId }) => (method === "set_price" ? contractId : method));
}

const ROUND = ["report_nav", "A", "B", "C"];

describe("what a refresh does", () => {
  it("copies the newer real value and sets the three sources around it", async () => {
    const chain = new FakeChain(3 * HOUR);
    expect(await chain.server()()).toBe("updated");
    expect(chain.applied).toEqual([
      { contractId: PRICE, method: "report_nav", value: 10_005_000n, timestamp: BigInt(START - HOUR) },
      { contractId: "A", method: "set_price", value: 10_002_999n, timestamp: BigInt(START) },
      { contractId: "B", method: "set_price", value: 100_050_000n, timestamp: BigInt(START) },
      { contractId: "C", method: "set_price", value: 100_080_015_000_000n, timestamp: BigInt(START) },
    ]);
  });

  it("does nothing while every reading is at most 60 minutes old, and asks the chain only once", async () => {
    const chain = new FakeChain(HOUR);
    const ask = chain.server();
    expect([await ask(), await new FakeChain(0).server()()]).toEqual(["fresh", "fresh"]);
    const young = new FakeChain(10 * 60);
    const again = young.server();
    for (let i = 0; i < 5; i += 1) expect(await again()).toBe("fresh");
    expect(young.reads).toBe(1);
    expect([...chain.applied, ...young.applied]).toEqual([]);
  });

  it("starts when a single reading is over 60 minutes old, and leaves the ones under 30 alone", async () => {
    const chain = new FakeChain(5 * 60);
    chain.readings.set("B", START - HOUR - 1);
    expect(await chain.server()()).toBe("updated");
    expect(chain.methods()).toEqual(["report_nav", "B"]);
  });

  it("takes a value that comes too soon as good enough: no report, and the sources are refreshed", async () => {
    const chain = new FakeChain(3 * HOUR);
    chain.since = START - HOUR + 1;
    expect(await chain.server()()).toBe("updated");
    expect(chain.methods()).toEqual(["A", "B", "C"]);
    expect(chain.applied[1].value).toBe(100_000_000n);
  });

  it("reports no step the contract would refuse", async () => {
    const chain = new FakeChain(3 * HOUR);
    chain.real.value = 102_000_000n;
    expect(await chain.server()()).toBe("updated");
    expect(chain.methods()).toEqual(["A", "B", "C"]);
  });

  it("goes on around the value testnet has when mainnet or the report fails", async () => {
    const lines: string[] = [];
    const chain = new FakeChain(3 * HOUR);
    chain.trouble = ({ method }) => (method === "report_nav" ? { kind: "refused", reason: "Error(Contract, #23)" } : null);
    expect(await chain.server((line) => lines.push(line))()).toBe("updated");
    expect(chain.methods()).toEqual(["A", "B", "C"]);
    expect(lines.join("\n")).toContain("Error(Contract, #23)");

    const dark = new FakeChain(3 * HOUR);
    Object.defineProperty(dark, "real", { get: () => { throw new Error("no answer"); } });
    expect(await dark.server()()).toBe("updated");
    expect(dark.methods()).toEqual(["A", "B", "C"]);
  });
});

describe("one refresh, however many ask", () => {
  it("twenty requests at once to one server", async () => {
    const chain = new FakeChain(3 * HOUR);
    const ask = chain.server();
    expect(new Set(await Promise.all(Array.from({ length: 20 }, ask)))).toEqual(new Set(["updated"]));
    expect(chain.methods()).toEqual(ROUND);
    expect(chain.lost).toBe(0);
  });

  it("twenty servers at once that share only the chain: the ones that lose a place end well", async () => {
    const chain = new FakeChain(3 * HOUR);
    const answers = await Promise.all(Array.from({ length: 20 }, () => chain.server()()));
    expect(new Set(answers)).toEqual(new Set(["updated"]));
    expect(chain.methods().sort()).toEqual([...ROUND].sort());
    expect(chain.lost).toBeGreaterThan(0);
  });

  it("a server that comes later finds the work done", async () => {
    const chain = new FakeChain(3 * HOUR);
    await chain.server()();
    expect(await chain.server()()).toBe("fresh");
    expect(chain.methods()).toEqual(ROUND);
  });
});

describe("the limits", () => {
  it("starts no second refresh within 30 minutes, whatever the chain says", async () => {
    const chain = new FakeChain(3 * HOUR);
    const ask = chain.server();
    await ask();
    const old = () => SOURCES.forEach(({ contractId }) => chain.readings.set(contractId, chain.time - 3 * HOUR));
    // Past the time its own reading said the prices would last, the chain is asked again.
    chain.time += HOUR + 1;
    expect(await ask()).toBe("updated");
    const sent = chain.applied.length;
    const other = chain.server();
    old();
    expect(await other()).toBe("updated");
    chain.time += RENEW_AFTER_SECS - 1;
    old();
    // This server's own memory of fresh readings ends only later, so a new one is not needed to see the limit.
    expect(["fresh", "limited"]).toContain(await other());
    expect(chain.applied.length).toBe(sent + 3);
  });

  it("answers `limited` when the readings are old again right after a refresh", async () => {
    const chain = new FakeChain(3 * HOUR);
    const ask = chain.server();
    // The refresh ends with readings that are about to be 60 minutes old.
    const read = chain.read.bind(chain);
    chain.read = async () => {
      const state = await read();
      const done = chain.applied.length === ROUND.length;
      return done ? { ...state, readings: new Map(SOURCES.map(({ contractId }) => [contractId, state.now - HOUR])) } : state;
    };
    expect(await ask()).toBe("updated");
    chain.read = read;
    SOURCES.forEach(({ contractId }) => chain.readings.set(contractId, chain.time - 3 * HOUR));
    chain.time += RENEW_AFTER_SECS - 1;
    expect(await ask()).toBe("limited");
    expect(chain.methods()).toEqual(ROUND);
    chain.time += 5;
    expect(await ask()).toBe("updated");
  });

  it("waits a little after a failure, then tries again and finishes only what is missing", async () => {
    const chain = new FakeChain(3 * HOUR);
    const ask = chain.server();
    chain.trouble = ({ contractId }) => (contractId === "B" ? new Error("socket hang up") : null);
    expect(await ask()).toBe("failed");
    expect(chain.methods()).toEqual(["report_nav", "A"]);
    chain.trouble = null;
    const { reads } = chain;
    expect(await ask()).toBe("limited");
    expect(chain.reads).toBe(reads);
    chain.time += RETRY_AFTER_SECS - 1;
    expect(await ask()).toBe("limited");
    chain.time += 5;
    expect(await ask()).toBe("updated");
    expect(chain.methods()).toEqual(["report_nav", "A", "B", "C"]);
  });

  it("starts a limited number a day, the failed ones included, and begins again the next day", async () => {
    const chain = new FakeChain(3 * HOUR);
    chain.time = START - (START % 86_400) + 86_400;
    const ask = chain.server();
    chain.trouble = () => new Error("no");
    for (let i = 0; i < DAILY_REFRESHES; i += 1) {
      expect(await ask()).toBe("failed");
      chain.time += RETRY_AFTER_SECS;
    }
    chain.trouble = null;
    expect(await ask()).toBe("limited");
    expect(chain.applied).toEqual([]);
    chain.time += 86_400;
    expect(await ask()).toBe("updated");
  });

  it("says that it failed when testnet does not answer, without counting it", async () => {
    const chain = new FakeChain(3 * HOUR);
    chain.silent = true;
    const ask = chain.server();
    expect(await ask()).toBe("failed");
    chain.silent = false;
    chain.time += RETRY_AFTER_SECS;
    expect(await ask()).toBe("updated");
  });

  it("stops at a source its key may not write", async () => {
    const lines: string[] = [];
    const chain = new FakeChain(3 * HOUR);
    chain.trouble = ({ method }) => (method === "set_price" ? { kind: "refused", reason: "the sources key may not call set_price" } : null);
    expect(await chain.server((line) => lines.push(line))()).toBe("failed");
    expect(lines.join("\n")).toContain("may not call set_price");
  });
});
