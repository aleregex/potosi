/**
 * The parts of scripts/keeper.ts that can be tested without a network: the
 * arguments, the rule's input built from what the CLI reads, the log line and
 * the verdict of `--demo`. The rule itself is `decide` of lib/potosi/keeper.ts.
 */
import { parseArgs } from "node:util";
import type { Position, PositionState } from "../../lib/potosi/client.ts";
import { keeperInput, type Decision, type KeeperAction, type KeeperInput } from "../../lib/potosi/keeper.ts";
import { DAY } from "../../lib/potosi/params.ts";
import { BPS, mulDivCeil, toInputValue } from "../../lib/potosi/units.ts";

export const USAGE = `Usage:
  pnpm keeper --demo [--json <file>]
      a proof run on testnet with two throwaway accounts
  pnpm keeper --user <G...> --helper <CLI identity name> [--once | --every <seconds>]
      run the helper's rule for a user who named that identity as their helper`;

export type KeeperOptions =
  | { mode: "help" }
  | { mode: "demo"; json?: string }
  /** `every` is null for a single check. */
  | { mode: "user"; user: string; helper: string; every: number | null };

export function parseKeeperArgs(argv: string[]): KeeperOptions {
  // `pnpm keeper -- --demo` passes the separator through.
  const args = argv[0] === "--" ? argv.slice(1) : argv;
  const { values } = parseArgs({
    args,
    options: {
      demo: { type: "boolean", default: false },
      json: { type: "string" },
      user: { type: "string" },
      helper: { type: "string" },
      once: { type: "boolean", default: false },
      every: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.help) return { mode: "help" };
  const { user, helper, every, once, demo, json } = values;
  if (json !== undefined && !demo) throw new Error("--json goes with --demo only");
  if (demo) {
    if (user !== undefined || helper !== undefined || every !== undefined || once) {
      throw new Error("--demo takes no other option");
    }
    return json === undefined ? { mode: "demo" } : { mode: "demo", json };
  }
  if (user === undefined || helper === undefined) throw new Error("give --demo, or --user and --helper");
  if (!/^G[A-Z2-7]{55}$/.test(user)) throw new Error("--user is not a Stellar account address (G...)");
  // The CLI would also take a secret key or a seed phrase here. Neither is
  // accepted, and neither is repeated in the message.
  if (!/^[A-Za-z0-9_-]{1,50}$/.test(helper)) {
    throw new Error("--helper takes the name of a CLI identity, never a key or a seed phrase");
  }
  if (once && every !== undefined) throw new Error("give --once or --every, not both");
  if (every !== undefined && !/^[1-9]\d{0,4}$/.test(every)) {
    throw new Error("--every takes a whole number of seconds, from 1 to 99999");
  }
  return { mode: "user", user, helper, every: every === undefined ? null : Number(every) };
}

/** What the CLI prints for each read, parsed as JSON and nothing else. */
export interface Views {
  /** vault.agent_of */
  grant: unknown;
  /** vault.position */
  position: unknown;
  /** vault.health */
  health: unknown;
  /** bond.balance of the user */
  bonds: unknown;
  /** bond.allowance from the user to the vault */
  allowance: unknown;
  /** ptsi.balance of the user */
  ptsi: unknown;
  /** price.mint_price, `null` when the price contract refuses to give one. */
  mintPrice: unknown;
  /** price.max_ltv_bps */
  maxLtvBps: unknown;
  /** price.last_report */
  lastReport: unknown;
  /** price.staleness_secs */
  stalenessSecs: unknown;
}

function fields(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`unexpected ${what}: ${JSON.stringify(value)}`);
  }
  return value as Record<string, unknown>;
}

/** The CLI prints i128 as text and smaller integers as numbers. */
function big(value: unknown, what: string): bigint {
  if (typeof value === "string" && /^-?\d+$/.test(value)) return BigInt(value);
  if (typeof value === "number" && Number.isSafeInteger(value)) return BigInt(value);
  throw new Error(`unexpected ${what}: ${JSON.stringify(value)}`);
}

const int = (value: unknown, what: string) => Number(big(value, what));

const STATES: PositionState[] = ["active", "frozen", "closed"];

export function readPosition(value: unknown): Position {
  const raw = fields(value, "position");
  const state = STATES[int(raw.state, "position.state")];
  if (state === undefined) throw new Error(`unexpected position.state: ${JSON.stringify(raw.state)}`);
  return { collateral: big(raw.collateral, "position.collateral"), debt: big(raw.debt, "position.debt"), state };
}

