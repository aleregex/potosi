import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { crateSources } from "../../scripts/lib/coverage";
import { compare, CRATES, DEPLOYED_FROM, nextHashes, NEXT_RELEASE, notReproduced, recordedHashes, renderRows, type NextRelease } from "../../scripts/lib/wasm-hashes";

const read = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const recorded = recordedHashes(read("deployments/testnet.json"), read("docs/claims.json"));

describe("recorded Wasm hashes", () => {
  it("has one for every contract", () => {
    expect(recorded.map(({ crate }) => crate)).toEqual([...CRATES]);
  });

  it("agrees with the hashes pnpm proof checks on testnet", () => {
    const { claims } = read("docs/claims.json") as { claims: { id: string; sha256?: string }[] };
    for (const { crate, sha256 } of recorded.filter(({ crate }) => crate !== "test-oracle")) {
      expect(claims.find(({ id }) => id === `${crate}-wasm`)?.sha256).toBe(sha256);
    }
  });

  it("refuses a deployment without a hash", () => {
    expect(() => recordedHashes({}, { claims: [] })).toThrow("no recorded hash for bond");
  });

  it("refuses oracles with different hashes", () => {
    const deployment = {
      ...(read("deployments/testnet.json") as object),
      testOracles: [{ contractId: "A" }, { contractId: "B" }],
    };
    const claim = (contractId: string, digit: string) => ({
      id: contractId,
      kind: "wasm",
      contractId,
      sha256: digit.repeat(64),
    });
    expect(() => recordedHashes(deployment, { claims: [claim("A", "1"), claim("B", "2")] })).toThrow("one hash");
  });
});

describe("the release that is not deployed", () => {
  const next = read(NEXT_RELEASE) as NextRelease;

  it("was built from the sources as they are", () => {
    for (const crate of CRATES) expect(next.contracts[crate].sources, `${crate}: run pnpm wasm:hashes --record-next`).toEqual(crateSources(process.cwd(), crate));
  });

  it("differs from testnet only in the contracts that testnet has from an earlier commit", () => {
    const changed = nextHashes(next).filter(({ crate, sha256 }) => recorded.find((live) => live.crate === crate)!.sha256 !== sha256);
    expect(changed.map(({ crate }) => crate)).toEqual(Object.keys(DEPLOYED_FROM));
  });

  it("is refused without a hash", () => {
    expect(() => nextHashes({ ...next, contracts: {} })).toThrow("no recorded hash for bond");
  });
});

describe("comparing builds", () => {
  const price = recorded.filter(({ crate }) => crate === "price");
  const current = { crate: "price", from: "this tree", sha256: "0".repeat(64) };
  const deployed = { crate: "price", from: "commit 3d6ac20", sha256: price[0].sha256 };

  it("accepts a contract that only its own commit reproduces", () => {
    const rows = compare([current, deployed], price);
    expect(rows.map(({ matches }) => matches)).toEqual([false, true]);
    expect(notReproduced(rows)).toEqual([]);
  });

  it("names a contract that no build reproduces", () => {
    const rows = compare([current], price);
    expect(notReproduced(rows)).toEqual(["price"]);
    expect(renderRows(rows)).toContain("DIFFER  price, built from this tree");
  });
});
