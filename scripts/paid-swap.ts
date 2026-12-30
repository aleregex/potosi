/**
 * Swaps PTSI for the test USDC of the testnet Soroswap pool, signed by a
 * `stellar` CLI identity of your own. The app has no swap, so this is the
 * payee's step of docs/markets.md.
 *
 * Usage: pnpm paid:swap --identity <name> --amount <PTSI> [--config-dir <folder>]
 *
 * Testnet only. The identity is named; the key stays with the CLI.
 */
import { parseArgs } from "node:util";

try {
  const { values } = parseArgs({ options: { identity: { type: "string" }, amount: { type: "string" }, "config-dir": { type: "string" } } });
  if (!values.identity || !values.amount) throw new Error("usage: pnpm paid:swap --identity <name> --amount <PTSI>");
  const { signerNamed, swapPtsi } = await import("./lib/paid-swap.ts");
  const where = values["config-dir"] === undefined ? [] : ["--config-dir", values["config-dir"]];
  const signer = signerNamed(values.identity, where);
  console.log(`account ${signer.address}`);
  swapPtsi(signer, values.amount);
} catch (error) {
  console.error(`paid-swap: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
