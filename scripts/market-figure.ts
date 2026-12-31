/**
 * How many dollars of USTRY, a tokenized Treasury bond, are on Stellar, and how
 * much of that is in lending and swap pools. See docs/market.md.
 *
 * Usage: pnpm market:figure [--check | --update | --selling]
 *
 *   (nothing)  read the network and print the figures with their inputs
 *   --check    also fail when they are too far from the recorded ones
 *   --update   also record them in docs/evidence/market-figure.json
 *   --selling  instead, ask what selling the bond would pay on Stellar's exchange and
 *              in the largest swap pool, and record it in docs/evidence/market-selling.json
 *
 * Exit status: 0 when it worked, 1 when --check finds a difference, 2 on an error.
 * Mainnet is only read: no key, nothing signed, nothing sent.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { SOURCE } from "./lib/accrual-source.ts";
import { drift, supply, units, type MarketFigures } from "./lib/market.ts";
import { costPercent, sellingDrift, type SellingRecord } from "./lib/market-selling.ts";
import { HORIZON, quoteSales, readBond } from "./lib/market-source.ts";
import { reasonOf } from "./lib/reason.ts";

const RECORD = new URL("../docs/evidence/market-figure.json", import.meta.url);
const SELLING = new URL("../docs/evidence/market-selling.json", import.meta.url);

const bonds = (amount: bigint) => (Number(amount) / 1e7).toLocaleString("en-US", { maximumFractionDigits: 0 });
const dollars = (amount: number) => `$${amount.toLocaleString("en-US")}`;

function printSales({ official, sales }: SellingRecord): void {
  const quote = (sold: number, usdc: number) => `${usdc.toLocaleString("en-US")} USDC (${costPercent({ bonds: sold, usdc }, official).toFixed(2)}% under the official value)`;
  for (const sale of sales) {
    console.log(`selling          ${bonds(BigInt(sale.bonds) * 10n ** 7n).padStart(9)} USTRY pays ${quote(sale.bonds, sale.usdc)} on Stellar's exchange, ${quote(sale.bonds, sale.pool)} in Aquarius' pool`);
  }
}

async function main(): Promise<number> {
  const { values } = parseArgs({ options: { check: { type: "boolean" }, update: { type: "boolean" }, selling: { type: "boolean" } } });
  if (Object.values(values).filter(Boolean).length > 1) throw new Error("use only one of --check, --update and --selling");
  if (values.selling) {
    const record = await quoteSales();
    printSales(record);
    writeFileSync(SELLING, `${JSON.stringify(record, null, 2)}\n`);
    console.log("recorded in docs/evidence/market-selling.json. Now run pnpm readme:figures");
    return 0;
  }

  const { asset, official, held, figures: live } = await readBond();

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
  console.log(`second largest   ${dollars(live.secondAccount)}`);
  console.log(`other accounts   ${dollars(live.otherAccounts)} in ${live.otherHolders} accounts`);
  console.log(`anywhere else    ${dollars(live.elsewhere)}`);

  if (values.update) {
    writeFileSync(RECORD, `${JSON.stringify({ readAt: new Date().toISOString(), dollars: live }, null, 2)}\n`);
    console.log("recorded in docs/evidence/market-figure.json. Now run pnpm readme:figures");
  }
  if (!values.check) return 0;
  const recorded = (JSON.parse(readFileSync(RECORD, "utf8")) as { dollars: MarketFigures }).dollars;
  const selling = await quoteSales();
  printSales(selling);
  const problems = [...drift(recorded, live), ...sellingDrift(JSON.parse(readFileSync(SELLING, "utf8")) as SellingRecord, selling)];
  for (const problem of problems) console.error(`MISMATCH ${problem}`);
  if (problems.length === 0) console.log("OK: the recorded figures still hold");
  return problems.length === 0 ? 0 : 1;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(`market: ${reasonOf(error)}`);
  process.exitCode = 2;
}
