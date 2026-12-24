/**
 * USDC from Ethereum Sepolia to Stellar testnet with Circle's CCTP.
 *
 * Usage: pnpm cctp status | send --amount <usdc> [--to <...>] [--fast] | resume
 *
 * Needs `cast` (Foundry), the `stellar` CLI and a network. Testnets only.
 * See docs/cctp.md.
 */
import { main } from "./lib/cctp-main.ts";

// Leaving through `process.exit` runs the handlers that delete the keystore and the lock.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => process.exit(130));

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(`cctp: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  },
);
