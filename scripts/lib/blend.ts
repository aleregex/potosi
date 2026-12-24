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
  1220: "ExceededSupplyCap",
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

/**
 * The pool's health factor, 7 decimals, for one asset as collateral and one as
 * debt, both priced at the same value; `null` with no debt. The pool refuses a
 * request that would leave it under 1.00001.
 */
export function healthFactor(
  collateral: bigint,
  cFactor: bigint,
  debt: bigint,
  lFactor: bigint,
): bigint | null {
  if (debt === 0n) return null;
  return (((collateral * cFactor) / ONE) * ONE) / divCeil(debt * ONE, lFactor);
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

/** The most claims this setup makes of Blend's faucet, counting all it ever made. */
export const MAX_CLAIMS = 40;

export interface ClaimState {
  /** Claims made so far, by this setup and earlier ones. */
  made: number;
  /** LP tokens the BLND and USDC held now would become, and how many are still needed. */
  planned: bigint;
  missing: bigint;
  /** USDC held, and how much of it must be left over to lend. */
  usdc: bigint;
  usdcToLend: bigint;
  /** About the LP tokens one more claim gives. */
  perClaim: bigint;
}

/** Whether to ask the faucet again, stop, or give up at the cap. */
export function claimDecision(state: ClaimState, cap = MAX_CLAIMS): "claim" | "enough" | "cap" {
  // 1% over what is missing, because the plan is an estimate.
  const backstop = state.missing <= 0n || state.planned * 100n >= state.missing * 101n;
  if (backstop && state.usdc >= state.usdcToLend) return "enough";
  // Claims that could not fill the backstop even all together are not made.
  const reachable = state.planned + state.perClaim * BigInt(Math.max(cap - state.made, 0));
  return state.made >= cap || (!backstop && reachable < state.missing) ? "cap" : "claim";
}

/**
 * Claims one at a time until `next` says enough, pausing between claims. A
 * claim that fails ends the collection at once: the faucet is not asked again.
 */
export async function collectClaims(steps: {
  next: () => ReturnType<typeof claimDecision>;
  claim: () => Promise<void>;
  pause: () => void;
}): Promise<number> {
  let claimed = 0;
  for (;;) {
    const decision = steps.next();
    if (decision === "enough") return claimed;
    if (decision === "cap") {
      throw new Error(`the limit of ${MAX_CLAIMS} faucet claims is not enough for what is missing`);
    }
    if (claimed > 0) steps.pause();
    await steps.claim();
    claimed++;
  }
}

// --------------------------------------------------------------------- record

export interface Claim {
  /** The throwaway account that asked. */
  account: string;
  tx: string;
}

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
  /** Reserve settings as read back from the pool, with the index of each. */
  reserves?: Record<string, Record<string, number | string | boolean>>;
  /** LP tokens deposited in the pool's backstop, as a decimal string. */
  backstopLp?: string;
  /** Claims of Blend's faucet, in order. */
  claims?: Claim[];
  /** Transaction hashes of the setup, by step. */
  transactions: Record<string, string>;
}

type Superseded = Partial<BlendMarket> & { transactions?: Record<string, string> };

type Deployment = Record<string, unknown> & {
  markets?: Record<string, unknown>;
  superseded?: { markets?: Superseded[] };
};

export function readBlend(current: string): BlendMarket | undefined {
  return (JSON.parse(current) as Deployment).markets?.blend as BlendMarket | undefined;
}

/** The entries of `superseded.markets` that are Blend's. */
export function supersededBlend(current: string): Superseded[] {
  const listed = (JSON.parse(current) as Deployment).superseded?.markets ?? [];
  return listed.filter((entry) => entry.poolFactory !== undefined);
}

/** Every faucet claim the file knows of, including those of replaced pools. */
export function claimsMade(current: string): number {
  const old = supersededBlend(current).map(
    (entry) =>
      entry.claims?.length ??
      Object.keys(entry.transactions ?? {}).filter((step) => step.startsWith("faucet")).length,
  );
  return old.reduce((sum, count) => sum + count, readBlend(current)?.claims?.length ?? 0);
}

/**
 * As `mergeMarket` does for Soroswap: an entry for another PTSI is replaced,
 * and listed under `superseded.markets` if it had a pool.
 */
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
  const merged: Deployment = { ...found, markets: { ...found.markets, blend } };
  if (before?.pool && !kept) {
    const listed = found.superseded?.markets ?? [];
    merged.superseded = { ...found.superseded, markets: [...listed, before] };
  }
  return `${JSON.stringify(merged, null, 2)}\n`;
}
