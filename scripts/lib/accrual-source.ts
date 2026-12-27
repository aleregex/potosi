/**
 * Reads the bond's official values from Stellar MAINNET. Read-only: one
 * simulated contract call and public ledger files. No key, no transaction.
 *
 * The feed keeps the last 10 values in one storage entry, and every write
 * leaves the whole entry in that ledger's metadata. So the ledger that stored
 * the oldest value of one record holds the 9 before it, and following that back
 * reaches the first value ever written with about one ledger per 9 values.
 */
import { zstdDecompressSync } from "node:zlib";
import {
  Account,
  Address,
  Contract,
  Networks,
  rpc,
  scValToNative,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import type { Point } from "./accrual.ts";

export const SOURCE = {
  network: Networks.PUBLIC as string,
  rpc: "https://mainnet.sorobanrpc.com",
  /** Stellar's public ledger files, in the AWS Open Data program. */
  archive: "https://aws-public-blockchain.s3.us-east-2.amazonaws.com/v1.1/stellar/ledgers/pubnet",
  bond: "USTRY:GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC",
  /** The bond's own token contract: the name the feed knows it by. */
  bondContract: "CBLV4ATSIWU67CFSQU2NVRKINQIKUZ2ODSZBUJTJ43VJVRSBTZYOPNUR",
  /** The oracle provider's SEP-40 contract. */
  feed: "CBMGLKUQZVSAIL5CPDDAWSUY7MAKXISHMOZEVLMBUWBMFGHRJSR4WYRF",
  /** The provider's contract that the feed reads, where values are stored. */
  store: "CA526Y2NQWGWVVQ7RFFPGAZMU66PSYJ3UC2MTVAV4ZU7OM5BOPHDXUSG",
  storeKey: "USTRY",
} as const;

const TIMEOUT_MS = 30_000;
const SECS_PER_LEDGER = 5.8;
/** Ledgers per folder of the archive, from its .config.json. */
const FOLDER = 64_000;

/** What one archived ledger says about the feed's stored values. */
export interface LedgerRecord {
  ledger: number;
  /** True when this ledger created the entry: nothing came before. */
  created: boolean;
  /** Oldest first. */
  values: Point[];
}

export interface History {
  points: (Point & { ledger: number })[];
  /** Newest first. */
  ledgers: number[];
}

interface StoredValue {
  package_timestamp: bigint;
  price: bigint;
  write_timestamp: bigint;
}

function toPoint(stored: StoredValue): Point {
  const secs = (ms: bigint) => {
    if (ms % 1000n !== 0n) throw new Error(`time ${ms} is not a whole second`);
    return Number(ms / 1000n);
  };
  return {
    timestamp: secs(stored.package_timestamp),
    value: stored.price,
    writtenAt: secs(stored.write_timestamp),
  };
}

const inverted = (n: number) => (0xffffffff - n).toString(16).toUpperCase().padStart(8, "0");

export function ledgerUrl(ledger: number): string {
  const start = Math.floor(ledger / FOLDER) * FOLDER;
  const folder = `${inverted(start)}--${start}-${start + FOLDER - 1}`;
  return `${SOURCE.archive}/${folder}/${inverted(ledger)}--${ledger}.xdr.zst`;
}

async function download(url: string): Promise<Buffer> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!response.ok) throw new Error(`the archive answered ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      if (attempt === 3) throw new Error(`${url}: ${(error as Error).message}`);
    }
  }
}

interface ArchivedLedger {
  ledger: number;
  closedAt: number;
  record: LedgerRecord | null;
}

/** The archived ledger, and the feed's record if that ledger wrote it. */
export async function readLedger(ledger: number): Promise<ArchivedLedger> {
  const batch = xdr.LedgerCloseMetaBatch.fromXDR(zstdDecompressSync(await download(ledgerUrl(ledger))));
  const close = batch.ledgerCloseMetas[0];
  if (batch.ledgerCloseMetas.length !== 1 || close.type !== "v2") {
    throw new Error(`ledger ${ledger}: the archive has a format this script does not know`);
  }
  const { header } = close.v2.ledgerHeader;
  if (header.ledgerSeq !== ledger) throw new Error(`the archive returned ledger ${header.ledgerSeq}`);

  let created = false;
  let values: Point[] = [];
  for (const transaction of close.v2.txProcessing) {
    const meta = transaction.txApplyProcessing;
    if (meta.type !== "v4" && meta.type !== "v3") continue;
    const operations = meta.type === "v4" ? meta.v4.operations : meta.v3.operations;
    for (const change of operations.flatMap((operation) => [...operation.changes])) {
      // "state" is the entry before the change and "removed" has no value.
      if (change.type === "ledgerEntryState" || change.type === "ledgerEntryRemoved") continue;
      const { data } = change.value;
      if (data.type !== "contractData") continue;
      const entry = data.contractData;
      if (Address.fromScAddress(entry.contract).toString() !== SOURCE.store) continue;
      const key: unknown = scValToNative(entry.key);
      if (!Array.isArray(key) || key[0] !== "Feed" || key[1] !== SOURCE.storeKey) continue;
      const { price_data } = scValToNative(entry.val) as { price_data: StoredValue[] };
      created ||= change.type === "ledgerEntryCreated";
      values = price_data.map(toPoint);
    }
  }
  return {
    ledger,
    closedAt: Number(header.scpValue.closeTime),
    record: values.length > 0 ? { ledger, created, values } : null,
  };
}

/** Finds the ledger that closed at `time`, starting from a known one. */
async function ledgerAt(time: number, near: { ledger: number; closedAt: number }): Promise<ArchivedLedger> {
  const jump = (at: { closedAt: number }) =>
    Math.trunc((time - at.closedAt) / SECS_PER_LEDGER) || Math.sign(time - at.closedAt);
  let at = await readLedger(near.ledger + jump(near));
  for (let tries = 0; at.closedAt !== time; tries++) {
    if (tries === 40) throw new Error(`no ledger found that closed at ${time}`);
    at = await readLedger(at.ledger + jump(at));
  }
  return at;
}

const same = (a: Point, b: Point) =>
  a.timestamp === b.timestamp && a.value === b.value && a.writtenAt === b.writtenAt;

/**
 * Joins records, newest first, into one series. Fails unless each record starts
 * with the value the next one ends with, down to the ledger that created the
 * entry, so a missing value cannot go unnoticed.
 */
export function join(records: LedgerRecord[]): History {
  const points = new Map<number, Point & { ledger: number }>();
  records.forEach((record, i) => {
    const older = records[i + 1];
    if (older && !same(older.values[older.values.length - 1], record.values[0])) {
      throw new Error(`ledgers ${older.ledger} and ${record.ledger} do not meet: a value is missing`);
    }
    for (const point of record.values) points.set(point.timestamp, { ...point, ledger: record.ledger });
  });
  const last = records[records.length - 1];
  if (!last?.created || last.values.length !== 1) {
    throw new Error("the history does not reach the first value the feed stored");
  }
  return {
    points: [...points.values()].sort((a, b) => a.timestamp - b.timestamp),
    ledgers: records.map((record) => record.ledger),
  };
}

/** One simulated, read-only call to a mainnet contract. */
export const call = (contractId: string, name: string, ...args: xdr.ScVal[]) =>
  callOn({ rpc: SOURCE.rpc, passphrase: SOURCE.network }, contractId, name, ...args);

/** The same on any network. */
export async function callOn(
  network: { rpc: string; passphrase: string },
  contractId: string,
  name: string,
  ...args: xdr.ScVal[]
) {
  const server = new rpc.Server(network.rpc, { timeout: TIMEOUT_MS });
  // A simulation needs an account in the envelope. This one is the bond's
  // issuer, a public key: nothing is signed or sent.
  const source = new Account(SOURCE.bond.split(":")[1], "0");
  const transaction = new TransactionBuilder(source, { fee: "100", networkPassphrase: network.passphrase })
    .addOperation(new Contract(contractId).call(name, ...args))
    .setTimeout(0)
    .build();
  const reply = await server.simulateTransaction(transaction);
  if (rpc.Api.isSimulationError(reply)) throw new Error(`${name}: ${reply.error}`);
  if (!reply.result) throw new Error(`${name}: no result`);
  return { value: scValToNative(reply.result.retval) as unknown, latestLedger: reply.latestLedger };
}

/** The newest official value, in one simulated call: `lastprice` of SEP-40. */
export async function latestValue(): Promise<{ timestamp: number; value: bigint }> {
  const bond = xdr.ScVal.scvVec([
    xdr.ScVal.scvSymbol("Stellar"),
    new Address(SOURCE.bondContract).toScVal(),
  ]);
  const { value } = await call(SOURCE.feed, "lastprice", bond);
  if (value === null || value === undefined) throw new Error("the feed has no value for the bond");
  const { price, timestamp } = value as { price: bigint; timestamp: bigint };
  return { timestamp: Number(timestamp), value: price };
}

/** The values the feed holds now, oldest first. */
export async function liveValues(): Promise<{ values: Point[]; latestLedger: number }> {
  const { value, latestLedger } = await call(
    SOURCE.store,
    "read_price_history",
    xdr.ScVal.scvString(SOURCE.storeKey),
    xdr.ScVal.scvU32(100),
  );
  return { values: (value as StoredValue[]).map(toPoint), latestLedger };
}

/** Walks from the newest value back to the first one ever stored. */
export async function walkHistory(progress: (text: string) => void): Promise<History> {
  const { values, latestLedger } = await liveValues();
  let near = { ledger: latestLedger, closedAt: Math.floor(Date.now() / 1000) };
  let time = values[values.length - 1].writtenAt;
  const records: LedgerRecord[] = [];
  for (;;) {
    const at = await ledgerAt(time, near);
    if (!at.record) throw new Error(`ledger ${at.ledger} did not write the feed's value`);
    records.push(at.record);
    progress(`ledger ${at.ledger}, ${new Date(at.closedAt * 1000).toISOString()}`);
    if (at.record.created) return join(records);
    near = at;
    time = at.record.values[0].writtenAt;
  }
}

/** Reads the given ledgers again, newest first. */
export async function rereadHistory(ledgers: number[]): Promise<History> {
  const records: LedgerRecord[] = new Array(ledgers.length);
  const queue = ledgers.entries();
  const worker = async () => {
    for (const [i, ledger] of queue) {
      const { record } = await readLedger(ledger);
      if (!record) throw new Error(`ledger ${ledger} did not write the feed's value`);
      records[i] = record;
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return join(records);
}
