/**
 * Replays the price contract's accrual over the real history of USTRY's
 * official value, read from Stellar mainnet. See docs/accrual.md.
 *
 * Usage: pnpm accrual [--offline | --latest | --update] [--expect name=value]...
 *
 *   (nothing)   read the recorded ledgers again and compare with the committed history
 *   --offline   recompute the page and the chart from the committed history, no network
 *   --latest    print the newest official value
 *   --update    walk the whole history again and rewrite the committed files
 *   --expect    with --offline: fail unless a computed figure has this value
 *
 * Exit status: 0 when everything matches, 1 when it does not, 2 on an error.
 * Mainnet is only read: no key, nothing signed, nothing sent.
 */
import "./lib/keeper-resolve.ts";

// After the hook above, which lets lib/potosi load.
const { main } = await import("./lib/accrual-main.ts");
try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  console.error(`accrual: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 2;
}

export {};
