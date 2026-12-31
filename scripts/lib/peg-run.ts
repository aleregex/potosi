/**
 * The figures of README.md that come from the kept run of `pnpm markets:demo`
 * (docs/evidence/markets-demo.txt): its day, and the three transactions that
 * took PTSI away from a dollar in the pool and brought it back, with the pool
 * price after each. Nothing here asks the network.
 */
import { longDate } from "./readme.ts";

export const PEG_RUN = "docs/evidence/markets-demo.txt";
const TRANSACTION = "https://stellar.expert/explorer/testnet/tx";

/** The hash on the line after the one that starts with `step`. */
function hashAfter(lines: string[], step: RegExp): string {
  const at = lines.findIndex((line) => step.test(line));
  const hash = at < 0 ? undefined : /^\s+tx ([0-9a-f]{64})$/.exec(lines[at + 1] ?? "")?.[1];
  if (!hash) throw new Error(`the run of markets:demo has no transaction for ${step.source}`);
  return hash;
}

/** The pool price on the line that starts with `label`, with three decimals. */
function priceAt(lines: string[], label: string): string {
  const found = lines.map((line) => new RegExp(`^\\s+${label}: .* price (\\d+\\.\\d{7}), deviation -?\\d+ bps$`).exec(line)?.[1]).find(Boolean);
  if (!found) throw new Error(`the run of markets:demo has no pool price ${label}`);
  return Number(found).toFixed(3);
}

export function pegRunFigures(text: string): Record<string, string> {
  const lines = text.split("\n");
  const day = /^\$ pnpm markets:demo\s+# Stellar testnet, (\d{1,2} [A-Z][a-z]+ \d{4})$/.exec(lines[0])?.[1];
  if (!day || Number.isNaN(Date.parse(`${day} UTC`))) throw new Error("the run of markets:demo does not say its day in its first line");
  if (!lines.includes("Every expectation held.")) throw new Error("the run of markets:demo did not end with every expectation held");
  const sale = hashAfter(lines, /^\s+seller: swap [\d.]+ PTSI for USDC$/);
  const purchase = hashAfter(lines, /^\s+arbitrageur: swap [\d.]+ USDC for PTSI$/);
  const exchange = hashAfter(lines, /^\s+arbitrageur: redeem [\d.]+ PTSI for bonds$/);
  const low = priceAt(lines, "after the sale");
  const back = priceAt(lines, "after the arbitrage");
  return {
    "peg-date": longDate(new Date(`${day} UTC`).toISOString()),
    "peg-steps": [
      `[a sale left PTSI at ${low} dollars in the pool](${TRANSACTION}/${sale})`,
      `[another account bought it there](${TRANSACTION}/${purchase}) and [exchanged it at the vault for bonds](${TRANSACTION}/${exchange})`,
      `and the pool was back at ${back}`,
    ].join(", "),
  };
}
