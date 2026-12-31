/**
 * Accounts that sold a tokenized Treasury for dollars and bought it back within
 * days: holders who may have needed dollars for a while. The method and its
 * limits are in docs/market.md.
 *
 * Usage: pnpm market:round-trips [--offline | --check | --update] [--cache <folder>]
 *
 *   (nothing)         read a year of Stellar mainnet and print the results
 *   --offline         work the results out again from the record, with no network
 *   --check           the same, and ask Horizon again for the operations of the
 *                     recorded round trips: they must move what the record says
 *   --update          read as with nothing, and record it in
 *                     docs/evidence/market-round-trips.json
 *   --cache <folder>  where the pages already read are kept, so that a read that
 *                     stopped goes on; a new folder reads up to the newest ledger
 *
 * A whole read asks Horizon for thousands of pages and takes hours. Exit status:
 * 0 when it worked, 1 when a check finds a difference, 2 on an error.
 * Mainnet is only read: no key, nothing signed, nothing sent.
 */
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { MarketAssets } from "./lib/market-assets.ts";
import { reasonOf } from "./lib/reason.ts";
import { printed, recordProblems, ROUND_TRIPS_FILE, toSaved, wanted, type SavedRecord } from "./lib/round-trips-record.ts";
import { readRoundTrips, recheckOperations } from "./lib/round-trips-source.ts";

const ROOT = new URL("../", import.meta.url);
const json = <T>(path: string) => JSON.parse(readFileSync(new URL(path, ROOT), "utf8")) as T;

async function main(): Promise<number> {
  const { values } = parseArgs({ options: { offline: { type: "boolean" }, check: { type: "boolean" }, update: { type: "boolean" }, cache: { type: "string" } } });
  if ([values.offline, values.check, values.update].filter(Boolean).length > 1) throw new Error("use only one of --offline, --check and --update");
  const assets = wanted(json<MarketAssets>("docs/evidence/market-assets.json"));

  if (values.offline || values.check) {
    const record = json<SavedRecord>(ROUND_TRIPS_FILE);
    console.log(printed(record));
    const problems = recordProblems(record, assets);
    if (values.check) problems.push(...(await recheckOperations(record)));
    for (const problem of problems) console.error(`MISMATCH ${problem}`);
    if (problems.length === 0) console.log(values.check ? "OK: the recorded operations are on mainnet and give these results" : "OK: the recorded orders give these results");
    return problems.length === 0 ? 0 : 1;
  }

  const folder = values.cache ?? mkdtempSync(join(tmpdir(), "market-round-trips-"));
  console.error(`pages read are kept in ${folder}; to go on after a stop: --cache ${folder}`);
  const record = toSaved(await readRoundTrips(folder, assets));
  console.log(printed(record));
  if (values.update) {
    writeFileSync(new URL(ROUND_TRIPS_FILE, ROOT), `${JSON.stringify(record, null, 1)}\n`);
    console.log(`recorded in ${ROUND_TRIPS_FILE}. Now run pnpm readme:figures`);
  }
  return 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(`round trips: ${reasonOf(error)}`);
  process.exitCode = 2;
}
