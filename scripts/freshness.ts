/**
 * How often USTRY's real price sources would have been recent enough for the
 * price contract, for each age limit. See docs/freshness.md.
 *
 * Usage: pnpm freshness [--offline | --update]
 *
 *   (nothing)   recompute the table, and read 10 days again from mainnet
 *   --offline   recompute the table and the page from the committed files, no network
 *   --update    read the market feed up to the last value in accrual-history.json
 *               and rewrite the committed files; run pnpm accrual --update before
 *
 * Exit status: 0 when everything matches, 1 when it does not, 2 on an error.
 * Mainnet is only read: no key, nothing signed, nothing sent.
 */
import "./lib/keeper-resolve.ts";

// After the hook above, which lets lib/potosi load.
const { main } = await import("./lib/freshness-main.ts");
try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  console.error(`freshness: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 2;
}

export {};
