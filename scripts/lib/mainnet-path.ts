/**
 * The figures of README.md about the path that one wallet walked on mainnet,
 * from docs/evidence/mainnet-one-wallet.json. Nothing here asks the network.
 */
import { longDate } from "./readme.ts";

export const MAINNET_PATH = "docs/evidence/mainnet-one-wallet.json";
const TRANSACTION = "https://stellar.expert/explorer/public/tx";

export interface PathStep {
  what: string;
  at: string;
  tx: string;
  order?: string;
}

/** The first step of the record whose words match. */
function step(steps: PathStep[], words: RegExp): PathStep {
  const found = steps.find(({ what }) => words.test(what));
  if (!found) throw new Error(`the path on mainnet has no step for ${words.source}`);
  if (!/^[0-9a-f]{64}$/.test(found.tx)) throw new Error(`the step "${found.what}" has no transaction`);
  return found;
}

export function mainnetPathFigures({ steps }: { steps: PathStep[] }): Record<string, string> {
  const cashIn = step(steps, /bolivianos paid by QR became/);
  const buy = step(steps, /^bought [\d.]+ USTRY/);
  const lock = step(steps, /^locked [\d.]+ USTRY/);
  const mint = step(steps, /^borrowed [\d.]+ PTSI/);
  const swap = step(steps, /^swapped [\d.]+ PTSI for [\d.]+ USDC/);
  const failed = step(steps, /^sent [\d.]+ USDC .*Not completed$/);
  const cashOut = step(steps, /^sent [\d.]+ USDC to a bank account: .*order completed/);
  const walked = [cashIn, buy, lock, mint, swap, cashOut];
  const times = walked.map(({ at }) => Date.parse(at));
  if (times.some((time, at) => !(time > (times[at - 1] ?? 0)))) throw new Error("the steps of the path on mainnet are not in order");
  const [first, last] = [cashIn, cashOut].map(({ at }) => longDate(at));
  if (first !== last) throw new Error("the path on mainnet took more than one day, and the page gives one");
  const [, given, got] = /^swapped ([\d.]+) PTSI for ([\d.]+) USDC/.exec(swap.what)!;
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
    "path-link-failed": link(failed),
    "path-failed": /^sent ([\d.]+ USDC)/.exec(failed.what)![1],
    "path-swap-cost": `${((1 - Number(got) / Number(given)) * 100).toFixed(2)}%`,
    "path-steps": `| Time (UTC) | Step | Transaction |\n|---|---|---|\n${rows.join("\n")}`,
  };
}
