/**
 * One round of the hosted helper on Stellar testnet: finds the users who named
 * it, runs the rule of `pnpm keeper` once for each and sends at most one
 * `agent_topup` or `agent_repay` per user (docs/agent.md).
 *
 * Usage: pnpm helper [--out <file>]
 *
 *   --out   also writes the round there as JSON
 *
 * One JSON line per check goes to stdout; progress goes to stderr. On GitHub it
 * adds a table to the page of the run (GITHUB_STEP_SUMMARY). The helper's
 * address is `helper.address` of deployments/testnet.json: while there is none
 * it does nothing. The `stellar` CLI signs with its identity
 * potosi-hosted-helper, which has to be that address. No secret passes through
 * this script.
 *
 * Exit status: 0 when every check ended well, also with nobody to look after; 1
 * when one failed, after all the others were made.
 */
import "./lib/keeper-resolve.ts";
import "./lib/json-modules.ts";

// After the hooks above, which let lib/potosi load.
const { main } = await import("./lib/helper-main.ts");
const { reasonOf } = await import("./lib/reason.ts");

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(`helper: ${reasonOf(error)}`);
    process.exit(1);
  },
);
