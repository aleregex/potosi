/**
 * The swaps of mainnet. The bond is bought and sold on Stellar's own exchange,
 * with a payment to oneself that goes through its offers; PTSI and USDC change
 * in the pool on Soroswap. Both are quoted by the network, and neither gets
 * less than the least that was shown.
 */
import { Asset, Operation, type SorobanEvent } from "@stellar/stellar-sdk";
import type { Address } from "../client";
import { PotosiError, isPotosiError, type ErrorName } from "../errors";
import { EXCHANGES, exchangeOf, quoteOf, type ExchangeKind, type ExchangeQuote, type ExchangeReceipt, type ExchangeToken, type Moved } from "../exchange";
import { marketOf } from "../pool";
import { SCALE, parseAmount, toInputValue } from "../units";
import { readAmount, readReserves, readTransferred } from "./codec";
import type { Deployment } from "./deployment";
import { balanceOrNull } from "./lending";
import { sleep, type Confirmed, type SorobanNetwork } from "./network";
import { quoteSwap, swapCall } from "./router";
import type { Signers } from "./signer";

/** How many looks at an asset that was just accepted, until a node of the network shows it. */
const TRUST_TRIES = 10;

export const contractOf = (token: ExchangeToken, { bond, ptsi, swapUsdc }: Deployment): string => ({ BOND: bond, PTSI: ptsi, USDC: swapUsdc })[token];
const classicOf = (token: ExchangeToken, { classicBond, classicUsdc }: Deployment): string | null => ({ BOND: classicBond, PTSI: null, USDC: classicUsdc })[token];

const assetOf = (asset: string): Asset => {
  const [code, issuer] = asset.split(":");
  return new Asset(code, issuer);
};

interface Hop {
  asset_type: string;
  asset_code?: string;
  asset_issuer?: string;
}

/** Horizon's best way from one asset to another for exactly `amount`. */
async function bestPath(network: SorobanNetwork, from: string, to: string, amount: bigint): Promise<{ receives: bigint; path: Asset[] }> {
  const source = assetOf(from);
  const query = new URLSearchParams({
    source_asset_type: source.getCode().length > 4 ? "credit_alphanum12" : "credit_alphanum4",
    source_asset_code: source.getCode(),
    source_asset_issuer: source.getIssuer()!,
    source_amount: toInputValue(amount),
    destination_assets: to,
  });
  const found = await network.retry(async () => {
    const response = await fetch(`${network.info.horizon}/paths/strict-send?${query}`, { signal: AbortSignal.timeout(network.timeoutMs) });
    if (!response.ok) throw new PotosiError("NetworkUnavailable");
    return (await response.json()) as { _embedded?: { records?: Array<{ destination_amount: string; path: Hop[] }> } };
  });
  const ways = (found._embedded?.records ?? []).flatMap(({ destination_amount, path }) => {
    const receives = parseAmount(destination_amount);
    return receives === null || receives === 0n ? [] : [{ receives, path }];
  });
  if (ways.length === 0) throw new PotosiError("NoOffers");
  const best = ways.reduce((a, b) => (b.receives > a.receives ? b : a));
  return { receives: best.receives, path: best.path.map((hop) => (hop.asset_type === "native" ? Asset.native() : new Asset(hop.asset_code!, hop.asset_issuer))) };
}

/** What the router and the tokens answer inside a swap. Their numbers are also the vault's, which means other things by them. */
const IN_SWAP: Partial<Record<ErrorName, ErrorName>> = { VaultShort: "InsufficientBalance", InsufficientCollateral: "InsufficientBalance", AccountCapExceeded: "AmountTooSmall", TotalCapExceeded: "NoOffers" };
/** The router's `InsufficientOutputAmount`: the pool would pay less than the least. */
const UNDER_LEAST = /^(?:.* )?Contract error 507\./;

export function swapError(error: unknown): unknown {
  if (!isPotosiError(error)) return error;
  if (UNDER_LEAST.test(error.message)) return new PotosiError("BelowMinimum");
  const name = IN_SWAP[error.errorName];
  return name === undefined ? error : new PotosiError(name);
}

interface Found {
  quote: ExchangeQuote;
  path: Asset[];
}

