import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compare, CRATES, DEPLOYED_FROM, notReproduced, recordedHashes, renderRows } from "../../scripts/lib/wasm-hashes";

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

describe("where the deployed contracts come from", () => {
  it("is this tree, but for the two that the next release of docs/release.md changes", () => {
    expect(DEPLOYED_FROM).toEqual({ price: "64e7be6", vault: "64e7be6" });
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
