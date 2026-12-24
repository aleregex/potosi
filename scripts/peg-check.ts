/**
 * Reads the PTSI/USDC pool on Stellar testnet and says how far the price of
 * PTSI is from 1.
 *
 * Usage: pnpm peg:check [--json]
 *
 * Exit status: 0 within 100 basis points, 1 above, 2 when the pool cannot be
 * read. It needs no key: nothing is signed or sent.
 */
import { PTSI } from "./lib/break-it-net.ts";
import { recordedMarket, reserves } from "./lib/markets-net.ts";
import { pegReport } from "./lib/peg.ts";

function main(args: string[]): number {
  if (args.some((arg) => arg !== "--json")) throw new Error("usage: pnpm peg:check [--json]");
  const market = recordedMarket();
  if (!market?.pair || market.ptsi !== PTSI) {
    throw new Error("no pool is recorded for this PTSI: run pnpm markets:setup");
  }
  const report = pegReport(market.pair, reserves(market.pair));
  if (args.includes("--json")) {
    console.log(JSON.stringify(report));
  } else {
    console.log(`pool       ${report.pair}`);
    console.log(`reserves   ${report.reservePtsi} PTSI, ${report.reserveUsdc} USDC`);
    console.log(`price      1 PTSI = ${report.price} USDC`);
    console.log(`deviation  ${report.deviationBps} bps from 1 (limit ${report.limitBps})`);
    console.log(report.ok ? "OK: the peg holds." : "OFF PEG: more than 100 bps from 1.");
  }
  return report.ok ? 0 : 1;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  console.error(`peg:check: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 2;
}
