/** Thieving agent: the key a user gave limited permission to tries to do more. */
import { ONE, show } from "./break-it.ts";
import {
  account,
  amountOf,
  balance,
  BOND,
  position,
  PTSI,
  Run,
  send,
  unsigned,
  VAULT,
  view,
  type Signer,
} from "./break-it-net.ts";
import { deposit, mintCall } from "./break-it-terms.ts";

const PER_OPERATION = 10n * ONE;
const PER_DAY = 100n * ONE;
const ALLOWANCE = 50n * ONE;
/** About a day of ledgers, for the bond allowance. */
const ALLOWANCE_LEDGERS = 17_280;

/** Everything the agent could try to move, as one comparable line. */
function snapshot(user: Signer, agent: Signer, other: Signer): string {
  const of = (who: Signer) => {
    const { collateral, debt } = position(who.address);
    return {
      bonds: `${balance(BOND, who.address)}`,
      ptsi: `${balance(PTSI, who.address)}`,
      collateral: `${collateral}`,
      debt: `${debt}`,
    };
  };
  const allowance = amountOf(BOND, "allowance", "--owner", user.address, "--spender", VAULT);
  return JSON.stringify({
    user: of(user),
    agent: of(agent),
    other: of(other),
    allowance: `${allowance}`,
    grant: view(VAULT, "agent_of", "--user", user.address),
  });
}

export async function latestLedger(): Promise<number> {
  const response = await fetch("https://horizon-testnet.stellar.org/", {
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`testnet Horizon answered ${response.status}`);
  return ((await response.json()) as { history_latest_ledger: number }).history_latest_ledger;
}

export async function thievingAgent(run: Run): Promise<void> {
  const user = account("owner");
  const agent = account("agent");
  const other = account("other");
  deposit(user, 200n * ONE, 100n * ONE);
  send("setup: the owner mints 150 PTSI", VAULT, user, mintCall(user.address, 150n * ONE));
  deposit(other, 100n * ONE);

  const limits = JSON.stringify({
    max_per_op: `${PER_OPERATION}`,
    max_per_day: `${PER_DAY}`,
    expires_at: Math.floor(Date.now() / 1000) + 3_600,
  });
  const grant = ["set_agent", "--user", user.address, "--agent", agent.address];
  send("setup: the owner names the agent, 10 per operation", VAULT, user, [
    ...grant,
    ...["--limits", limits],
  ]);
  send("setup: the owner allows the vault 50 TBOND", BOND, user, [
    ...["approve", "--owner", user.address, "--spender", VAULT],
    ...["--amount", `${ALLOWANCE}`],
    ...["--live_until_ledger", `${(await latestLedger()) + ALLOWANCE_LEDGERS}`],
  ]);

  const topup = (target: Signer, amount: bigint) => [
    ...["agent_topup", "--agent", agent.address, "--user", target.address],
    ...["--amount", `${amount}`],
  ];
  const started = position(user.address);
  send("allowed: the agent tops up 10 bonds", VAULT, agent, topup(user, PER_OPERATION));
  run.check(
    position(user.address).collateral === started.collateral + PER_OPERATION,
    "the allowed top-up did not happen",
  );

  const before = snapshot(user, agent, other);
  const amount = ["--amount", `${ONE}`];
  const theft: [string, string[]][] = [
    ["the agent mints 1 PTSI of the owner's debt", ["mint", "--user", user.address, ...amount]],
    ["the agent withdraws 1 bond of the owner", ["withdraw", "--user", user.address, ...amount]],
    [
      "the agent pays itself 1 PTSI from the owner's position",
      ["pay", "--user", user.address, "--to", agent.address, ...amount],
    ],
  ];
  for (const [what, call] of theft) await unsigned(run, what, agent, call);

  const tooMuch = PER_OPERATION + ONE;
  run.rejected(
    `the agent tops up ${show(tooMuch)} bonds, above its limit per operation`,
    15,
    agent,
    topup(user, tooMuch),
  );
  run.rejected("the agent acts on another user, who did not name it", 1, agent, topup(other, ONE));

  const after = snapshot(user, agent, other);
  run.check(after === before, `balances or positions changed: ${before} then ${after}`);
  if (after === before) {
    console.log("  balances, positions, allowance and counters: unchanged to the unit");
  }
  send("the owner revokes the agent", VAULT, user, ["revoke_agent", "--user", user.address]);
}
