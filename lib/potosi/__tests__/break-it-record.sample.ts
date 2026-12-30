/** A made-up record for tests. Its hashes are not on any network. */
import type { BreakItRecord, RecordedAttack } from "../break-it-record";

export const SAMPLE_HASH = "ab".repeat(32);

export function sampleRecord(vault = "SAMPLE-VAULT"): BreakItRecord {
  const attack = (id: RecordedAttack["id"]): RecordedAttack => ({
    id,
    status: "rejected",
    detail: "as expected",
    steps: [
      { label: "setup: deposit 100.00 bonds", kind: "tx", hash: SAMPLE_HASH },
      { label: "one unit above the limit", kind: "simulation", errorCode: 4, errorName: "AboveLimit" },
    ],
  });
  const readings = [
    { name: "Reflector", price: "10848000", counted: true },
    { name: "RedStone", price: "10850000", counted: true },
    { name: "Chainlink", price: "10853000", counted: true },
  ];
  const lying = attack("lying-oracle");
  lying.steps[1] = { label: "mint what the lying price would allow", kind: "simulation", errorCode: 6, errorName: "PriceDeviation" };
  lying.oracles = {
    before: readings,
    during: [{ name: "Reflector", price: "11397000", counted: false }, ...readings.slice(1)],
    mintPriceBefore: "10850000",
    mintPriceDuring: null,
    medianBefore: "10850000",
    medianDuring: "10850000",
    honestLimit: "9765000000",
    lieAllowed: "10257000000",
  };
  return {
    recordedAt: "2026-01-02T03:04:05.000Z",
    network: "testnet",
    vault,
    attacks: [attack("over-mint"), lying, attack("frozen-collateral"), attack("thieving-agent"), attack("weekend")],
  };
}
