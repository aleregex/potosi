// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TEST_USDC_CAP, SCALE } from "../../lib/potosi";
import { DEFAULT_BONDS, OWNER, REHEARSAL_OWNER, USDC, hasDesk, problems, recordDesk, type Facts, type RecordedDesk } from "../../scripts/lib/deploy-desk";
import { DESK_STOCK } from "../../lib/potosi/mock/world";

const text = readFileSync("deployments/testnet.json", "utf8");
const live = JSON.parse(text);
const good: Facts = { network: "testnet", issuer: "GISSUER", identity: "GISSUER", hasDesk: false, fresh: false, maxLtvBps: 9_000, bonds: DEFAULT_BONDS };
const found = (change: Partial<Facts>) => problems({ ...good, ...change }).join("\n");

const desk: RecordedDesk = {
  contractId: "CDESK",
  wasmSha256: "a".repeat(64),
  bond: live.bond.contractId,
  price: live.price.contractId,
  usdc: { contractId: "CUSDC", wasmSha256: live.bond.wasmSha256, ...USDC },
};

describe("whether the desk can be deployed", () => {
  it("finds nothing against it when everything is in place", () => expect(problems(good)).toEqual([]));

  it("says each reason", () => {
    expect(found({ network: "mainnet" })).toContain("not for testnet");
    expect(found({ identity: null })).toContain("not the issuer");
    expect(found({ identity: "GOTHER" })).toContain("not the issuer");
    expect(found({ hasDesk: true })).toContain("--fresh");
    expect(found({ hasDesk: true, fresh: true })).toBe("");
    expect(found({ maxLtvBps: 0 })).toContain("too old");
    for (const bonds of [0, -1, 1.5, Number.NaN, 1_000_001]) expect(found({ bonds })).toContain("--bonds");
  });

  it("signs a rehearsal with another identity", () => expect(REHEARSAL_OWNER).not.toBe(OWNER));
});

describe("what is recorded", () => {
  it("is the desk, after the vault, and nothing else changes", () => {
    const after = recordDesk(text, desk);
    const { desk: recorded, ...rest } = JSON.parse(after);
    const before = JSON.parse(text);
    delete before.desk;
    expect(rest).toEqual(before);
    expect(recorded).toEqual(desk);
    const names = Object.keys(JSON.parse(after));
    expect(names[names.indexOf("vault") + 1]).toBe("desk");
    expect(hasDesk(after)).toBe(true);
    // Again with another: the first one is replaced.
    expect(JSON.parse(recordDesk(after, { ...desk, contractId: "CNEW" })).desk.contractId).toBe("CNEW");
  });

  it("is refused for another bond or another price contract", () => {
    expect(() => recordDesk(text, { ...desk, bond: "COTHER" })).toThrow("another bond");
    expect(() => recordDesk(text, { ...desk, price: "COTHER" })).toThrow("another bond");
  });

  it("has the limits that the simulation shows", () => {
    expect(BigInt(USDC.faucetCap) * SCALE).toBe(TEST_USDC_CAP);
    expect(BigInt(DEFAULT_BONDS) * SCALE).toBe(DESK_STOCK);
  });
});
