/**
 * The path that one wallet walked on mainnet, found by its words among the
 * steps of docs/evidence/mainnet-one-wallet.json. The app and the script that
 * writes README.md both read it here, so they tell the same steps.
 */
export interface PathStep {
  what: string;
  at: string;
  tx: string;
  order?: string;
}

/** What was given and what was got in each step, as the record has it. */
const WORDS = {
  cashIn: /^([\d.]+) bolivianos paid by QR became ([\d.]+) USDC/,
  buy: /^bought ([\d.]+) USTRY for ([\d.]+) USDC/,
  lock: /^locked ([\d.]+) USTRY/,
  mint: /^borrowed ([\d.]+) PTSI/,
  swap: /^swapped ([\d.]+) PTSI for ([\d.]+) USDC/,
  cashOut: /^sent ([\d.]+) USDC to a bank account: ([\d.]+) bolivianos, order completed/,
  buyBack: /^swapped ([\d.]+) USDC for ([\d.]+) PTSI/,
  repay: /^paid back the ([\d.]+) PTSI/,
  unlock: /^unlocked the ([\d.]+) USTRY/,
} as const;
const FAILED = /^sent ([\d.]+) USDC .*Not completed$/;

export type StepName = keyof typeof WORDS;
export interface WalkedStep extends PathStep {
  name: StepName;
  /** The figures of its words, in the order of the record. */
  amounts: string[];
}

/** The first step of the record whose words match. */
function find(steps: PathStep[], words: RegExp): PathStep & { amounts: string[] } {
  const found = steps.find(({ what }) => words.test(what));
  if (!found) throw new Error(`the path on mainnet has no step for ${words.source}`);
  if (!/^[0-9a-f]{64}$/.test(found.tx)) throw new Error(`the step "${found.what}" has no transaction`);
  return { ...found, amounts: words.exec(found.what)!.slice(1) };
}

/** The nine steps in the order of the clock, and the transfer to the bank that failed between them. */
export function walkedPath(steps: PathStep[]): { walked: WalkedStep[]; failed: PathStep & { amounts: string[] } } {
  const walked = (Object.keys(WORDS) as StepName[]).map((name) => ({ name, ...find(steps, WORDS[name]) }));
  const times = walked.map(({ at }) => Date.parse(at));
  if (times.some((time, at) => !(time > (times[at - 1] ?? 0)))) throw new Error("the steps of the path on mainnet are not in order");
  return { walked, failed: find(steps, FAILED) };
}
