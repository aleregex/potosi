// @vitest-environment node
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mergePriceDeployment, type PriceEntries } from "../../scripts/lib/deployments";

const REAL = resolve("deployments/testnet.json");
const real = readFileSync(REAL, "utf8");

const ENTRIES: PriceEntries = {
  network: "testnet",
  accounts: { admin: "GNEWADMIN", reporter: "GNEWREPORTER" },
  price: { contractId: "CNEWPRICE" },
  testOracles: [{ contractId: "CNEWORACLE" }],
};

describe("mergePriceDeployment", () => {
  it("refuses to replace a recorded price contract without fresh", () => {
    expect(() => mergePriceDeployment(real, ENTRIES, false)).toThrow("--fresh");
  });

  it("replaces only the price entries with fresh", () => {
    const before = JSON.parse(real);
    const after = JSON.parse(mergePriceDeployment(real, ENTRIES, true));
    expect(after).toEqual({
      ...before,
      // Accounts the price deployment does not name, such as the admin of the sources, stay.
      accounts: { ...before.accounts, ...ENTRIES.accounts },
      price: ENTRIES.price,
      testOracles: ENTRIES.testOracles,
    });
    expect(Object.keys(after)).toEqual(Object.keys(before));
    expect([after.bond, after.ptsi, after.vault]).toEqual([before.bond, before.ptsi, before.vault]);
  });

  it("records into a missing file or one without a price contract", () => {
    expect(JSON.parse(mergePriceDeployment(undefined, ENTRIES, false))).toEqual(ENTRIES);
    const bond = JSON.stringify({ network: "testnet", bond: { contractId: "CBOND" } });
    expect(JSON.parse(mergePriceDeployment(bond, ENTRIES, false)).bond.contractId).toBe("CBOND");
  });

  it("refuses a file for another network", () => {
    expect(() => mergePriceDeployment('{"network":"mainnet"}', ENTRIES, true)).toThrow("mainnet");
  });
});

describe("record-price.ts, as deploy-price.sh calls it", () => {
  let dir: string;
  let file: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "potosi-record-"));
    file = join(dir, "testnet.json");
    copyFileSync(REAL, file);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const record = (...args: string[]) =>
    spawnSync(process.execPath, ["scripts/lib/record-price.ts", ...args], {
      input: JSON.stringify(ENTRIES),
      encoding: "utf8",
    });

  it("leaves the file alone when it refuses", () => {
    for (const command of ["check", "merge"]) {
      const run = record(command, file);
      expect(run.status).toBe(1);
      expect(run.stderr).toContain("--fresh");
    }
    expect(readFileSync(file, "utf8")).toBe(real);
  });

  it("merges a copy of the real file with --fresh", () => {
    expect(record("check", file, "--fresh").status).toBe(0);
    expect(record("merge", file, "--fresh").status).toBe(0);
    const after = JSON.parse(readFileSync(file, "utf8"));
    expect(after.price).toEqual(ENTRIES.price);
    expect(after.vault).toEqual(JSON.parse(real).vault);
  });
});
