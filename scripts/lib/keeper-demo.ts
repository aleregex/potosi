/**
 * `pnpm keeper --demo`: two throwaway accounts, a position close to its limit,
 * and three checks of the helper's rule with real transactions. It undoes the
 * position and the permission at the end. Both keys live in a temporary CLI
 * config directory that is deleted on exit.
 */
import { allowanceFor } from "../../lib/potosi/keeper.ts";
import { maxDebt } from "../../lib/potosi/pricing.ts";
import { BPS, formatBps, mulDivFloor } from "../../lib/potosi/units.ts";
import type { KeeperReport } from "./attack-run.ts";
import { ONE, show } from "./break-it.ts";
import { latestLedger } from "./break-it-agent.ts";
import { account, BOND, position, Run, send, VAULT, type Signer } from "./break-it-net.ts";
import { deposit, mintCall, terms } from "./break-it-terms.ts";
import { demoFailures, logLine, shareBps, type CheckRecord } from "./keeper.ts";
import { check, readState } from "./keeper-net.ts";

/** Bonds the owner locks, and bonds they keep free for the helper. */
const LOCKED = 1_000n * ONE;
const FREE = 300n * ONE;
/** The debt taken: close under the limit, above the 95% at which the helper acts. */
const DEBT_SHARE_BPS = 9_700n;
const WIDE = { maxPerOp: 200n * ONE, maxPerDay: 400n * ONE };
const NARROW = { maxPerOp: 10n * ONE, maxPerDay: 400n * ONE };
const LIFETIME_SECS = 3_600;
/** About a day of ledgers, for the bond allowance. */
const ALLOWANCE_LEDGERS = 17_280;

/** The debt at `DEBT_SHARE_BPS` of the limit of the collateral now. */
function closeToLimit(collateral: bigint): bigint {
  const { price, ltv } = terms();
  return mulDivFloor(maxDebt(collateral, price, ltv), DEBT_SHARE_BPS, BPS);
}

const share = (bps: number | null) => (bps === null ? "no limit" : formatBps(bps));

/** The debt as a share of the limit, from what the network says now. */
function readShare(user: string): number | null {
  const input = readState(user)?.input;
  if (!input || input.price === null) return null;
  return shareBps(input.debt, maxDebt(input.collateral, input.price, input.ltvBps));
}

function grant(owner: Signer, helper: Signer, limits: typeof WIDE): number {
  const expiresAt = Math.floor(Date.now() / 1_000) + LIFETIME_SECS;
  const signed = JSON.stringify({
    max_per_op: `${limits.maxPerOp}`,
    max_per_day: `${limits.maxPerDay}`,
    expires_at: expiresAt,
  });
  send(
    `setup: the owner names the helper, at most ${show(limits.maxPerOp)} per action`,
    VAULT,
    owner,
    ["set_agent", "--user", owner.address, "--agent", helper.address, "--limits", signed],
  );
  return expiresAt;
}

async function approve(owner: Signer, amount: bigint): Promise<void> {
  const until = amount === 0n ? 0 : (await latestLedger()) + ALLOWANCE_LEDGERS;
  send(`setup: the owner allows the vault ${show(amount)} TBOND`, BOND, owner, [
    ...["approve", "--owner", owner.address, "--spender", VAULT],
    ...["--amount", `${amount}`, "--live_until_ledger", `${until}`],
  ]);
}

/** One check, printed. */
function run(title: string, owner: Signer, helper: Signer, report: KeeperReport) {
  console.log(`\n=== ${title}`);
  const record: CheckRecord = check(owner.address, helper, (line) => console.log(line));
  const { input, decision, hash, error } = record;
  const before =
    input && input.price !== null ? shareBps(input.debt, maxDebt(input.collateral, input.price, input.ltvBps)) : null;
  const action = decision.action ? `${decision.action.kind} ${show(decision.action.amount)}` : "nothing";
  console.log(`  decision: ${action}`);
  console.log(`  reason: ${decision.reason}`);
  console.log(`  log: ${logLine(record)}`);
  if (error) console.log(`  ERROR: ${error}`);
  const after = readShare(owner.address);
  console.log(`  debt as a share of the limit: before ${share(before)}, after ${share(after)}`);
  const unanswered = record.unanswered === true;
  report.checks.push({ title, decision: action, reason: decision.reason, hash, error, unanswered });
  return { action: decision.action, hash, error, shareAfterBps: after };
}

/** Leaves no debt, no collateral and no permission behind. */
async function tidy(owner: Signer): Promise<void> {
  console.log("\n=== tidying up");
  send("the owner revokes the helper", VAULT, owner, ["revoke_agent", "--user", owner.address]);
  await approve(owner, 0n);
  const { debt } = position(owner.address);
  if (debt > 0n) {
    send("the owner repays the whole debt", VAULT, owner, [
      ...["repay", "--user", owner.address, "--amount", `${debt}`],
    ]);
  }
  const { collateral } = position(owner.address);
  if (collateral > 0n) {
    send("the owner withdraws the collateral", VAULT, owner, [
      ...["withdraw", "--user", owner.address, "--amount", `${collateral}`],
    ]);
  }
}

/** Fills `report` as it goes, so that a run cut short still says what it did. */
export async function demo(report: KeeperReport): Promise<number> {
  // Keeps every transaction sent from here on.
  report.steps = new Run().steps;
  try {
    terms();
  } catch (error) {
    throw new Error(
      "the price contract gives no mint price, probably because the test oracle readings expired.\n" +
        (error as Error).message,
    );
  }
  console.log("Accounts");
  const owner = account("owner");
  const helper = account("helper");

  console.log("\nSetup");
  deposit(owner, LOCKED, FREE);
  send("setup: the owner takes dollars up to 97% of the limit", VAULT, owner, mintCall(owner.address, closeToLimit(LOCKED)));
  const expiresAt = grant(owner, helper, WIDE);
  await approve(owner, allowanceFor({ maxPerDay: WIDE.maxPerDay, expiresAt }, Math.floor(Date.now() / 1_000)));

  const first = run("first check: the debt is close to the limit", owner, helper, report);
  const second = run("second check: nothing to do", owner, helper, report);

  console.log("\nSetup for the cap: more debt, and a small most-per-action");
  const { collateral, debt } = position(owner.address);
  const more = closeToLimit(collateral) - debt;
  send("setup: the owner takes more dollars, up to 97% of the limit", VAULT, owner, mintCall(owner.address, more));
  grant(owner, helper, NARROW);
  const capped = run("third check: the most per action is 10 bonds", owner, helper, report);

  const failures = demoFailures({ first, second, capped: { ...capped, cap: NARROW.maxPerOp } });
  report.failures = failures;
  await tidy(owner);

  console.log(failures.length === 0 ? "\nkeeper --demo: PASSED" : `\nkeeper --demo: FAILED\n  ${failures.join("\n  ")}`);
  return failures.length === 0 ? 0 : 1;
}
