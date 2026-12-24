/**
 * What storage costs, and what a testnet transaction would cost on mainnet.
 *
 * The two networks charge the same for everything but storage: a new entry is
 * paid for 7 days in advance on testnet and 120 on mainnet. So an estimate is
 * the fee charged on testnet, less its rent, plus mainnet's rent for the same
 * entries. The formulas are those of the network's own fee code (rent of an
 * entry by size and ledgers, and the rate by the size of all live state).
 */
import { createHash } from "node:crypto";
import { xdr } from "@stellar/stellar-sdk";

export interface RentRules {
  /** Stroops per KB, before the divisor below. */
  perKb: bigint;
  divisor: bigint;
  /** Ledgers paid when a persistent entry is created. */
  minPersistentTtl: number;
  /** Charged once for each entry whose lifetime changes. */
  ttlWrite: bigint;
}

export interface LedgerCost {
  feeWriteLedgerEntry: bigint;
  sorobanStateTargetSizeBytes: bigint;
  rentFee1KbSorobanStateSizeLow: bigint;
  rentFee1KbSorobanStateSizeHigh: bigint;
  sorobanStateRentFeeGrowthFactor: number;
}

const MIN_RENT_PER_KB = 1000n;
const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;

/** The rent rate for a given size of the network's live state. */
export function rentPerKb(cost: LedgerCost, stateBytes: bigint): bigint {
  const low = cost.rentFee1KbSorobanStateSizeLow;
  const high = cost.rentFee1KbSorobanStateSizeHigh;
  const target = cost.sorobanStateTargetSizeBytes;
  const slope = high > low ? high - low : 0n;
  const rate =
    stateBytes < target
      ? low + ceilDiv(slope * stateBytes, target)
      : high + ceilDiv(slope * (stateBytes - target) * BigInt(cost.sorobanStateRentFeeGrowthFactor), target);
  return rate > MIN_RENT_PER_KB ? rate : MIN_RENT_PER_KB;
}

/** State size at which the rate leaves its floor. */
export function rateRisesAt(cost: LedgerCost): bigint {
  const slope = cost.rentFee1KbSorobanStateSizeHigh - cost.rentFee1KbSorobanStateSizeLow;
  return ((MIN_RENT_PER_KB - cost.rentFee1KbSorobanStateSizeLow) * cost.sorobanStateTargetSizeBytes) / slope;
}

export function rent(bytes: number, ledgers: number, rules: RentRules): bigint {
  return ceilDiv(BigInt(bytes) * rules.perKb * BigInt(ledgers), 1024n * rules.divisor);
}

/** A persistent entry whose size or lifetime a transaction changed. */
export interface TouchedEntry {
  created: boolean;
  bytesBefore: number;
  bytesAfter: number;
  /** Ledgers left after the transaction. */
  ledgersLeft: number;
}

/** What a rehearsed transaction cost and stored. JSON-safe. */
export interface Measured {
  feeCharged: string;
  rentCharged: string;
  entries: TouchedEntry[];
}

/** Rent that mainnet would charge for the same entries. */
export function mainnetRent(entries: TouchedEntry[], rules: RentRules): bigint {
  return entries.reduce((sum, entry) => {
    const before = entry.created ? 0 : rules.minPersistentTtl;
    const after = Math.max(entry.ledgersLeft, rules.minPersistentTtl);
    let fee = sum;
    if (after > before) fee += rent(entry.bytesAfter, after - before, rules) + rules.ttlWrite;
    if (!entry.created && entry.bytesAfter > entry.bytesBefore) {
      fee += rent(entry.bytesAfter - entry.bytesBefore, before, rules);
    }
    return fee;
  }, 0n);
}

export function mainnetFee(measured: Measured, rules: RentRules): bigint {
  return BigInt(measured.feeCharged) - BigInt(measured.rentCharged) + mainnetRent(measured.entries, rules);
}

function keyHash(entry: xdr.LedgerEntry): string | null {
  const { data } = entry;
  if (data.type !== "contractData") return null;
  const { contract, key, durability } = data.contractData;
  const ledgerKey = xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract, key, durability }));
  return createHash("sha256").update(ledgerKey.toXDR()).digest("hex");
}

/** Reads a testnet transaction's own record of what it charged and stored. */
export function measure(meta: xdr.TransactionMeta, feeCharged: bigint, ledger: number): Measured {
  if (meta.type !== "v4") throw new Error(`transaction metadata ${meta.type} is not one this script knows`);
  const extension = meta.v4.sorobanMeta?.ext;
  const rentCharged = extension?.type === "v1" ? extension.v1.rentFeeCharged : 0n;

  const entries = new Map<string, TouchedEntry>();
  const lifetimes = new Map<string, number>();
  for (const change of meta.v4.operations.flatMap((operation) => [...operation.changes])) {
    if (change.type === "ledgerEntryRemoved") continue;
    const entry = change.value;
    if (entry.data.type === "ttl") {
      const { keyHash: hash, liveUntilLedgerSeq } = entry.data.ttl;
      if (change.type !== "ledgerEntryState") {
        lifetimes.set(Buffer.from(hash.value).toString("hex"), liveUntilLedgerSeq - ledger + 1);
      }
      continue;
    }
    const hash = keyHash(entry);
    if (hash === null || entry.data.type !== "contractData") continue;
    if (entry.data.contractData.durability.name === "temporary") continue;
    const bytes = entry.toXDR().length;
    const seen = entries.get(hash);
    entries.set(hash, {
      created: seen?.created ?? change.type === "ledgerEntryCreated",
      bytesBefore: seen?.bytesBefore ?? (change.type === "ledgerEntryCreated" ? 0 : bytes),
      bytesAfter: bytes,
      ledgersLeft: 0,
    });
  }
  for (const [hash, entry] of entries) entry.ledgersLeft = lifetimes.get(hash) ?? 0;
  const kept = [...entries.values()].filter(
    (entry) => entry.created || entry.bytesAfter > entry.bytesBefore || entry.ledgersLeft > 0,
  );
  return { feeCharged: `${feeCharged}`, rentCharged: `${rentCharged}`, entries: kept };
}
