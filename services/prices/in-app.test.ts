// @vitest-environment node
/** The price refresh through the app's route, with a chain that sends nothing. */
import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import deployment from "../../deployments/testnet.json";
import { config as proxy } from "../../proxy.ts";
import type { ChainState, PriceChain } from "./chain.ts";

const fake = vi.hoisted(() => ({ chain: null as unknown as PriceChain }));
vi.mock("./chain.ts", () => ({ testnetPrices: () => fake.chain }));
vi.mock("../../scripts/lib/accrual-source.ts", () => ({ latestValue: async () => ({ value: 100_000_000n, timestamp: 1_798_000_000 }) }));

const HOST = "potosi.example";
const ORIGIN = `https://${HOST}`;
const NOW = 1_798_200_000;
const SECRETS = { sources: Keypair.random().secret(), reporter: Keypair.random().secret() };

/** Everything that left the route or reached the log, to look for the keys in. */
let said: string[] = [];
let readings: Map<string, number>;

async function post(init: RequestInit = {}, query = "") {
  const { POST } = await import("../../app/api/prices/route.ts");
  const request = new Request(`${ORIGIN}/api/prices${query}`, { method: "POST", headers: { host: HOST, origin: ORIGIN }, ...init });
  const response = await POST(request);
  const text = await response.text();
  said.push(text, JSON.stringify([...response.headers]));
  return { status: response.status, body: JSON.parse(text) as unknown };
}

beforeEach(() => {
  vi.resetModules();
  said = [];
  vi.spyOn(console, "log").mockImplementation((line: string) => void said.push(line));
  vi.stubEnv("NEXT_PUBLIC_POTOSI_MODE", "testnet");
  vi.stubEnv("POTOSI_SOURCES_SECRET", SECRETS.sources);
  vi.stubEnv("POTOSI_REPORTER_SECRET", SECRETS.reporter);
  readings = new Map(deployment.testOracles.map(({ contractId }) => [contractId, NOW - 3 * 3_600]));
  const state = (): ChainState => ({
    now: NOW,
    last: { nav: 10_000_000n, timestamp: 1_798_100_000n },
    rules: { maxJumpBps: 100, minGapSecs: 3_600, recent: [{ nav: 10_000_000n, since: 1_798_100_000 }] },
    readings: new Map(readings),
    sequences: { sources: "1", reporter: "1" },
  });
  fake.chain = {
    priceContract: deployment.price.contractId,
    read: vi.fn(async () => state()),
    send: vi.fn(async (_role, _sequence, { contractId, timestamp }) => {
      readings.set(contractId, Number(timestamp));
      return { kind: "applied" as const, hash: "ab".repeat(32) };
    }),
  };
});

afterEach(() => {
  vi.unstubAllEnvs();
  for (const secret of Object.values(SECRETS)) expect(said.join("\n")).not.toContain(secret);
});

describe("the price route", () => {
  it("refreshes old readings for a page of its own, and says only that", async () => {
    expect(await post()).toEqual({ status: 200, body: { status: "updated" } });
    expect(fake.chain.send).toHaveBeenCalledTimes(3);
    expect(await post()).toEqual({ status: 200, body: { status: "fresh" } });
    expect(fake.chain.send).toHaveBeenCalledTimes(3);
  });

  it.each([
    ["a price", { body: JSON.stringify({ price: "10850000" }) }, ""],
    ["an address", { body: JSON.stringify({ address: deployment.vault.contractId }) }, ""],
    ["an empty object", { body: "{}" }, ""],
    ["a form", { body: new URLSearchParams({ nav: "1" }) }, ""],
    ["a price in the address", {}, "?price=10850000"],
    ["a source in the address", {}, `?source=${deployment.testOracles[0].contractId}`],
  ])("refuses a request that brings %s", async (_what, init, query) => {
    expect(await post(init, query)).toEqual({ status: 400, body: { status: "refused" } });
    expect(fake.chain.read).not.toHaveBeenCalled();
    expect(fake.chain.send).not.toHaveBeenCalled();
  });

  it("refuses another site's page, and a request that names none", async () => {
    for (const headers of [{ host: HOST, origin: "https://other.test" }, { host: HOST, origin: "null" }, { host: HOST }]) {
      expect((await post({ headers: headers as Record<string, string> })).status).toBe(403);
    }
    expect(fake.chain.read).not.toHaveBeenCalled();
  });

  it("says nothing of a failure underneath", async () => {
    fake.chain.read = vi.fn(async () => Promise.reject(new Error("socket hang up")));
    expect(await post()).toEqual({ status: 502, body: { status: "failed" } });
    expect(await post()).toEqual({ status: 429, body: { status: "limited" } });
  });

  it.each([
    ["the key of the sources is not set", "POTOSI_SOURCES_SECRET", ""],
    ["the reporter's key is not set", "POTOSI_REPORTER_SECRET", ""],
    ["the app is simulated", "NEXT_PUBLIC_POTOSI_MODE", "mock"],
    ["a secret is not a key", "POTOSI_SOURCES_SECRET", "not-a-key"],
  ])("is off when %s", async (_case, name, value) => {
    vi.stubEnv(name, value);
    expect(await post()).toEqual({ status: 503, body: { status: "unavailable" } });
    expect(fake.chain.read).not.toHaveBeenCalled();
    expect(said.join("\n")).not.toContain("not-a-key");
  });

  it.each(["POTOSI_SOURCES_SECRET", "POTOSI_REPORTER_SECRET"])("will not hold the contracts' admin key as %s", async (name) => {
    const admin = Keypair.random();
    vi.doMock("../../deployments/testnet.json", () => ({ default: { ...deployment, accounts: { ...deployment.accounts, admin: admin.publicKey() } } }));
    vi.stubEnv(name, admin.secret());
    expect((await post()).status).toBe(503);
    expect(said.join("\n")).toContain(`${name} is the key that administers the contracts`);
    expect(said.join("\n")).not.toContain(admin.secret());
    vi.doUnmock("../../deployments/testnet.json");
  });

  it("is not rewritten to a language by the proxy", () => {
    expect(new RegExp(`^${proxy.matcher[0]}$`).test("/api/prices")).toBe(false);
  });
});
