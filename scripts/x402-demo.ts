/**
 * A self-contained proof of the paid price API on Stellar testnet.
 *
 * Usage: pnpm x402:demo
 *
 * Creates throwaway payer, recipient and facilitator accounts in a temporary
 * CLI config directory that is deleted on exit, gets PTSI for the payer through
 * the vault, starts the server, pays for a call and tries to cheat it. It exits
 * 0 only if every expectation holds. Testnet only.
 */
import "./lib/keeper-resolve.ts";

// Loaded after the line above has taught `node` the app's imports.
const { demo } = await import("./lib/x402-demo.ts");

// Leaving through `process.exit` runs the handlers that delete the keys and stop the server.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => process.exit(130));

demo().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(`x402:demo: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  },
);
