/**
 * The arithmetic and parsing behind the Blend scripts. Nothing here reaches a
 * network. Amounts are `bigint` with 7 decimals unless a name says otherwise.
 *
 * The rules mirrored here are Blend v2's: see docs/markets.md for the sources.
 */

export const ONE = 10_000_000n;
/** bToken and dToken rates have 12 decimals. */
const RATE = 1_000_000_000_000n;

/** Request types of the pool's `submit`. */
export const REQUEST = {
  supply: 0,
  supplyCollateral: 2,
  withdrawCollateral: 3,
  borrow: 4,
  repay: 5,
} as const;

/** The pool errors the demo and the setup can name. */
export const POOL_ERRORS: Record<number, string> = {
  1204: "StatusNotAllowed",
  1205: "InvalidHf",
  1206: "InvalidPoolStatus",
  1207: "InvalidUtilRate",
  1210: "InvalidPrice",
  1224: "MinCollateralNotMet",
};

/** The argument of `submit --requests`. */
export function requests(...list: [type: number, asset: string, amount: bigint][]): string {
  return JSON.stringify(
    list.map(([request_type, address, amount]) => ({ request_type, address, amount: `${amount}` })),
  );
}

// ------------------------------------------------------------------ positions

const divCeil = (a: bigint, b: bigint) => (a + b - 1n) / b;

/** What bTokens are worth, rounded down as the pool does. */
export const fromBTokens = (tokens: bigint, rate: bigint) => (tokens * rate) / RATE;

/** What dTokens owe, rounded up as the pool does. */
export const fromDTokens = (tokens: bigint, rate: bigint) => divCeil(tokens * rate, RATE);

/**
 * The most that can be borrowed against `collateral`, both priced at the same
 * value: collateral times its factor, times the factor of what is borrowed.
 * Factors have 7 decimals.
 */
export function borrowLimit(collateral: bigint, cFactor: bigint, lFactor: bigint): bigint {
  return (((collateral * cFactor) / ONE) * lFactor) / ONE;
}

// ------------------------------------------------------------------- backstop

/** The BLND:USDC pool that the backstop's LP token is a share of. */
export interface Comet {
  blnd: bigint;
  usdc: bigint;
  supply: bigint;
  /** Swap fee, 7 decimals. */
  swapFee: bigint;
}

/** Blend's product constant: BLND^4 * USDC must reach 100,000^5, in whole tokens. */
const THRESHOLD = 10n ** 25n;

export function meetsThreshold(backing: { blnd: bigint; usdc: bigint }): boolean {
  const blnd = backing.blnd / ONE;
  return blnd ** 4n * (backing.usdc / ONE) >= THRESHOLD;
}

/** What `lp` tokens are a share of. */
export function backingOf(lp: bigint, comet: Comet) {
  return { blnd: (lp * comet.blnd) / comet.supply, usdc: (lp * comet.usdc) / comet.supply };
}

/** The smallest number of LP tokens, in whole tokens, that meets the threshold. */
export function thresholdLp(comet: Comet): bigint {
  let low = 0n;
  let high = 1n;
  while (!meetsThreshold(backingOf(high * ONE, comet))) high *= 2n;
  while (high - low > 1n) {
    const middle = (low + high) / 2n;
    if (meetsThreshold(backingOf(middle * ONE, comet))) high = middle;
    else low = middle;
  }
  return high * ONE;
}

/** The share of a BLND:USDC pool that is USDC by weight. */
const USDC_WEIGHT = 0.2;

/**
 * About how many LP tokens these BLND and USDC become: what fits the pool's
 * ratio joins it, and the USDC left over is deposited on its own. For planning
 * only; the pool decides the amounts.
 */
export function plannedLp(blnd: bigint, usdc: bigint, comet: Comet) {
  const byBlnd = (blnd * comet.supply) / comet.blnd;
  const byUsdc = (usdc * comet.supply) / comet.usdc;
  const joined = byBlnd < byUsdc ? byBlnd : byUsdc;
  const usdcLeft = usdc - (joined * comet.usdc) / comet.supply;
  const usdcAfter = comet.usdc + (usdc - usdcLeft);
  const afterFee = Number(usdcLeft) * (1 - (1 - USDC_WEIGHT) * (Number(comet.swapFee) / 1e7));
  const growth = (1 + afterFee / Number(usdcAfter)) ** USDC_WEIGHT - 1;
  const single = BigInt(Math.floor(Number(comet.supply + joined) * growth));
  return { joined, usdcLeft, single, total: joined + single };
}

