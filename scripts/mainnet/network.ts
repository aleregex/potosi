/**
 * What the plan reads from Stellar MAINNET: Horizon records, contract views and
 * simulations. Read only. It takes public addresses and has no way to sign or
 * to submit a transaction.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import {
  Account,
  Address,
  Operation,
  rpc,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { call, latestValue, SOURCE } from "../lib/accrual-source.ts";
import { units } from "../lib/market.ts";
import { rateRisesAt, rentPerKb, type RentRules } from "./rent.ts";

const HORIZON = "https://horizon.stellar.org";
const TESTNET_RPC = "https://soroban-testnet.stellar.org";
const TIMEOUT_MS = 30_000;

/** The all-zero public key: nobody holds its key. Simulating an upload accepts it. */
export const PLACEHOLDER = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

/** Circle's USDC, developers.circle.com/stablecoins/usdc-contract-addresses */
export const USDC = "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
/** Reflector's prices from Stellar's own exchange, developers.stellar.org/docs/data/oracles/oracle-providers */
export const DEX_FEED = "CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M";
/** Aquarius' router, docs.aqua.network/developers/reference/addresses-and-networks */
export const AQUARIUS_ROUTER = "CBQDHNBFBZYE4MKPWBSJOPIYLW4SFSXAXUTSXJN76GNKYVYPCKWC6QUK";
/** The USTRY/USDC pool that the router above lists. */
export const AQUARIUS_POOL = "CCX2TYR4AQTPPMTZOIMP3YIBHAYLLSTXVP47PAGTL753PCQFSKV32MIA";
/** github.com/soroswap/core, public/mainnet.contracts.json */
export const SOROSWAP_ROUTER = "CAG5LRYQ5JVEUI5TEID72EYOVX44TTUJT5BQR2J6J77FH65PCCFAJDDH";
export const SOROSWAP_FACTORY = "CA4HEQTL2WPEUYKYKCDOHCDNIV4QHNJ7EL4J4NQ6VADP7SYHVRYZ7AW2";

