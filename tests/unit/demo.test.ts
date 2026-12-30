// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  duration,
  exitCode,
  explorerLine,
  findFreePort,
  parseDemoArgs,
  preflight,
  priceProblem,
  type Endpoint,
  type Probes,
} from "../../scripts/lib/demo";

describe("parseDemoArgs", () => {
  it("runs the testnet path and the simulated app by default", () => {
    expect(parseDemoArgs([])).toEqual({
      check: false,
      testnet: true,
      mode: "mock",
      fresh: false,
      help: false,
    });
  });

  it("reads the flags, also after the separator pnpm passes through", () => {
    const options = parseDemoArgs(["--", "--check", "--no-testnet", "--mode", "testnet"]);
    expect(options).toMatchObject({ check: true, testnet: false, mode: "testnet" });
    expect(parseDemoArgs(["--fresh"]).fresh).toBe(true);
  });

  it("refuses unknown flags and modes", () => {
    expect(() => parseDemoArgs(["--mainnet"])).toThrow();
    expect(() => parseDemoArgs(["--mode", "mainnet"])).toThrow("mock or testnet");
  });
});

const ENDPOINTS: Endpoint[] = [{ name: "Testnet RPC", kind: "rpc", url: "http://rpc.invalid" }];
const probes = (changes: Partial<Probes> = {}): Probes => ({
  nodeVersion: "v24.1.0",
  version: async (program) => `${program} 1.0.0`,
  reach: async () => null,
  ...changes,
});

describe("preflight", () => {
  it("passes when everything is there", async () => {
    const verdicts = await preflight(probes(), true, ENDPOINTS);
    expect(verdicts.map((v) => [v.name, v.ok])).toEqual([
      ["Node", true],
      ["pnpm", true],
      ["stellar CLI", true],
      ["Testnet RPC", true],
    ]);
  });

  it("stops on an old Node or a missing pnpm", async () => {
    const stub = probes({ nodeVersion: "v22.9.0", version: async () => null });
    const verdicts = await preflight(stub, false, ENDPOINTS);
    expect(verdicts.map((v) => [v.ok, v.fatal])).toEqual([
      [false, true],
      [false, true],
    ]);
    expect(verdicts[0].detail).toContain("Node 24");
  });

  it("takes Node 22 from 22.22.2 and any later major, and nothing older", async () => {
    const accepts = async (nodeVersion: string) =>
      (await preflight(probes({ nodeVersion }), false, ENDPOINTS))[0].ok;
    for (const version of ["v22.22.2", "v22.23.0", "v24.0.0", "v26.1.0"]) {
      expect(await accepts(version), version).toBe(true);
    }
    for (const version of ["v20.19.0", "v22.22.1", "v22.18.0", "v23.9.0"]) {
      expect(await accepts(version), version).toBe(false);
    }
  });

  it("only skips testnet without the CLI or an answer", async () => {
    const stub = probes({
      version: async (program) => (program === "stellar" ? null : "10.23.0"),
      reach: async () => "nothing within 10 s",
    });
    const missing = (await preflight(stub, true, ENDPOINTS)).filter((v) => !v.ok);
    expect(missing.map((v) => [v.name, v.fatal])).toEqual([
      ["stellar CLI", false],
      ["Testnet RPC", false],
    ]);
    expect(missing[1].detail).toContain("http://rpc.invalid (nothing within 10 s)");
  });

  it("does not look for testnet tools when testnet is off", async () => {
    const stub = probes({
      reach: async () => {
        throw new Error("probed");
      },
    });
    expect(await preflight(stub, false, ENDPOINTS)).toHaveLength(2);
  });
});

describe("findFreePort", () => {
  it("takes the first port that is free", async () => {
    expect(await findFreePort(3000, async () => true)).toBe(3000);
    expect(await findFreePort(3000, async (port) => port >= 3002)).toBe(3002);
  });

  it("gives up after the attempts", async () => {
    await expect(findFreePort(3000, async () => false, 3)).rejects.toThrow("3000 and 3002");
  });
});

describe("priceProblem", () => {
  it("is null when the contract gives a price", () => {
    expect(priceProblem({ ok: true, stderr: "" })).toBeNull();
  });

  it("says that stale oracle readings need the reporter", () => {
    const stderr = "error: transaction simulation failed: HostError: Error(Contract, #7)";
    expect(priceProblem({ ok: false, stderr })).toContain("older than 12 hours");
  });

  it("repeats any other answer", () => {
    expect(priceProblem({ ok: false, stderr: "x Error(Contract, #5) y" })).toContain("#5");
    expect(priceProblem({ ok: false, stderr: "no contract\nmore" })).toContain("(no contract)");
  });
});

describe("exitCode", () => {
  const outcome = (state: "ran" | "skipped" | "failed") => ({ state, detail: "" });

  it("is 0 when the testnet part ran, or was left out on purpose", () => {
    expect(exitCode(outcome("ran"), true)).toBe(0);
    expect(exitCode(outcome("skipped"), false)).toBe(0);
  });

  it("is 1 when it was asked for and did not run, whatever the reason", () => {
    expect(exitCode(outcome("skipped"), true)).toBe(1);
    expect(exitCode(outcome("failed"), true)).toBe(1);
  });
});

describe("output", () => {
  it("links the transaction lines of the path and nothing else", () => {
    const hash = "0a".repeat(32);
    expect(explorerLine(`   tx ${hash}`)).toBe(
      `   https://stellar.expert/explorer/testnet/tx/${hash}`,
    );
    expect(explorerLine("== faucet 1,100 TBOND")).toBeNull();
  });

  it("formats durations", () => {
    expect(duration(41_400)).toBe("41 s");
    expect(duration(125_000)).toBe("2 min 5 s");
  });
});
