/**
 * The figures of README.md about the path that one wallet walked on mainnet,
 * from docs/evidence/mainnet-one-wallet.json. Nothing here asks the network.
 */
import { walkedPath, type PathStep } from "../../lib/potosi/mainnet-path.ts";
import { longDate } from "./readme.ts";

export const MAINNET_PATH = "docs/evidence/mainnet-one-wallet.json";
const TRANSACTION = "https://stellar.expert/explorer/public/tx";

export type { PathStep };

export function mainnetPathFigures({ steps }: { steps: PathStep[] }): Record<string, string> {
  const { walked, failed } = walkedPath(steps);
  const [cashIn, buy, lock, mint, swap, cashOut, buyBack, repay, unlock] = walked;
  const [first, last] = [cashIn, unlock].map(({ at }) => longDate(at));
  if (first !== last) throw new Error("the path on mainnet took more than one day, and the page gives one");
  const [given, got] = swap.amounts;
  // Selling the borrowed PTSI and buying the same number back, each at the rate of its own swap, over one dollar each.
  const [paid, bought] = buyBack.amounts.map(Number);
  const roundTrip = (Number(given) * (paid / bought) - Number(got)) / Number(given);
  const link = ({ tx }: PathStep) => `${TRANSACTION}/${tx}`;
  const rows = walked.map((one) => `| ${one.at.slice(11, 19)} | ${one.what[0].toUpperCase()}${one.what.slice(1)} | [\`${one.tx.slice(0, 8)}…\`](${link(one)}) |`);
  return {
    "path-date": `${first} (UTC)`,
    "path-seconds": String((Date.parse(swap.at) - Date.parse(buy.at)) / 1000),
    "path-link-in": link(cashIn),
    "path-link-buy": link(buy),
    "path-link-lock": link(lock),
    "path-link-mint": link(mint),
    "path-link-out": link(cashOut),
    "path-link-repay": link(repay),
    "path-link-unlock": link(unlock),
    "path-link-failed": link(failed),
    "path-failed": `${failed.amounts[0]} USDC`,
    "path-swap-cost": `${((1 - Number(got) / Number(given)) * 100).toFixed(2)}%`,
    "path-borrowed": mint.amounts[0],
    "path-hours": String(Math.round((Date.parse(repay.at) - Date.parse(mint.at)) / 3_600_000)),
    "path-round-trip": `${(roundTrip * 100).toFixed(1)}%`,
    "path-steps": `| Time (UTC) | Step | Transaction |\n|---|---|---|\n${rows.join("\n")}`,
  };
}