/** The helper the user named and the rule's input, `null` when the user named none. */
export function readViews(views: Views): { agent: string; input: KeeperInput } | null {
  if (views.grant === null) return null;
  const grant = fields(views.grant, "grant");
  const { agent } = grant;
  if (typeof agent !== "string") throw new Error("unexpected grant.agent");
  const limits = fields(grant.limits, "grant.limits");
  const now =
    int(fields(views.lastReport, "last report").timestamp, "report time") + int(views.stalenessSecs, "staleness");
  const today = Math.floor(now / DAY);
  const usedToday = (counter: unknown, what: string) => {
    const raw = fields(counter, what);
    return int(raw.day, `${what}.day`) === today ? big(raw.used, `${what}.used`) : 0n;
  };
  const health = fields(views.health, "health");
  if (typeof health.frozen !== "boolean") throw new Error("unexpected health.frozen");
  const mintPrice = views.mintPrice === null ? null : big(views.mintPrice, "mint price");

  const input = keeperInput({
    status: {
      agent,
      limits: {
        maxPerOp: big(limits.max_per_op, "max_per_op"),
        maxPerDay: big(limits.max_per_day, "max_per_day"),
        expiresAt: int(limits.expires_at, "expires_at"),
      },
      addedToday: usedToday(grant.topups, "grant.topups"),
      repaidToday: usedToday(grant.repayments, "grant.repayments"),
      allowance: big(views.allowance, "allowance"),
    },
    position: readPosition(views.position),
    balances: { bond: big(views.bonds, "bond balance"), ptsi: big(views.ptsi, "PTSI balance") },
    // The rule reads nothing else of these two.
    price: { mintPrice, maxLtvBps: int(views.maxLtvBps, "max_ltv_bps"), now } as Parameters<
      typeof keeperInput
    >[0]["price"],
    health: { frozen: health.frozen } as Parameters<typeof keeperInput>[0]["health"],
  });
  return { agent, input };
}

/** Debt as a share of the limit in basis points, rounded up. `null` with no limit. */
export function shareBps(debt: bigint, limit: bigint): number | null {
  return limit > 0n ? Number(mulDivCeil(debt, BPS, limit)) : null;
}

/** One check: what was read, what was decided and what came of it. */
export interface CheckRecord {
  time: string;
  user: string;
  helper: string;
  /** `null` when nothing was read, or there is no grant for this helper. */
  input: KeeperInput | null;
  decision: Decision;
  hash: string | null;
  error: string | null;
  /** Set when the check failed because testnet gave no answer. */
  unanswered?: boolean;
}

/**
 * The useful part of a failed call on one line: why first, then what was
 * called. The CLI's message starts with the whole command, too long to keep.
 */
export function shortError(message: string): string {
  const [first, ...rest] = message.split("\n").map((line) => line.trim()).filter(Boolean);
  if (rest.length === 0) return (first ?? "").slice(0, 300);
  const why = rest.filter((line) => /error|fail|timeout|timed out/i.test(line));
  const call = first.match(/ -- (\S+)/)?.[1] ?? first.slice(0, 80);
  return `${(why.length > 0 ? why : rest).join(" ").slice(0, 300)} (${call})`;
}

/** A record as one line of JSON. Amounts and prices are decimal text. */
export function logLine(record: CheckRecord): string {
  const { time, user, helper, input, decision, hash, error } = record;
  const inputs = input && {
    collateral: toInputValue(input.collateral),
    debt: toInputValue(input.debt),
    price: input.price === null ? null : toInputValue(input.price),
    ltvBps: input.ltvBps,
    freeBonds: toInputValue(input.freeBonds),
    allowance: toInputValue(input.allowance),
    ptsi: toInputValue(input.ptsi),
    canAddBonds: input.canAddBonds,
    maxPerOp: toInputValue(input.maxPerOp),
    leftToAdd: toInputValue(input.leftToAdd),
    leftToRepay: toInputValue(input.leftToRepay),
    now: input.now,
    expiresAt: input.expiresAt,
  };
  const { action, reason } = decision;
  return JSON.stringify({
    time,
    user,
    helper,
    inputs,
    decision: action?.kind ?? "none",
    amount: action ? toInputValue(action.amount) : null,
    reason,
    hash,
    error,
  });
}

/** What `--demo` found in one of its checks. */
export interface DemoCheck {
  action: KeeperAction | null;
  hash: string | null;
  error: string | null;
}

export interface DemoFindings {
  first: DemoCheck & { shareAfterBps: number | null };
  second: DemoCheck;
  capped: DemoCheck & { cap: bigint };
}

/** The debt share the first action must reach: the rule's target, plus one basis point of price movement. */
export const DEMO_MAX_SHARE_BPS = 8_501;

/** What `--demo` did not show. It passes only when the list is empty. */
export function demoFailures({ first, second, capped }: DemoFindings): string[] {
  const failures: string[] = [];
  const sent = (check: DemoCheck) => check.action !== null && check.hash !== null && check.error === null;
  if (!sent(first)) failures.push("the first check did not act");
  else if (first.shareAfterBps === null || first.shareAfterBps > DEMO_MAX_SHARE_BPS) {
    failures.push("the debt share after the first action is above 85.01%");
  }
  if (second.action !== null || second.hash !== null || second.error !== null) {
    failures.push("the second check did not leave things as they were");
  }
  if (!sent(capped) || capped.action?.amount !== capped.cap) {
    failures.push("the capped action did not equal the most per action");
  }
  return failures;
}
