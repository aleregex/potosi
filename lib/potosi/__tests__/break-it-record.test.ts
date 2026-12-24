import { describe, expect, it } from "vitest";
import { loadBreakItRecord, parseBreakItRecord } from "../break-it-record";
import { sampleRecord } from "./break-it-record.sample";

describe("the recorded Break It run", () => {
  it("accepts a complete record of the deployed vault", () => {
    const record = sampleRecord();
    expect(parseBreakItRecord(record)).toEqual(record);
    expect(loadBreakItRecord(JSON.stringify(record), record.vault)).toEqual({ record, problem: null });
  });

  it("says why there is nothing to show", () => {
    const record = sampleRecord();
    const text = JSON.stringify(record);
    expect(loadBreakItRecord(null, record.vault).problem).toBe("missing");
    expect(loadBreakItRecord(text.slice(0, -1), record.vault).problem).toBe("malformed");
    expect(loadBreakItRecord('{"network":"testnet"}', record.vault).problem).toBe("malformed");
    expect(loadBreakItRecord(text, "another vault").problem).toBe("other-vault");
  });

  it.each<[string, (record: ReturnType<typeof sampleRecord>) => unknown]>([
    ["is not an object", () => []],
    ["is of another network", (record) => ({ ...record, network: "mainnet" })],
    ["has no date", (record) => ({ ...record, recordedAt: "yesterday" })],
    ["lacks an attack", (record) => ({ ...record, attacks: record.attacks.slice(1) })],
    ["repeats an attack", (record) => ({ ...record, attacks: record.attacks.map(() => record.attacks[0]) })],
    ["has a hash that is not one", (record) => withStep(record, { label: "x", kind: "tx", hash: "sim-1" })],
    ["has a transaction without a hash", (record) => withStep(record, { label: "x", kind: "tx" })],
    ["has a rejection without a code", (record) => withStep(record, { label: "x", kind: "simulation", errorName: "A" })],
    ["has a step of an unknown kind", (record) => withStep(record, { label: "x", kind: "guess" })],
    [
      "has a lying oracle without its table",
      (record) => ({
        ...record,
        attacks: record.attacks.map((attack) => ({ ...attack, oracles: undefined })),
      }),
    ],
  ])("rejects a file that %s", (_, spoil) => {
    expect(parseBreakItRecord(spoil(sampleRecord()))).toBeNull();
  });
});

function withStep(record: ReturnType<typeof sampleRecord>, step: unknown): unknown {
  const [first, ...rest] = record.attacks;
  return { ...record, attacks: [{ ...first, steps: [step] }, ...rest] };
}
