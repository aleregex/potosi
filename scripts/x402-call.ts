/**
 * Calls the paid price API and pays for it with PTSI, on Stellar testnet.
 *
 * Usage: pnpm x402:call --identity <name> [--config-dir <dir>] [--url <url>]
 *        pnpm x402:call --throwaway [--url <url>]
 *
 * The secret key of the identity is read from the `stellar` CLI into memory to
 * sign one authorization; it is never printed or written.
 */
import "./lib/keeper-resolve.ts";

// Loaded after the line above has taught `node` the app's imports.
const { main } = await import("./lib/x402-call.ts");

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(`x402:call: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  },
);
