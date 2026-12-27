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
 * It only reads. No key. Exit status: 0 when it was saved, 1 when testnet does
 * not answer or the record cannot be made.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import "./lib/keeper-resolve.ts";
import "./lib/json-modules.ts";
import type { AccountsRecord } from "../lib/potosi/accounts.ts";
import { horizonTransaction } from "./lib/judge-net.ts";

// After the hooks above, which let lib/potosi load.
const { countAccounts, mergeEvents, parseTesters } = await import("../lib/potosi/accounts.ts");
const { readVaultEvents } = await import("../lib/potosi/soroban/account-events.ts");
const { TESTNET_DEPLOYMENT } = await import("../lib/potosi/soroban/deployment.ts");

const PATH = "docs/evidence/accounts.json";
const at = (path: string) => new URL(`../${path}`, import.meta.url);
const json = <T>(path: string) => JSON.parse(readFileSync(at(path), "utf8")) as T;

function recordOfThisVault(): AccountsRecord | null {
  try {
    const record = json<AccountsRecord>(PATH);
    return record.vault === TESTNET_DEPLOYMENT.vault ? record : null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function deploymentOf(hash: string | undefined): Promise<AccountsRecord["deployed"]> {
  if (hash === undefined) throw new Error("there is no record of this vault: pass --deploy <hash of the transaction that deployed it>");
  const found = (await horizonTransaction(hash)) as { successful: boolean; ledger: number; created_at: string } | null;
  if (!found?.successful) throw new Error(`testnet has no successful transaction ${hash}`);
  return { ledger: found.ledger, time: Math.floor(Date.parse(found.created_at) / 1000), hash };
}

try {
  const { values } = parseArgs({ options: { deploy: { type: "string" } } });
  const kept = recordOfThisVault();
  const deployed = kept?.deployed ?? (await deploymentOf(values.deploy));
  const { events: read, now, searchedFrom } = await readVaultEvents();
  const events = mergeEvents(kept?.events ?? [], read);
  const gaps = [...(kept?.gaps ?? [])];
  const covered = kept?.recordedAt ?? deployed.time;
  if (searchedFrom > covered) gaps.push({ from: covered, to: searchedFrom });

  const ours = new Set(json<Array<{ address: string }>>("docs/evidence/our-accounts.json").map(({ address }) => address));
  const named = new Set(parseTesters(json("docs/evidence/testers.json")).map(({ account }) => account));
  const totals = countAccounts(events, ours, named, now);
  const record: AccountsRecord = { network: "testnet", vault: TESTNET_DEPLOYMENT.vault, deployed, recordedAt: now, gaps, totals, events };
  // One event to a line, so that a later run adds lines and changes few.
  const lines = events.map((event) => `    ${JSON.stringify(event)}`).join(",\n");
  writeFileSync(at(PATH), `${JSON.stringify({ ...record, events: [] }, null, 2).replace('"events": []', `"events": [\n${lines}\n  ]`)}\n`);

  console.log(`${events.length} events (${events.length - (kept?.events.length ?? 0)} new), ${totals.accounts} accounts: ${totals.ours} ours, ${totals.cannotTell} cannot tell, ${totals.notOurs} confirmed not ours`);
  for (const metric of ["setAside", "gotDollars", "gaveBack"] as const) console.log(`${metric.padEnd(10)} ${totals[metric].day} in 24 h, ${totals[metric].total} in total (not on our list)`);
  if (gaps.length > 0) console.log(`the record has ${gaps.length} gap(s): the figures can be too low`);
  console.log(`recorded in ${PATH}`);
} catch (error) {
  console.error(`record-accounts: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
