/**
 * Extends docs/evidence/accounts.json with the vault's events that testnet still
 * keeps, and counts them again. The public RPC forgets an event after about a
 * week: run this more often than that, or the record says it has a gap.
 *
 * Usage: pnpm record:accounts [--deploy <hash>]
 *
 *   --deploy   the transaction that deployed the vault; needed once, for a vault
 *              that has no record yet
 *
 * For each account that is not on our list it also asks Horizon who created it
 * and who sent what it did, and keeps the transactions that tie it to us
 * (scripts/lib/account-owners.ts). An account once tied stays so.
 *
 * It only reads. No key. Exit status: 0 when it was saved, 1 when testnet does
 * not answer or the record cannot be made.
 */
import { parseArgs } from "node:util";
import "./lib/keeper-resolve.ts";
import "./lib/json-modules.ts";
import type { Decision } from "../lib/potosi/accounts.ts";

// After the hooks above, which let lib/potosi load.
const { parseTesters } = await import("../lib/potosi/accounts.ts");
const { ACCOUNTS_FILE, extendRecord, json, saveRecord } = await import("./lib/accounts-record.ts");

try {
  const { values } = parseArgs({ options: { deploy: { type: "string" } } });
  const named = new Set(parseTesters(json("docs/evidence/testers.json")).map(({ account }) => account));
  const { record, added } = await extendRecord({ named, deploy: values.deploy });
  saveRecord(record);

  const { decided, events, gaps, totals } = record;
  const by = (way: Decision["by"]) => decided.filter((decision) => decision.by === way).length;
  console.log(`ours by a transaction and not by the list: ${by("sent")} sent by us, ${by("created")} created by us, ${by("local")} signed on a local copy of the site`);
  console.log(`${events.length} events (${added} new), ${totals.accounts} accounts: ${totals.ours} ours, ${totals.cannotTell} cannot tell, ${totals.notOurs} confirmed not ours`);
  for (const metric of ["setAside", "gotDollars", "gaveBack"] as const) console.log(`${metric.padEnd(10)} ${totals[metric].day} in 24 h, ${totals[metric].total} in total (without ours)`);
  if (gaps.length > 0) console.log(`the record has ${gaps.length} gap(s): the figures can be too low`);
  console.log(`recorded in ${ACCOUNTS_FILE}`);
} catch (error) {
  console.error(`record-accounts: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
