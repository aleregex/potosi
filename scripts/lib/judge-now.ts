/**
 * Whether somebody with free bonds could get dollars at this moment, from what
 * the contracts answer. It is the question a recorded loan cannot answer: the
 * price sources go stale twelve hours after the job that refreshes them stops.
 */
import { HOUR } from "../../lib/potosi/params.ts";
import { ErrorCode } from "../../lib/potosi/errors.ts";
import { formatAmount } from "../../lib/potosi/units.ts";

export interface Now {
  /** `mint_price()`: the price with 7 decimals, or the contract's error. */
  mintPrice: { value: bigint } | { code: number | null; reason: string };
  /** `max_ltv_bps()`: 0 when the official value is too old. */
  limitBps: number;
  /** Seconds since the official value. */
  officialAge: number;
  sources: { name: string; age: number | null }[];
  /** The price contract's own settings. */
  maxAgeSecs: number;
  minSources: number;
  paused: boolean;
  exitOnly: boolean;
  frozen: boolean;
  /** Bonds the issuer took that nobody has paid for. */
  unbooked: bigint;
  /** What the total cap still allows. */
  capLeft: bigint;
}

const hours = (secs: number) => `${(secs / HOUR).toFixed(1)} h`;

/** The ages of the readings, and what the contract asks of them. */
function readings({ sources, maxAgeSecs, minSources }: Now): string {
  const ages = sources.map(({ name, age }) => `${name} ${age === null ? "has none" : hours(age)}`).join(", ");
  return `ages of the price readings: ${ages}; at least ${minSources} must be ${hours(maxAgeSecs)} old or less`;
}

/** Everything that would refuse a new loan now. Empty when nothing would. */
export function whyNoLoan(now: Now): string[] {
  const { mintPrice, limitBps, officialAge, paused, exitOnly, frozen, unbooked, capLeft } = now;
  const problems: string[] = [];
  if ("reason" in mintPrice) {
    const name = Object.entries(ErrorCode).find(([, code]) => code === mintPrice.code)?.[0];
    problems.push(`the price contract gives no price for new dollars (${name ? `${name}, ${mintPrice.code}` : mintPrice.reason}); ${readings(now)}`);
  }
  if (limitBps === 0) problems.push(`the official value is ${hours(officialAge)} old, too old for new dollars`);
  if (paused) problems.push("the vault is paused");
  if (exitOnly) problems.push("the vault only allows exits");
  if (frozen) problems.push("the bond's issuer has frozen the vault");
  if (unbooked > 0n) problems.push("bonds are missing from the vault and the loss is not booked");
  if (capLeft <= 0n) problems.push("the vault's total cap is full");
  return problems;
}

export function describeNow(now: Now): string {
  const price = "value" in now.mintPrice ? formatAmount(now.mintPrice.value, { minDecimals: 4, maxDecimals: 4 }) : "none";
  return `at $${price} a bond, up to ${now.limitBps / 100}% of it; ${readings(now)}; official value ${hours(now.officialAge)} old. Asked by simulation: no loan was made`;
}
