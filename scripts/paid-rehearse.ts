/**
 * Proves the tooling of docs/markets.md, "PTSI used as a dollar by two people",
 * on testnet with two throwaway accounts: the payer pays with the vault's `pay`,
 * as the app's Pay screen does, the payee swaps with the code of `pnpm
 * paid:swap`, and the same reading and checks as `pnpm paid:record` and `pnpm
 * judge` look at what the ledger kept.
 *
 * Usage: pnpm paid:rehearse [--record-rehearsal]
 *
 *   --record-rehearsal  also write docs/evidence/paid-rehearsal.json
 *
 * Without it the record goes to a temporary folder. It is never the evidence:
 * nobody here is a person, and docs/evidence/paid-as-a-dollar.json is not
 * touched. The accounts are funded by Friendbot and kept in a temporary CLI
 * config directory that is deleted on exit. Needs the `stellar` CLI, the pool
 * and a fresh test price.
 */
import "./lib/keeper-resolve.ts";
import "./lib/json-modules.ts";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

// After the hooks above, which let lib/potosi load.
const { account, send, VAULT } = await import("./lib/break-it-net.ts");
const { ensureBonds, waitForTerms } = await import("./lib/markets-borrow.ts");
const { recordPaid } = await import("./lib/paid-net.ts");
const { paidContracts, paidProblems } = await import("./lib/paid.ts");
const { signerNamed, swapPtsi } = await import("./lib/paid-swap.ts");
const { againstHorizon } = await import("./lib/ledger-record.ts");
const { ONE } = await import("./lib/peg.ts");

const ROOT = new URL("../", import.meta.url);
const REHEARSAL = "docs/evidence/paid-rehearsal.json";
const PAID = 2n * ONE;
const BONDS = 10n * ONE;

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { "record-rehearsal": { type: "boolean" } } });
  const contracts = paidContracts(JSON.parse(readFileSync(new URL("deployments/testnet.json", ROOT), "utf8")));
  await waitForTerms();
  const payer = account("payer");
  const payee = account("payee");

  console.log("\n1. The payer locks bonds and pays the payee from the vault");
  // As in the app: bonds in, then Pay.
  ensureBonds("payer", payer, BONDS);
  send("payer: lock the bonds", VAULT, payer, ["deposit", "--user", payer.address, "--amount", `${BONDS}`]);
  send("payer: pay 2 PTSI to the payee", VAULT, payer, ["pay", "--user", payer.address, "--to", payee.address, "--amount", `${PAID}`]);

  console.log("\n2. The payee swaps them for test USDC");
  swapPtsi(signerNamed(payee.name, payee.options), "2");

  console.log("\n3. The reading of pnpm paid:record, from the public ledger");
  const record = await recordPaid(
    { account: payer.address, name: "rehearsal payer", relation: "a throwaway key of this script" },
    { account: payee.address, name: "rehearsal payee", relation: "a throwaway key of this script" },
    contracts,
  );
  const problems = [...paidProblems(record, contracts), ...(await againstHorizon(Object.entries(record.transactions)))];
  if (problems.length > 0) throw new Error(problems.join("; "));
  for (const [name, { hash }] of Object.entries(record.transactions)) console.log(`  ${name.padEnd(8)} ${hash}`);
  console.log(`  ${record.how}: ${record.amounts.sent} sent, ${record.amounts.swapped} swapped, ${record.amounts.usdc} test USDC (units of 10^-7)`);
  const out = values["record-rehearsal"] ? new URL(REHEARSAL, ROOT) : join(mkdtempSync(join(tmpdir(), "potosi-paid-")), "paid-rehearsal.json");
  const about = "A REHEARSAL of pnpm paid:record with two throwaway accounts of a script. It shows that the tooling works; it is not evidence that any person used PTSI.";
  writeFileSync(out, `${JSON.stringify({ ...record, about }, null, 2)}\n`);
  console.log(`\nThe rehearsal passed. Written to ${values["record-rehearsal"] ? REHEARSAL : out}`);
}

main().catch((error: unknown) => {
  console.error(`paid-rehearse: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
