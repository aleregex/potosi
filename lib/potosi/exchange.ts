/**
 * Swaps with real money, on mainnet: the bond for USDC on Stellar's own
 * exchange, and PTSI for USDC in the pool. The rules, with no network: what is
 * given and got, the least that is accepted, and what it costs against the
 * official value of the bond, or against one dollar for one PTSI.
 */
import type { Address } from "./client";
import type { Activity, ActivityKind } from "./activity";
import { PotosiError } from "./errors";
import { BPS, SCALE, mulDivCeil, mulDivFloor } from "./units";

export type ExchangeKind = "buy_bond" | "sell_bond" | "to_usdc" | "to_ptsi";
export type ExchangeToken = "USDC" | "BOND" | "PTSI";

export const EXCHANGES: Record<ExchangeKind, { gives: ExchangeToken; gets: ExchangeToken; where: "exchange" | "pool"; listed: ActivityKind }> = {
  buy_bond: { gives: "USDC", gets: "BOND", where: "exchange", listed: "buy" },
  sell_bond: { gives: "BOND", gets: "USDC", where: "exchange", listed: "sell_usdc" },
  to_usdc: { gives: "PTSI", gets: "USDC", where: "pool", listed: "to_usdc" },
  to_ptsi: { gives: "USDC", gets: "PTSI", where: "pool", listed: "to_ptsi" },
};

export const isExchange = (kind: string): kind is ExchangeKind => Object.hasOwn(EXCHANGES, kind);

/** How much less than what was shown is accepted: 0.5%. */
export const EXCHANGE_SLIPPAGE_BPS = 50n;

export interface ExchangeQuote {
  kind: ExchangeKind;
  /** What is given, all of it. */
  amount: bigint;
  /** What the network says it gives for it now. */
  receives: bigint;
  /** The fewest that are accepted. Under that nothing moves. */
  least: bigint;
  /** What one bond costs or brings in USDC, or what one of what is given brings, against the account. */
  rate: bigint;
  /** The official value of one bond, or one dollar. */
  reference: bigint;
  /** What is lost of what is given, in basis points of it, at `reference`. Under zero when it is gained. */
  costBps: number;
  /** What the pool holds. null on Stellar's exchange, which has offers and no pool of ours. */
  pool: { ptsi: bigint; usdc: bigint } | null;
  /** The asset, `CODE:ISSUER`, that the account has to accept first, which is one more signature. */
  trust: string | null;
}

/** Never nothing: with a least of zero anything would be accepted, and the network refuses it. */
export function leastOf(receives: bigint): bigint {
  const least = mulDivFloor(receives, BPS - EXCHANGE_SLIPPAGE_BPS, BPS);
  return least > 0n ? least : 1n;
}

/** What a swap is worth telling, from what the network answered for it. `reference`: dollars for one bond, or for one PTSI. */
export function quoteOf({ kind, amount, receives, reference, pool = null, trust = null }: Pick<ExchangeQuote, "kind" | "amount" | "receives" | "reference"> & Partial<Pick<ExchangeQuote, "pool" | "trust">>): ExchangeQuote {
  if (amount <= 0n) throw new PotosiError("InvalidAmount");
  if (receives <= 0n || reference <= 0n) throw new PotosiError("AmountTooSmall");
  const { gives, gets } = EXCHANGES[kind];
  const dollars = (token: ExchangeToken, value: bigint) => (token === "BOND" ? mulDivFloor(value, reference, SCALE) : value);
  const given = dollars(gives, amount);
  const lost = given - dollars(gets, receives);
  // The cost is rounded up, and a gain down.
  const costBps = given === 0n ? 0 : Number(lost >= 0n ? mulDivCeil(lost, BPS, given) : -mulDivFloor(-lost, BPS, given));
  return {
    kind,
    amount,
    receives,
    least: leastOf(receives),
    rate: kind === "buy_bond" ? mulDivCeil(amount, SCALE, receives) : mulDivFloor(receives, SCALE, amount),
    reference,
    costBps,
    pool,
    trust,
  };
}

/** Over this a swap is dear: the screen says why. */
export const DEAR_BPS = 200;

/** What was given and got, as the network says it was. */
export interface ExchangeReceipt {
  kind: ExchangeKind;
  user: Address;
  gave: bigint;
  got: bigint;
  hash: string;
  time: number;
  simulated: boolean;
  explorerUrl: string | null;
}

export const activityOfExchange = ({ kind, user, gave, got, hash, time, explorerUrl }: ExchangeReceipt): Activity => ({
  id: hash,
  kind: EXCHANGES[kind].listed,
  account: user,
  // The bonds first, for a purchase and for a sale: it is what the list counts.
  amount: kind === "buy_bond" ? got : gave,
  other: kind === "buy_bond" ? gave : got,
  on: null,
  time,
  hash,
  explorerUrl,
});

/** One movement of one token of an account, signed, as the token's own event says it. */
export interface Moved {
  token: ExchangeToken;
  delta: bigint;
}

/** What the movements of one transaction add up to. An asset sent to oneself, which ends a swap on Stellar's exchange, counts as nothing. */
export function exchangeOf(moves: readonly Moved[]): { kind: ExchangeKind; gave: bigint; got: bigint } | null {
  const net = (token: ExchangeToken) => moves.reduce((sum, move) => (move.token === token ? sum + move.delta : sum), 0n);
  const found = { USDC: net("USDC"), BOND: net("BOND"), PTSI: net("PTSI") };
  for (const [kind, { gives, gets }] of Object.entries(EXCHANGES) as Array<[ExchangeKind, (typeof EXCHANGES)[ExchangeKind]]>) {
    const other = (Object.keys(found) as ExchangeToken[]).find((token) => token !== gives && token !== gets)!;
    if (found[gives] < 0n && found[gets] > 0n && found[other] === 0n) return { kind, gave: -found[gives], got: found[gets] };
  }
  return null;
}
