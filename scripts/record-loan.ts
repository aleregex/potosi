/**
 * Saves the last complete loan made on testnet in docs/evidence/last-loan.json,
 * the one the app's proof page shows, marked as recorded, when it cannot read
 * the network.
 *
 * Usage: pnpm record:loan
 *
 * It only reads: the vault's events, through the app's own client. No key.
 * Exit status: 0 when it was saved, 1 when there is none or testnet does not
 * answer.
 */
import { writeFileSync } from "node:fs";
import "./lib/keeper-resolve.ts";
import "./lib/json-modules.ts";

// After the hooks above, which let lib/potosi load.
const { readLastLoan } = await import("../lib/potosi/soroban/last-loan.ts");
const { recordOf } = await import("../lib/potosi/loan.ts");
const { TESTNET_DEPLOYMENT, transactionUrl } = await import("../lib/potosi/soroban/deployment.ts");

const PATH = "docs/evidence/last-loan.json";

try {
  const { loan } = await readLastLoan();
  if (loan === null) throw new Error("no complete loan in the events the network still has");
  const record = recordOf(loan, TESTNET_DEPLOYMENT.vault, new Date().toISOString());
  writeFileSync(new URL(`../${PATH}`, import.meta.url), `${JSON.stringify(record, null, 2)}\n`);
  for (const { kind, hash } of loan.steps) console.log(`${kind.padEnd(8)} ${transactionUrl(hash)}`);
  console.log(`recorded in ${PATH}`);
} catch (error) {
  console.error(`record-loan: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
