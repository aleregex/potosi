/**
 * The parts of scripts/break-it.ts that can be tested without a network: the
 * expected limit, the verdicts, the arguments and the text it prints.
 *
 * `maxDebt` repeats lib/potosi/pricing.ts, which `node` cannot import directly.
 * tests/unit/break-it.test.ts compares the two.
 */
import { parseArgs } from "node:util";

/** One unit of an amount with 7 decimals. */
export const ONE = 10_000_000n;
export const BPS = 10_000n;

export const USAGE = `Usage: pnpm break-it [--no-admin] [--record]
  --no-admin   skip the two attacks that need the potosi-issuer identity
  --record     after a complete run, write docs/evidence/break-it.json for the app`;

export type AttackId =
  | "over-mint"
  | "lying-oracle"
  | "frozen-collateral"
  | "thieving-agent"
  | "weekend";

/** The rejections the attacks end in, as numbered in lib/potosi/errors.ts. */
export const REJECTIONS: Record<number, { name: string; why: string }> = {
  1: { name: "NotAuthorized", why: "This key is not allowed to do that." },
  4: { name: "AboveLimit", why: "Above the current limit." },
  8: {
    name: "PositionFrozen",
    why: "The bond issuer froze or clawed back this collateral. The position can still repay.",
  },
  15: { name: "AgentLimitExceeded", why: "Over the limit the owner signed for this agent." },
};

export function parseBreakItArgs(argv: string[]): { noAdmin: boolean; record: boolean; help: boolean } {
  // `pnpm break-it -- --no-admin` passes the separator through.
  const args = argv[0] === "--" ? argv.slice(1) : argv;
  const { values } = parseArgs({
    args,
    options: {
      "no-admin": { type: "boolean", default: false },
      record: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  return { noAdmin: values["no-admin"], record: values.record, help: values.help };
}

/**
 * A printed step label in the words the app uses on screen: "get dollars"
 * rather than "mint", and amounts with at least 2 decimals and no padding zeros.
 */
export function plainLabel(label: string): string {
  return label
    .replace(/^mint (?=one unit|what)/, "get ")
    .replace(/\bmints\b/g, "gets")
    .replace(/(\d+)\.(\d{7})/g, (_, whole, fraction: string) => `${whole}.${fraction.replace(/0+$/, "").padEnd(2, "0")}`);
}

/** Only a run in which every attack ran and was rejected is worth keeping. */
export function complete(results: AttackResult[], code: 0 | 1): boolean {
  return code === 0 && results.every((result) => result.status === "rejected");
}

/** Largest debt of a position: collateral x price x limit, rounded down. */
export function maxDebt(collateral: bigint, price: bigint, ltvBps: number): bigint {
  return (collateral * price * BigInt(ltvBps)) / (ONE * BPS);
}

export function show(amount: bigint): string {
  const sign = amount < 0n ? "-" : "";
  const abs = amount < 0n ? -amount : amount;
  return `${sign}${abs / ONE}.${String(abs % ONE).padStart(7, "0")}`;
}

/** The contract error a failed call names, or `null` when it names none. */
export function contractErrorCode(stderr: string): number | null {
  const code = stderr.match(/Error\(Contract, #(\d+)\)/)?.[1];
  return code === undefined ? null : Number(code);
}

export function describeRejection(code: number): string {
  const known = REJECTIONS[code];
  return known
    ? `Error(Contract, #${code}) ${known.name}: ${known.why}`
    : `Error(Contract, #${code})`;
}

export interface Check {
  what: string;
  ok: boolean;
}

/** An attack was rejected as expected only if it made checks and all held. */
export function failures(checks: Check[]): string[] {
  if (checks.length === 0) return ["nothing was checked"];
  return checks.filter((check) => !check.ok).map((check) => check.what);
}

export interface AttackResult {
  id: AttackId;
  status: "rejected" | "failed" | "skipped";
  detail: string;
}

/**
 * 0 only when every attack that had to run was rejected as expected and the
 * network was left as it was found. A skip counts as a failure unless it was
 * asked for with --no-admin.
 */
export function exitCode(results: AttackResult[], noAdmin: boolean, clean: boolean): 0 | 1 {
  const good = (result: AttackResult) =>
    result.status === "rejected" || (noAdmin && result.status === "skipped");
  const some = results.some((result) => result.status === "rejected");
  return clean && some && results.every(good) ? 0 : 1;
}

export function summary(results: AttackResult[]): string {
  const width = Math.max(...results.map((result) => result.id.length));
  return results
    .map((result) => `  ${result.id.padEnd(width)}  ${result.status.padEnd(8)}  ${result.detail}`)
    .join("\n");
}
