/**
 * Reads the three rings of docs/market.md. Stellar mainnet and public pages are
 * only read: no key, nothing signed, nothing sent.
 */
import { readFileSync } from "node:fs";
import { Address, Asset, contract, Networks, rpc, xdr } from "@stellar/stellar-sdk";
import { call, callOn, SOURCE } from "./accrual-source.ts";
import {
  assetDrift,
  ASSETS,
  dollarsOf,
  judge,
  LENDING,
  pageNames,
  parseAllNetworks,
  parsePageValue,
  plain,
  ringTwoTotals,
  UNCONFIRMED,
  type AssetEntry,
  type FeedReading,
  type MarketAssets,
  type MeasuredAsset,
  type UnconfirmedAsset,
} from "./market-assets.ts";
import { HORIZON, horizon, readBond } from "./market-source.ts";
import { supply, units, type AssetRecord } from "./market.ts";

export const RECORD = new URL("../../docs/evidence/market-assets.json", import.meta.url);
const DEPLOYMENT = new URL("../../deployments/testnet.json", import.meta.url);

const ALL_NETWORKS = "https://app.rwa.xyz/treasuries.md";
/** Reflector's contract for assets traded on Stellar. It writes prices in USDC. */
const REFLECTOR = "CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M";
const TESTNET = { rpc: "https://soroban-testnet.stellar.org", passphrase: Networks.TESTNET as string };
/** Calls to the public RPC at a time. It answers 429 to more. */
const AT_ONCE = 2;
const ATTEMPTS = 5;

const iso = (secs: number) => new Date(secs * 1000).toISOString();

async function retry<T>(what: string, read: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await read();
    } catch (error) {
      if (attempt === ATTEMPTS) throw new Error(`${what}: ${(error as Error).message}`);
      await new Promise((resolve) => setTimeout(resolve, 3_000 * attempt));
    }
  }
}

async function inTurns<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  const queue = items.entries();
  const worker = async () => {
    for (const [i, item] of queue) results[i] = await work(item);
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return results;
}

/** Says that a script is asking. Some sites answer 403 to a client without a name. */
const CLIENT = "market-assets-script/1.0";

const pages = new Map<string, Promise<string>>();

/** A page's text. Each page is asked for once per run. */
function page(url: string, body?: string): Promise<string> {
  const key = `${url} ${body ?? ""}`;
  const known = pages.get(key);
  if (known) return known;
  const text = retry(url, async () => {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(30_000),
      headers: { "user-agent": CLIENT, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { method: "POST", body }),
    });
    if (!response.ok) throw new Error(`answered ${response.status}`);
    return response.text();
  });
  pages.set(key, text);
  return text;
}

const view = async <T>(contractId: string, name: string, ...args: xdr.ScVal[]) =>
  (await retry(`${contractId} ${name}`, () => call(contractId, name, ...args))).value as T;

const holds = (token: string, holder: string) => view<bigint>(token, "balance", new Address(holder).toScVal());

/** The last price of a SEP-40 feed for a token, or null when it has none. */
async function feedPrice(feed: string, token: string): Promise<FeedReading | null> {
  const asset = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Stellar"), new Address(token).toScVal()]);
  const last = await view<{ price: bigint; timestamp: bigint } | null | undefined>(feed, "lastprice", asset);
  if (!last) return null;
  const decimals = await view<number>(feed, "decimals");
  return { contract: feed, value: plain(last.price, decimals), at: iso(Number(last.timestamp)) };
}

interface OnChain {
  contractId: string;
  amount: bigint;
  decimals: number;
  functions: readonly string[];
  flags: MeasuredAsset["flags"];
  /** False when no contract holds any, so no lending contract can. */
  inContracts: boolean;
}

interface HorizonAsset extends AssetRecord {
  flags: { auth_required: boolean; auth_revocable: boolean; auth_clawback_enabled: boolean };
}

/** Every Stellar asset has a contract with the same functions, those of the network's own token contract. */
const STELLAR_ASSET_FUNCTIONS = [
  "allowance", "approve", "authorized", "balance", "burn", "burn_from", "clawback", "decimals",
  "mint", "name", "set_authorized", "symbol", "transfer", "transfer_from",
];