/** Horizon's JSON, or null when it has no such record. */
async function horizon<T>(path: string): Promise<T | null> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(`${HORIZON}${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`Horizon answered ${response.status}`);
      return (await response.json()) as T;
    } catch (error) {
      if (attempt === 3) throw error;
    }
  }
}

export interface Flags {
  auth_required: boolean;
  auth_revocable: boolean;
  auth_immutable: boolean;
  auth_clawback_enabled: boolean;
}

export async function bondFlags(): Promise<Flags> {
  const [code, issuer] = SOURCE.bond.split(":");
  const page = await horizon<{ _embedded: { records: { flags: Flags }[] } }>(
    `/assets?asset_code=${code}&asset_issuer=${issuer}`,
  );
  const flags = page?._embedded.records[0]?.flags;
  if (!flags) throw new Error(`Horizon does not know ${SOURCE.bond}`);
  return flags;
}

export interface Reading {
  name: string;
  contract: string;
  /** Dollars (or USDC) per bond, 7 decimals, rounded down. */
  price: bigint;
  timestamp: number;
  ageSecs: number;
}

/** Both feeds that publish the bond, read as the price contract would. */
export async function feeds(): Promise<Reading[]> {
  const bond = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Stellar"), new Address(SOURCE.bondContract).toScVal()]);
  const now = Math.floor(Date.now() / 1000);
  const official = await latestValue();
  const [decimals, last] = [await call(DEX_FEED, "decimals"), await call(DEX_FEED, "lastprice", bond)];
  if (!last.value) throw new Error("Reflector has no price for the bond");
  const { price, timestamp } = last.value as { price: bigint; timestamp: bigint };
  return [
    {
      name: "RedStone",
      contract: SOURCE.feed,
      price: official.value / 10n,
      timestamp: official.timestamp,
      ageSecs: now - official.timestamp,
    },
    {
      name: "Reflector",
      contract: DEX_FEED,
      price: price / 10n ** BigInt((decimals.value as number) - 7),
      timestamp: Number(timestamp),
      ageSecs: now - Number(timestamp),
    },
  ];
}

/** The error of a view the vault calls on its bond, or null when it answers. */
export async function bondAnswers(name: "is_frozen" | "authorized"): Promise<string | null> {
  try {
    await call(SOURCE.bondContract, name, new Address(AQUARIUS_POOL).toScVal());
    return null;
  } catch (error) {
    // Only an error of the contract call counts: an outage is not an answer.
    if (error instanceof Error && error.message.includes("HostError")) return error.message;
    throw error;
  }
}

export interface Purchase {
  /** Bonds for the given USDC on Stellar's own exchange. */
  exchange: bigint;
  hops: number;
  poolBonds: bigint;
  poolUsdc: bigint;
  /** Bonds for the same USDC in Aquarius' pool, after its fee. */
  pool: bigint;
}

const asset = (prefix: string, name: string) => {
  const [code, issuer] = name.split(":");
  const type = code.length > 4 ? "credit_alphanum12" : "credit_alphanum4";
  return `${prefix}_asset_type=${type}&${prefix}_asset_code=${code}&${prefix}_asset_issuer=${issuer}`;
};
const decimal = (amount: bigint) => `${amount / 10n ** 7n}.${String(amount % 10n ** 7n).padStart(7, "0")}`;

interface Paths {
  _embedded: { records: { source_amount: string; destination_amount: string; path: unknown[] }[] };
}

/** What `amount` USDC buys now, on the exchange and in the pool. */
export async function purchase(amount: bigint): Promise<Purchase> {
  const found = await horizon<Paths>(
    `/paths/strict-send?${asset("source", USDC)}&source_amount=${decimal(amount)}&destination_assets=${SOURCE.bond}`,
  );
  const best = found?._embedded.records.sort((a, b) => Number(b.destination_amount) - Number(a.destination_amount))[0];
  if (!best) throw new Error("the exchange has no offer for the bond");
  const { value } = await call(AQUARIUS_POOL, "get_reserves");
  const [poolBonds, poolUsdc] = value as [bigint, bigint];
  const fee = BigInt((await call(AQUARIUS_POOL, "get_fee_fraction")).value as number);
  const paid = (amount * (10_000n - fee)) / 10_000n;
  return {
    exchange: units(best.destination_amount),
    hops: best.path.length,
    poolBonds,
    poolUsdc,
    pool: (poolBonds * paid) / (poolUsdc + paid),
  };
}

/** What buying this much XLM costs now, in USDC. */
export async function usdcFor(xlm: bigint): Promise<bigint> {
  const found = await horizon<Paths>(
    `/paths/strict-receive?source_assets=${USDC}&destination_asset_type=native&destination_amount=${decimal(xlm)}`,
  );
  const prices = (found?._embedded.records ?? []).map((record) => units(record.source_amount));
  if (prices.length === 0) throw new Error("the exchange sells no XLM for USDC");
  return prices.reduce((a, b) => (a < b ? a : b));
}

/** The network's base fee for one operation, in stroops. */
export async function baseFee(): Promise<bigint> {
  const stats = await horizon<{ last_ledger_base_fee: string }>("/fee_stats");
  if (!stats) throw new Error("Horizon has no fee statistics");
  return BigInt(stats.last_ledger_base_fee);
}

/** XLM held by an account, or null when it does not exist. */
export async function xlmOf(account: string): Promise<bigint | null> {
  const found = await horizon<{ balances: { asset_type: string; balance: string }[] }>(`/accounts/${account}`);
  const line = found?.balances.find((balance) => balance.asset_type === "native");
  return found ? units(line?.balance ?? "0") : null;
}

/** Mainnet's price of storage now, and the state size where it starts to rise. */
export async function rentRules(): Promise<{ rules: RentRules; stateBytes: bigint; risesAt: bigint }> {
  const server = new rpc.Server(SOURCE.rpc, { timeout: TIMEOUT_MS });
  const ids = xdr.ConfigSettingId;
  const key = (configSettingId: xdr.ConfigSettingId) =>
    xdr.LedgerKey.configSetting(new xdr.LedgerKeyConfigSetting({ configSettingId }));
  const { entries } = await server.getLedgerEntries(
    key(ids.configSettingContractLedgerCostV0),
    key(ids.configSettingContractLedgerCostExtV0),
    key(ids.configSettingLiveSorobanStateSizeWindow),
    key(ids.configSettingStateArchival),
  );
  const settings = entries.map(({ val }) => {
    if (val.type !== "configSetting") throw new Error("mainnet returned something that is not a setting");
    return val.configSetting;
  });
  const setting = <T extends xdr.ConfigSettingEntry["type"]>(type: T) => {
    const found = settings.find((each) => each.type === type);
    if (!found) throw new Error(`mainnet returned no ${type}`);
    return found as Extract<xdr.ConfigSettingEntry, { type: T }>;
  };
  const cost = setting("configSettingContractLedgerCostV0").contractLedgerCost;
  const { feeWrite1Kb } = setting("configSettingContractLedgerCostExtV0").contractLedgerCostExt;
  const archival = setting("configSettingStateArchival").stateArchivalSettings;
  const window = [...setting("configSettingLiveSorobanStateSizeWindow").liveSorobanStateSizeWindow];
  const stateBytes = window.reduce((sum, size) => sum + size, 0n) / BigInt(window.length);
  return {
    stateBytes,
    risesAt: rateRisesAt(cost),
    rules: {
      perKb: rentPerKb(cost, stateBytes),
      divisor: archival.persistentRentRateDenominator,
      minPersistentTtl: archival.minPersistentTtl,
      // A lifetime entry has 48 bytes.
      ttlWrite: cost.feeWriteLedgerEntry + (48n * feeWrite1Kb + 1023n) / 1024n,
    },
  };
}

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/**
 * The Wasm the rehearsal ran, by hash: the local build when it is the same
 * file, and otherwise testnet's copy.
 */
export async function wasmOf(crate: string, hash: string): Promise<Uint8Array> {
  const file = new URL(
    `../../contracts/${crate}/target/wasm32v1-none/release/potosi_${crate}.wasm`,
    import.meta.url,
  );
  if (existsSync(file)) {
    const built = readFileSync(file);
    if (sha256(built) === hash) return built;
  }
  const copy = await new rpc.Server(TESTNET_RPC, { timeout: TIMEOUT_MS }).getContractWasmByHash(hash, "hex").catch(() => null);
  if (copy && sha256(copy) === hash) return copy;
  throw new Error(
    `no Wasm ${hash} for ${crate}: build it (cd contracts/${crate} && stellar contract build), or run pnpm mainnet:rehearse if the contract changed`,
  );
}

/** What mainnet asks for uploading this Wasm. A simulation: nothing leaves. */
export async function uploadFee(source: string, wasm: Uint8Array): Promise<bigint> {
  const transaction = new TransactionBuilder(new Account(source, "0"), {
    fee: "0",
    networkPassphrase: SOURCE.network,
  })
    .addOperation(Operation.uploadContractWasm({ wasm }))
    .setTimeout(0)
    .build();
  const reply = await new rpc.Server(SOURCE.rpc, { timeout: TIMEOUT_MS }).simulateTransaction(transaction);
  if (rpc.Api.isSimulationError(reply)) throw new Error(`the upload does not simulate: ${reply.error}`);
  return BigInt(reply.minResourceFee);
}

/** The pool is the one Aquarius' router lists, and Soroswap's router names its factory. */
export async function venuesAnswer(): Promise<void> {
  const usdc = (await call(AQUARIUS_POOL, "get_tokens")).value as string[];
  const tokens = xdr.ScVal.scvVec(usdc.map((token) => new Address(token).toScVal()));
  const listed = JSON.stringify(Object.values((await call(AQUARIUS_ROUTER, "get_pools", tokens)).value as object));
  if (!listed.includes(AQUARIUS_POOL)) throw new Error("Aquarius' router does not list the bond's pool");
  const factory = (await call(SOROSWAP_ROUTER, "get_factory")).value;
  if (factory !== SOROSWAP_FACTORY) throw new Error(`Soroswap's router names another factory: ${String(factory)}`);
}
