// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { filesWithSecrets } from "../bundle-secrets.mts";

let directory: string;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "bundle-"));
});
afterEach(() => rmSync(directory, { recursive: true, force: true }));

const run = () => spawnSync(process.execPath, ["tests/bundle-secrets.mts", directory], { encoding: "utf8" });

describe("the built app's secret check", () => {
  it("fails on a secret key, naming the file and not the key", () => {
    const secret = Keypair.random().secret();
    mkdirSync(join(directory, "static"));
    writeFileSync(join(directory, "static", "chunk.js"), `const k="${secret}";`);
    const result = run();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("chunk.js");
    expect(result.stderr + result.stdout).not.toContain(secret);
  });

  it("fails on a secret key of Pollar, and passes on its publishable ones", () => {
    writeFileSync(join(directory, "chunk.js"), `"pub_mainnet_${"a1".repeat(16)}"`);
    expect(run().status).toBe(0);
    writeFileSync(join(directory, "chunk.js"), `"sec_mainnet_${"a1".repeat(16)}"`);
    expect(run().status).toBe(1);
  });

  it("passes on public keys and contract addresses", () => {
    writeFileSync(join(directory, "chunk.js"), `"G${"A".repeat(55)}" "C${"S".repeat(55)}" "M${"A".repeat(12)}S${"A".repeat(56)}"`);
    expect(run().status).toBe(0);
  });

  it("does not pass when there is nothing built", () => {
    expect(run().status).toBe(1);
  });

  it("finds no secret key in the sources the client is built from", () => {
    for (const source of ["app", "lib", "deployments"]) expect(filesWithSecrets(source).found).toEqual([]);
  });
});
