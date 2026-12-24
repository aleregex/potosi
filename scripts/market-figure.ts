/**
 * How many dollars of USTRY, a tokenized Treasury bond, are on Stellar, and how
 * much of that is in lending and swap pools. See docs/market.md.
 *
 * Usage: pnpm market:figure [--check | --update]
 *
 *   (nothing)  read the network and print the figures with their inputs
 *   --check    also fail when they are too far from the recorded ones
 *   --update   also record them in docs/evidence/market-figure.json
 *
 * Exit status: 0 when it worked, 1 when --check finds a difference, 2 on an error.
 * Mainnet is only read: no key, nothing signed, nothing sent.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { Address } from "@stellar/stellar-sdk";
import { call, latestValue, SOURCE } from "./lib/accrual-source.ts";
import {
  drift,
  marketFigures,
  supply,
  units,
  VENUES,
  type AssetRecord,
  type MarketFigures,
} from "./lib/market.ts";

const HORIZON = "https://horizon.stellar.org";
const RECORD = new URL("../docs/evidence/market-figure.json", import.meta.url);
const [CODE, ISSUER] = SOURCE.bond.split(":");

async function horizon<T>(url: string): Promise<T[]> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error(`Horizon answered ${response.status}`);
      return ((await response.json()) as { _embedded: { records: T[] } })._embedded.records;
    } catch (error) {
      if (attempt === 3) throw error;
    }
  }
}

/** The largest balance of one account, after reading every holder. */
async function largestAccount(): Promise<bigint> {
  interface Holder {
    paging_token: string;
    balances: { asset_code?: string; asset_issuer?: string; balance: string }[];
  }
  let largest = 0n;
  for (let cursor = ""; ; ) {
    const page = await horizon<Holder>(`${HORIZON}/accounts?asset=${SOURCE.bond}&limit=200&cursor=${cursor}`);
    if (page.length === 0) return largest;
    for (const { balances } of page) {
      const line = balances.find((b) => b.asset_code === CODE && b.asset_issuer === ISSUER);
      const amount = units(line?.balance ?? "0");
      if (amount > largest) largest = amount;
    }
    cursor = page[page.length - 1].paging_token;
  }
}

async function balanceOf(contract: string): Promise<bigint> {
  const { value } = await call(SOURCE.bondContract, "balance", new Address(contract).toScVal());
  return value as bigint;
}

const bonds = (amount: bigint) => (Number(amount) / 1e7).toLocaleString("en-US", { maximumFractionDigits: 0 });
const dollars = (amount: number) => `$${amount.toLocaleString("en-US")}`;

async function main(): Promise<number> {
  const { values } = parseArgs({ options: { check: { type: "boolean" }, update: { type: "boolean" } } });
  if (values.check && values.update) throw new Error("use --check or --update, not both");

  const [asset] = await horizon<AssetRecord>(`${HORIZON}/assets?asset_code=${CODE}&asset_issuer=${ISSUER}`);
  if (!asset) throw new Error(`Horizon does not know ${SOURCE.bond}`);
  const official = await latestValue();
  const held = [];
  for (const venue of VENUES) held.push({ ...venue, amount: await balanceOf(venue.contract) });
  const live = marketFigures({ asset, official: official.value, held, largestAccount: await largestAccount() });

  console.log(`read at          ${new Date().toISOString()}`);
  console.log(`supply           ${bonds(supply(asset))} USTRY (${HORIZON}/assets)`);
  console.log(`  of it          ${bonds(units(asset.contracts_amount))} held by contracts`);
  console.log(
    `official value   ${Number(official.value) / 1e8} dollars, of ${new Date(official.timestamp * 1000).toISOString()} (${SOURCE.feed})`,
  );
  for (const { use, contract, amount } of held) {
    console.log(`${use.padEnd(16)} ${bonds(amount).padStart(9)} USTRY in ${contract}`);
  }
  console.log(`value on Stellar ${dollars(live.total)}`);
  console.log(`in swap pools    ${dollars(live.swap)}`);
  console.log(`in lending pools ${dollars(live.lending)}`);
  console.log(`largest account  ${dollars(live.largestAccount)}`);

  if (values.update) {
    writeFileSync(RECORD, `${JSON.stringify({ readAt: new Date().toISOString(), dollars: live }, null, 2)}\n`);
    console.log("recorded in docs/evidence/market-figure.json. Now run pnpm readme:figures");
  }
  if (!values.check) return 0;
  const recorded = (JSON.parse(readFileSync(RECORD, "utf8")) as { dollars: MarketFigures }).dollars;
  const problems = drift(recorded, live);
  for (const problem of problems) console.error(`MISMATCH ${problem}`);
  if (problems.length === 0) console.log("OK: the recorded figures still hold");
  return problems.length === 0 ? 0 : 1;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(`market: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 2;
}
