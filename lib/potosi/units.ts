/**
 * Fixed-point helpers. Every amount and every price in Potosí uses 7 decimals,
 * stored as a bigint (the contracts use i128).
 */

export const DECIMALS = 7;
export const SCALE = 10_000_000n;
export const BPS = 10_000n;

/** floor(a * b / c). All rounding in the vault's favor is built from this and its ceiling twin. */
export function mulDivFloor(a: bigint, b: bigint, c: bigint): bigint {
  if (c <= 0n) throw new RangeError("mulDivFloor: divisor must be positive");
  if (a < 0n || b < 0n) throw new RangeError("mulDivFloor: operands must not be negative");
  return (a * b) / c;
}

/** ceil(a * b / c). */
export function mulDivCeil(a: bigint, b: bigint, c: bigint): bigint {
  if (c <= 0n) throw new RangeError("mulDivCeil: divisor must be positive");
  if (a < 0n || b < 0n) throw new RangeError("mulDivCeil: operands must not be negative");
  const product = a * b;
  return product === 0n ? 0n : (product - 1n) / c + 1n;
}

const AMOUNT_PATTERN = /^\d+(\.\d{1,7})?$/;

/**
 * Parses a decimal string typed by a person ("1,250.5") into 7-decimal units.
 * Returns null when the text is not a plain non-negative number or has more
 * than 7 decimals. Nothing is rounded silently.
 */
export function parseAmount(text: string): bigint | null {
  const cleaned = text.trim().replace(/,/g, "");
  if (!AMOUNT_PATTERN.test(cleaned)) return null;
  const [whole, fraction = ""] = cleaned.split(".");
  return BigInt(whole) * SCALE + BigInt(fraction.padEnd(DECIMALS, "0"));
}

export interface FormatOptions {
  /** Decimals always shown. Default 2. */
  minDecimals?: number;
  /** Decimals shown at most; extra digits are cut, never rounded up. Default 2. */
  maxDecimals?: number;
}

/** Formats 7-decimal units as text with thousands separators. Truncates, never rounds up. */
export function formatAmount(value: bigint, options: FormatOptions = {}): string {
  const minDecimals = options.minDecimals ?? 2;
  const maxDecimals = Math.max(minDecimals, Math.min(options.maxDecimals ?? 2, DECIMALS));
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const whole = (absolute / SCALE).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  let fraction = (absolute % SCALE).toString().padStart(DECIMALS, "0").slice(0, maxDecimals);
  while (fraction.length > minDecimals && fraction.endsWith("0")) fraction = fraction.slice(0, -1);
  const body = fraction.length > 0 ? `${whole}.${fraction}` : whole;
  return negative ? `-${body}` : body;
}

/** Plain decimal text without separators, suitable for putting back into an input. */
export function toInputValue(value: bigint): string {
  return formatAmount(value, { minDecimals: 0, maxDecimals: DECIMALS }).replace(/,/g, "");
}

/** Basis points as a percentage, e.g. 8850 -> "88.5%". */
export function formatBps(bps: number): string {
  const text = (bps / 100).toFixed(2).replace(/\.?0+$/, "");
  return `${text}%`;
}