// --------------------------------------------------------------------- faucet

export interface FaucetExpectation {
  issuer: string;
  account: string;
  /** Asset codes the faucet may add a trustline for and pay. */
  codes: string[];
}

interface Operation {
  source_account?: string | null;
  body?: {
    change_trust?: { line?: { credit_alphanum4?: { asset_code: string; issuer: string } } };
    payment?: {
      destination: string;
      asset?: { credit_alphanum4?: { asset_code: string; issuer: string } };
      amount: string | number;
    };
  };
}

/**
 * The faucet answers with a transaction that somebody else built, for our key
 * to sign. This accepts it (the output of `stellar tx decode`) only if all it
 * does with our account is add trustlines to the faucet's assets, and all else
 * in it is the issuer paying us. Returns what it pays, by asset code.
 */
export function checkFaucet(decoded: unknown, expected: FaucetExpectation): Record<string, bigint> {
  const { issuer, account, codes } = expected;
  const tx = (decoded as { tx?: { tx?: { source_account?: string; operations?: Operation[] } } }).tx
    ?.tx;
  const refuse = (why: string) => new Error(`the faucet's transaction is not signed: ${why}`);
  if (!tx?.operations?.length) throw refuse("it has no operations to check");
  if (tx.source_account !== issuer) throw refuse("its source is not the issuer");
  const known = (asset?: { asset_code: string; issuer: string }) =>
    asset !== undefined && asset.issuer === issuer && codes.includes(asset.asset_code);

  const paid: Record<string, bigint> = {};
  for (const { source_account: source, body } of tx.operations) {
    const [kind, ...more] = Object.keys(body ?? {});
    if (more.length) throw refuse("an operation has two bodies");
    if (kind === "change_trust" && source === account) {
      if (!known(body?.change_trust?.line?.credit_alphanum4)) throw refuse("an unknown trustline");
      continue;
    }
    const payment = body?.payment;
    if (kind === "payment" && payment && (source ?? issuer) === issuer) {
      const asset = payment.asset?.credit_alphanum4;
      if (payment.destination !== account || !known(asset)) throw refuse("an unknown payment");
      paid[asset!.asset_code] = (paid[asset!.asset_code] ?? 0n) + BigInt(payment.amount);
      continue;
    }
    throw refuse(`an unexpected operation (${kind ?? "none"})`);
  }
  return paid;
}

// --------------------------------------------------------------------- record

export interface BlendMarket {
  poolFactory: string;
  backstop: string;
  backstopToken: string;
  blnd: string;
  usdc: string;
  ptsi: string;
  oracle?: string;
  oracleWasmHash?: string;
  pool?: string;
  admin?: string;
  /** Reserve settings as they were given to the pool. */
  reserves?: Record<string, Record<string, number | string | boolean>>;
  /** LP tokens deposited in the pool's backstop, as a decimal string. */
  backstopLp?: string;
  /** Transaction hashes of the setup, by step. */
  transactions: Record<string, string>;
}

type Deployment = Record<string, unknown> & { markets?: Record<string, unknown> };

export function readBlend(current: string): BlendMarket | undefined {
  return (JSON.parse(current) as Deployment).markets?.blend as BlendMarket | undefined;
}

/** As `mergeMarket` does for Soroswap: an entry for another PTSI is replaced. */
export function mergeBlend(current: string, market: BlendMarket): string {
  const found = JSON.parse(current) as Deployment;
  if (found.network !== "testnet") {
    throw new Error(`the file is for "${String(found.network)}", not testnet`);
  }
  const before = readBlend(current);
  const kept = before?.ptsi === market.ptsi ? before : undefined;
  const blend = {
    ...kept,
    ...market,
    transactions: { ...kept?.transactions, ...market.transactions },
  };
  const merged = { ...found, markets: { ...found.markets, blend } };
  return `${JSON.stringify(merged, null, 2)}\n`;
}
