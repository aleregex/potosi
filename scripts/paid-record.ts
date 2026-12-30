/**
 * Records that one person paid another in PTSI and that the second swapped it
 * for test USDC, from the public ledger of Stellar testnet. It only reads.
 *
 * Usage: pnpm paid:record --payer G... --payer-name <name> --payer-relation <relation to the author>
 *                         --payee G... --payee-name <name> --payee-relation <relation to the author>
 *                         [--out <file>]
 *
 * Run it within about seven days of the swap: the public RPC forgets after that.
 * Exit status: 0 when the record was written, 1 when a step is missing.
 */
import "./lib/keeper-resolve.ts";
import "./lib/json-modules.ts";
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

// After the hooks above, which let lib/potosi load.
const { PAID_FILE, paidContracts } = await import("./lib/paid.ts");
const { recordPaid } = await import("./lib/paid-net.ts");
const { formatAmount } = await import("../lib/potosi/units.ts");

const ROOT = new URL("../", import.meta.url);

try {
  const { values } = parseArgs({
    options: Object.fromEntries(["payer", "payer-name", "payer-relation", "payee", "payee-name", "payee-relation", "out"].map((name) => [name, { type: "string" as const }])),
  });
  const given = (name: string) => {
    const value = values[name];
    if (typeof value !== "string" || !value.trim()) throw new Error(`--${name} is missing`);
    return value.trim();
  };
  const person = (role: string) => ({ account: given(role), name: given(`${role}-name`), relation: given(`${role}-relation`) });
  const contracts = paidContracts(JSON.parse(readFileSync(new URL("deployments/testnet.json", ROOT), "utf8")));
  const record = await recordPaid(person("payer"), person("payee"), contracts);
  const out = typeof values.out === "string" ? values.out : new URL(PAID_FILE, ROOT);
  writeFileSync(out, `${JSON.stringify(record, null, 2)}\n`);
  for (const [name, { hash }] of Object.entries(record.transactions)) console.log(`${name.padEnd(8)} https://stellar.expert/explorer/testnet/tx/${hash}`);
  const show = (units: string) => formatAmount(BigInt(units), { maxDecimals: 7 });
  console.log(`${record.payer.name} paid ${record.payee.name} ${show(record.amounts.sent)} PTSI (${record.how}), who swapped ${show(record.amounts.swapped)} for ${show(record.amounts.usdc)} test USDC`);
  console.log(`recorded in ${typeof values.out === "string" ? values.out : PAID_FILE}`);
} catch (error) {
  console.error(`paid-record: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
