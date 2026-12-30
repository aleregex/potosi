/**
 * Checks the recorded evidence of this repository against itself, without a
 * network, and prints one line per check.
 *
 * Usage: pnpm judge [--live] [--tests] [--json]
 *
 *   --live   then compare the evidence with Stellar testnet over HTTPS, and
 *            check the addresses and transactions linked from README.md,
 *            docs/running.md and the live site's /proof page
 *   --tests  also run the app's tests (pnpm test) and compare how many pass with
 *            the recorded count; without it no test is run, only the record of
 *            the last run is held against the files
 *   --json   print the results as JSON
 *
 * Needs Node and the installed packages: no Rust, no `stellar` CLI, no wallet
 * and no key. Without --live it makes no request at all.
 *
 * Exit status: 0 when every check passed, 1 when one did not, 2 for wrong
 * arguments. POTOSI_HORIZON_URL, POTOSI_RPC_URL and POTOSI_SITE_URL replace the
 * addresses that --live asks.
 */
import { parseArgs } from "node:util";
import "./lib/keeper-resolve.ts";
import "./lib/json-modules.ts";

function options(): { live?: boolean; tests?: boolean; json?: boolean } {
  try {
    return parseArgs({ options: { live: { type: "boolean" }, tests: { type: "boolean" }, json: { type: "boolean" } } }).values;
  } catch (error) {
    console.error(`judge: ${(error as Error).message}`);
    process.exit(2);
  }
}

const { live, tests, json = false } = options();
// After the hooks above, which let lib/potosi load.
const { runChecks } = await import("./lib/judge-checks.ts");
const { render } = await import("./lib/judge-report.ts");

const report = await runChecks({ live, tests }, json ? () => {} : (line) => console.log(line));
console.log(json ? JSON.stringify(report, null, 2) : render(report));
process.exitCode = report.passed ? 0 : 1;