async function readStellarAsset(code: string, issuer: string): Promise<OnChain> {
  const [asset] = await horizon<HorizonAsset>(`${HORIZON}/assets?asset_code=${code}&asset_issuer=${issuer}`);
  if (!asset) throw new Error(`Horizon does not know ${code}:${issuer}`);
  return {
    contractId: new Asset(code, issuer).contractId(SOURCE.network),
    amount: supply(asset),
    decimals: 7,
    functions: STELLAR_ASSET_FUNCTIONS,
    flags: {
      approval: asset.flags.auth_required,
      revocable: asset.flags.auth_revocable,
      clawback: asset.flags.auth_clawback_enabled,
    },
    inContracts: units(asset.contracts_amount) > 0n,
  };
}

async function functionsOf(contractId: string): Promise<string[]> {
  const server = new rpc.Server(SOURCE.rpc);
  const wasm = await retry(contractId, () => server.getContractWasmByContractId(contractId));
  return contract.Spec.fromWasm(wasm).funcs().map((entry) => entry.name.toString());
}

/** Functions with which an issuer stops a holder, or takes tokens from one. */
const STOPS = ["disallow_user", "block_user", "set_permission_manager", "pause"];
const TAKES = ["force_burn", "clawback", "burn_batch"];

async function readContractToken(contractId: string, approval: boolean): Promise<OnChain> {
  const functions = await functionsOf(contractId);
  return {
    contractId,
    amount: await view<bigint>(contractId, "total_supply"),
    decimals: await view<number>(contractId, "decimals"),
    functions,
    flags: {
      approval,
      revocable: STOPS.some((name) => functions.includes(name)),
      clawback: TAKES.some((name) => functions.includes(name)),
    },
    inContracts: true,
  };
}

/** What Centrifuge's API says of one token. Its prices have 18 decimals and its times are milliseconds. */
async function centrifugePrice(url: string, code: string): Promise<{ value: string; at: string }> {
  const query = "{ tokens(limit: 200) { items { symbol tokenPrice tokenPriceComputedAt } } }";
  const reply = JSON.parse(await page(url, JSON.stringify({ query }))) as {
    data: { tokens: { items: { symbol: string; tokenPrice: string; tokenPriceComputedAt: string }[] } };
  };
  const found = reply.data.tokens.items.find((item) => item.symbol === code);
  if (!found) throw new Error(`${url} has no price for ${code}`);
  return { value: plain(BigInt(found.tokenPrice), 18), at: iso(Number(found.tokenPriceComputedAt) / 1000) };
}

async function priceOf(entry: AssetEntry, official: FeedReading | null): Promise<MeasuredAsset["price"]> {
  const { value } = entry;
  if (value.kind === "feed") {
    if (!official) throw new Error(`${entry.code}: the feed has no price for it`);
    return { value: official.value, at: official.at, source: official.contract };
  }
  if (value.kind === "issuer-api") return { ...(await centrifugePrice(value.url, entry.code)), source: value.url };
  const text = await page(value.url);
  if (value.kind === "public-page") return { ...parsePageValue(text), source: value.url };
  const nav = JSON.parse(text) as { day: string; amount: { value: string; currency: string } };
  if (nav.amount.currency !== "USD") throw new Error(`${value.url} is in ${nav.amount.currency}`);
  return { value: nav.amount.value, at: nav.day, source: value.url };
}