async function find(network: SorobanNetwork, user: Address, kind: ExchangeKind, amount: bigint): Promise<Found> {
  const { deployment } = network;
  const { gives, gets, where } = EXCHANGES[kind];
  if (amount <= 0n) throw new PotosiError("InvalidAmount");
  const asset = classicOf(gets, deployment);
  const trust = asset === null ? Promise.resolve(null) : balanceOrNull(network, contractOf(gets, deployment), user).then((held) => (held === null ? asset : null));
  if (where === "exchange") {
    const [from, to] = [classicOf(gives, deployment), asset];
    if (from === null || to === null) throw new PotosiError("NotAvailable");
    const [best, reference, missing] = await Promise.all([bestPath(network, from, to, amount), network.view(deployment.price, "nav_accrued").then(readAmount), trust]);
    return { quote: quoteOf({ kind, amount, receives: best.receives, reference, trust: missing }), path: best.path };
  }
  const { market, ptsi } = deployment;
  if (market === null) throw new PotosiError("NotAvailable");
  const read = (method: string) => network.view(market.pair, method);
  const [receives, reserves, token0, token1, missing] = await Promise.all([
    quoteSwap(network, { from: contractOf(gives, deployment), to: contractOf(gets, deployment), amount }).catch((error: unknown) => {
      throw swapError(error);
    }),
    read("get_reserves"),
    read("token_0"),
    read("token_1"),
    trust,
  ]);
  const holds = readReserves({ reserves, token0, token1 }, { ptsi, usdc: market.usdc });
  if (!marketOf(market.pair, holds).available) throw new PotosiError("NoOffers");
  return { quote: quoteOf({ kind, amount, receives, reference: SCALE, pool: holds, trust: missing }), path: [] };
}

export const quoteExchange = (network: SorobanNetwork, user: Address, kind: ExchangeKind, amount: bigint): Promise<ExchangeQuote> => find(network, user, kind, amount).then(({ quote }) => quote);

/** What the tokens' own events say that moved for `user`. */
export function movesOf(events: readonly SorobanEvent[], user: Address, deployment: Deployment): Moved[] {
  return events.flatMap(({ contractId, topics: [name, from, to], data }) => {
    const token = (["BOND", "PTSI", "USDC"] as const).find((one) => contractOf(one, deployment) === contractId);
    if (token === undefined || name !== "transfer" || (from !== user && to !== user)) return [];
    const amount = readTransferred(data);
    return [{ token, delta: (to === user ? amount : 0n) - (from === user ? amount : 0n) }];
  });
}

/** Until a node shows that the account accepts the asset: what comes next is built on what that node says. */
async function accepted(network: SorobanNetwork, token: string, user: Address): Promise<void> {
  for (let tries = 0; tries < TRUST_TRIES; tries += 1) {
    if ((await balanceOrNull(network, token, user)) !== null) return;
    await sleep(network.pollMs);
  }
  throw new PotosiError("NetworkUnavailable");
}

export async function sendExchange(network: SorobanNetwork, signers: Signers, signer: Address, user: Address, shown: ExchangeQuote, onStep: (step: "trust" | "exchange") => void = () => {}): Promise<ExchangeReceipt> {
  const { deployment } = network;
  const { kind, amount, least } = shown;
  const { gives, gets, where } = EXCHANGES[kind];
  const signing = signer === user ? signers(user) : null;
  if (signing === null) throw new PotosiError("NotAuthorized");
  return network.exclusively(user, async () => {
    const held = await balanceOrNull(network, contractOf(gives, deployment), user);
    if (held === null || held < amount) throw new PotosiError("InsufficientBalance");
    // Asked again: the offers and the pool move. What was shown still says what is accepted.
    let { quote, path } = await find(network, user, kind, amount);
    if (quote.receives < least) throw new PotosiError("BelowMinimum");
    if (quote.trust !== null) {
      if (!signing.trust) throw new PotosiError("NotAvailable");
      onStep("trust");
      await signing.trust(quote.trust);
      await accepted(network, contractOf(gets, deployment), user);
      // A person may have taken minutes to sign.
      ({ quote, path } = await find(network, user, kind, amount));
      if (quote.receives < least) throw new PotosiError("BelowMinimum");
    }
    onStep("exchange");
    let done: Confirmed;
    if (where === "exchange") {
      if (!signing.classic) throw new PotosiError("NotAvailable");
      const payment = Operation.pathPaymentStrictSend({
        sendAsset: assetOf(classicOf(gives, deployment)!),
        sendAmount: toInputValue(amount),
        destination: user,
        destAsset: assetOf(classicOf(gets, deployment)!),
        destMin: toInputValue(least),
        path,
      });
      done = await signing.classic([payment]);
    } else {
      const call = await swapCall(network, { from: contractOf(gives, deployment), to: contractOf(gets, deployment), amount, least, user });
      done = await signing.send(call).catch((error: unknown) => {
        throw swapError(error);
      });
    }
    const moved = exchangeOf(movesOf(done.events, user, deployment));
    return {
      kind,
      user,
      gave: amount,
      // What the network says that arrived. Without its events, the least that it can have been.
      got: moved?.kind === kind ? moved.got : least,
      hash: done.hash,
      time: done.time,
      simulated: false,
      explorerUrl: network.transactionUrl(done.hash),
    };
  });
}
