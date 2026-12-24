/**
 * Runs the helper's fixed rule (`decide` in lib/potosi/keeper.ts) against the
 * vault deployed on Stellar testnet, with real transactions.
 *
 * Usage: pnpm keeper --demo
 *        pnpm keeper --user <G...> --helper <name> [--once | --every <seconds>]
 *
 * Each check reads the position and the grant, decides and, when there is
 * something to do, sends `agent_topup` or `agent_repay` signed by the helper
 * identity of your CLI config. One JSON line per check goes to stdout; progress
 * goes to stderr. No language model is involved.
 *
 * --demo is a self-contained proof run with two throwaway accounts.
 *
 * Testnet only: contract IDs come from deployments/testnet.json and signing is
 * done by the `stellar` CLI. No secret passes through this script.
 */
import "./lib/keeper-resolve.ts";

// Loaded after the line above has taught `node` the app's imports.
const { main } = await import("./lib/keeper-main.ts");

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(`keeper: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  },
);
