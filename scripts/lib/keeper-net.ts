/**
 * One check of the helper against testnet: read, `decide`, act. Reads,
 * signatures and submissions go through the `stellar` CLI, as in break-it.
 */
import { decide } from "../../lib/potosi/keeper.ts";
import { formatAmount } from "../../lib/potosi/units.ts";
import { contractErrorCode } from "./break-it.ts";
import { BOND, PRICE, PTSI, send, VAULT, view, type Signer } from "./break-it-net.ts";
import { readViews, type CheckRecord, type Views } from "./keeper.ts";

/** A refusal of the price contract means there is no price. Any other failure is an error. */
function mintPrice(): unknown {
  try {
    return view(PRICE, "mint_price");
  } catch (error) {
    if (error instanceof Error && contractErrorCode(error.message) !== null) return null;
    throw error;
  }
}

export function readState(user: string) {
  const views: Views = {
    grant: view(VAULT, "agent_of", "--user", user),
    position: view(VAULT, "position", "--user", user),
    health: view(VAULT, "health"),
    bonds: view(BOND, "balance", "--account", user),
    allowance: view(BOND, "allowance", "--owner", user, "--spender", VAULT),
    ptsi: view(PTSI, "balance", "--account", user),
    mintPrice: mintPrice(),
    maxLtvBps: view(PRICE, "max_ltv_bps"),
    lastReport: view(PRICE, "last_report"),
    stalenessSecs: view(PRICE, "staleness_secs"),
  };
  return readViews(views);
}

/** The useful part of a failed call: what failed and why, on one line. */
function short(message: string): string {
  const lines = message.split("\n").map((line) => line.trim());
  const why = lines.find((line) => /error|timeout/i.test(line) && line !== lines[0]);
  return [lines[0], why].filter(Boolean).join(" ").slice(0, 300);
}

/**
 * Reads the position, decides and, when there is something to do, sends it
 * signed by the helper. It never throws: on any error it does nothing more and
 * says so. Nothing is remembered between checks, so the next one decides from
 * what the network then says, also when it is unknown whether this one's
 * transaction was applied.
 */
export function check(user: string, helper: Signer, print: (line: string) => void): CheckRecord {
  const record: CheckRecord = {
    time: new Date().toISOString(),
    user,
    helper: helper.address,
    input: null,
    decision: { action: null, reason: "The check failed, so the helper does nothing." },
    hash: null,
    error: null,
  };
  const nothing = (reason: string) => ({ ...record, decision: { action: null, reason } });
  try {
    const state = readState(user);
    if (!state) return nothing("The user has not named a helper, so it does nothing.");
    if (state.agent !== helper.address) return nothing("The user named another helper, so this one does nothing.");
    record.input = state.input;
    record.decision = decide(state.input);
    const { action } = record.decision;
    if (!action) return record;
    record.hash = send(
      `the helper: agent_${action.kind} ${formatAmount(action.amount, { maxDecimals: 7 })}`,
      VAULT,
      helper,
      [`agent_${action.kind}`, "--agent", helper.address, "--user", user, "--amount", `${action.amount}`],
      print,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // A signed transaction may be applied although the call failed: keep its hash.
    record.hash = message.match(/Signing transaction: ([0-9a-f]{64})/)?.[1] ?? null;
    record.error = short(message);
  }
  return record;
}