/** One asset, or null when its issuer's page does not name it at that address. */
async function measure(entry: AssetEntry): Promise<MeasuredAsset | null> {
  if (!pageNames(entry.page.kind, await page(entry.page.url), entry.code, entry.token)) return null;
  const readAt = new Date().toISOString();
  const chain =
    "issuer" in entry.token
      ? await readStellarAsset(entry.code, entry.token.issuer)
      : await readContractToken(entry.token.contract, entry.approval!.required);
  const official = await feedPrice(SOURCE.feed, chain.contractId);
  const market = await feedPrice(REFLECTOR, chain.contractId);
  const price = await priceOf(entry, official);
  const lent = chain.inContracts ? await inTurns(LENDING, (pool) => holds(chain.contractId, pool)) : [];
  const { decimals, functions, flags } = chain;
  return {
    code: entry.code,
    name: entry.name,
    company: entry.company,
    token: entry.token,
    confirmedBy: { url: entry.page.url, readAt },
    amount: plain(chain.amount, decimals),
    price,
    dollars: dollarsOf(chain.amount, decimals, price.value),
    flags,
    feeds: { official, market },
    lending: dollarsOf(lent.reduce((sum, amount) => sum + amount, 0n), decimals, price.value),
    ...judge({ decimals, functions, approvalRequired: flags.approval }),
    wraps: entry.wraps ?? null,
  };
}

async function readUnconfirmed(): Promise<UnconfirmedAsset[]> {
  return inTurns(UNCONFIRMED, async ({ code, company, token, reason, page: url, readOn }) => {
    const { amount, decimals } =
      "issuer" in token ? await readStellarAsset(code, token.issuer) : await readContractToken(token.contract, true);
    return { code, company, token, amount: plain(amount, decimals), reason, page: url, readOn };
  });
}

async function readFees(): Promise<MarketAssets["fees"]> {
  const { vault } = JSON.parse(readFileSync(DEPLOYMENT, "utf8")) as { vault: { contractId: string } };
  const { value } = await retry("the vault on testnet", () => callOn(TESTNET, vault.contractId, "config"));
  const config = value as { sell_fee_bps: number; redeem_fee_bps: number };
  return { vault: vault.contractId, sellFeeBps: config.sell_fee_bps, redeemFeeBps: config.redeem_fee_bps };
}

/** Reads everything again. `progress` hears one line per asset. */
export async function readMarketAssets(progress: (line: string) => void = () => {}): Promise<MarketAssets> {
  const { figures: ringOne } = await readBond();
  const readAt = new Date().toISOString();
  const assets: MeasuredAsset[] = [];
  for (const entry of ASSETS) {
    const measured = await measure(entry);
    progress(measured ? `${entry.code}: $${measured.dollars}` : `${entry.code}: not named by ${entry.page.url}`);
    if (measured) assets.push(measured);
  }
  // Ring 1 and the same bond's row in ring 2 are one reading of one asset.
  const bond = assets.find((asset) => asset.code === "USTRY");
  if (bond) Object.assign(bond, { dollars: ringOne.total, lending: ringOne.lending });
  assets.sort((a, b) => b.dollars - a.dollars);
  const notConfirmed = await readUnconfirmed();
  const everywhere = parseAllNetworks(await page(ALL_NETWORKS));
  return {
    readAt,
    ringOne,
    ringTwo: { total: ringTwoTotals(assets), assets, notConfirmed },
    ringThree: { ...everywhere, source: "RWA.xyz", url: ALL_NETWORKS, readAt: new Date().toISOString() },
    fees: await readFees(),
  };
}

export const readRecord = () => JSON.parse(readFileSync(RECORD, "utf8")) as MarketAssets;

export interface Recheck {
  code: string;
  recorded: number;
  live: number;
  /** Empty when the recorded reading still holds. */
  problems: string[];
}

/**
 * Reads the `n` largest assets of the recorded ring 2 again and compares each
 * with its record: its issuer's page still names it, its dollars are within
 * ASSET_TOLERANCE, and its flags, feed and verdict are the same. It takes a few
 * seconds per asset, needs a network and no key, and throws when a source does
 * not answer.
 */
export async function recheckAssets(n: number): Promise<Recheck[]> {
  const results: Recheck[] = [];
  for (const recorded of readRecord().ringTwo.assets.slice(0, n)) {
    const entry = ASSETS.find((one) => one.code === recorded.code);
    const live = entry ? await measure(entry) : null;
    results.push({
      code: recorded.code,
      recorded: recorded.dollars,
      live: live?.dollars ?? 0,
      problems: live ? assetDrift(recorded, live) : [`${recorded.code}: its issuer's page no longer names it`],
    });
  }
  return results;
}
