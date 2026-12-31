/**
 * The three rings of docs/market.md: USTRY; every tokenized US Treasury fund or
 * note found on Stellar; and all networks together.
 *
 * Usage: pnpm market:assets [--check | --recheck <n>]
 *
 *   (nothing)      read everything and record it in docs/evidence/market-assets.json,
 *                  and ring 1 also in docs/evidence/market-figure.json
 *   --check        read everything, record nothing, and fail when the recorded
 *                  figures no longer hold
 *   --recheck <n>  the same for the n largest assets of ring 2 only
 *
 * Exit status: 0 when it worked, 1 when a check finds a difference, 2 on an error.
 * Mainnet is only read: no key, nothing signed, nothing sent.
 */
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { lendable, ringsDrift, VERDICT_TEXT, type MarketAssets } from "./lib/market-assets.ts";
import { readMarketAssets, readRecord, RECORD, recheckAssets } from "./lib/market-assets-source.ts";
import { drift } from "./lib/market.ts";
import { reasonOf } from "./lib/reason.ts";

const FIGURE = new URL("../docs/evidence/market-figure.json", import.meta.url);
const dollars = (amount: number) => `$${amount.toLocaleString("en-US")}`;
const save = (path: URL, value: unknown) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

function print({ readAt, ringOne, ringTwo, ringThree, fees }: MarketAssets): void {
  console.log(`read at  ${readAt}`);
  console.log(`ring 1   ${dollars(ringOne.total)} of USTRY, ${dollars(ringOne.lending)} of it in lending pools`);
  console.log(`ring 2   ${dollars(ringTwo.total.dollars)} in ${ringTwo.total.count} assets, ${dollars(ringTwo.total.lending)} in lending pools`);
  for (const { code, dollars: value, verdict, reason } of ringTwo.assets) {
    console.log(`  ${code.padEnd(8)} ${dollars(value).padStart(13)}  ${VERDICT_TEXT[verdict]}: ${reason}`);
  }
  const can = lendable(ringTwo.assets);
  console.log(`  ${dollars(can.total)} the rules can lend against: ${dollars(can.twoFeeds)} with two price feeds, ${dollars(can.oneFeed)} with one`);
  for (const { code, amount } of ringTwo.notConfirmed) {
    console.log(`  ${code.padEnd(8)} ${Math.floor(Number(amount)).toLocaleString("en-US")} tokens, not confirmed and not counted`);
  }
  console.log(`  ${dollars(ringThree.stellar.dollars)} on Stellar, according to the source of ring 3`);
  console.log(`ring 3   ${dollars(ringThree.dollars)} on ${ringThree.on} (${ringThree.url})`);
  console.log(`fees     sell ${fees.sellFeeBps} bps, redeem ${fees.redeemFeeBps} bps (testnet vault ${fees.vault})`);
}

function verdictOf(problems: string[]): number {
  for (const problem of problems) console.error(`MISMATCH ${problem}`);
  if (problems.length === 0) console.log("OK: the recorded figures still hold");
  return problems.length === 0 ? 0 : 1;
}

async function main(): Promise<number> {
  const { values } = parseArgs({ options: { check: { type: "boolean" }, recheck: { type: "string" } } });
  if (values.recheck !== undefined) {
    const n = Number(values.recheck);
    if (values.check || !Number.isInteger(n) || n < 1) throw new Error("usage: --check, or --recheck <n> with n from 1");
    const results = await recheckAssets(n);
    for (const { code, recorded, live } of results) {
      console.log(`${code.padEnd(8)} recorded ${dollars(recorded)}, now ${dollars(live)}`);
    }
    return verdictOf(results.flatMap((result) => result.problems));
  }

  const live = await readMarketAssets((line) => console.error(line));
  print(live);
  if (values.check) {
    const recorded = readRecord();
    return verdictOf([...drift(recorded.ringOne, live.ringOne), ...ringsDrift(recorded, live)]);
  }
  save(RECORD, live);
  save(FIGURE, { readAt: live.readAt, dollars: live.ringOne });
  console.log("recorded in docs/evidence/market-assets.json. Now run pnpm readme:figures");
  return 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(`market: ${reasonOf(error)}`);
  process.exitCode = 2;
}
