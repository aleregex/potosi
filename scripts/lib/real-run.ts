/**
 * A whole loan that somebody made with a real wallet extension or a real
 * passkey, or signed in through Pollar: bonds set aside, dollars out, given back, bonds free. Pure: it reads
 * recorded transactions and says whether they show that. No network.
 *
 * The ledger cannot tell an extension from a script, nor a fingerprint reader
 * from a simulated one. What it does tell is checked in `kindProblem`; the rest
 * is the word of whoever is named in the record. A run through Pollar keeps the
 * two apart: `ledger` is computed from the transactions, `stated` is that word.
 */
import { StrKey } from "@stellar/stellar-sdk";
import { isLocalSite, signedOrigins } from "./account-owners.ts";
import { eventAmount, eventData, soundCall, type Call, type RecordedTx } from "./ledger-record.ts";

export const REAL_RUNS_FILE = "docs/evidence/real-runs.json";

/** The app's own ways in. */
export const OWN_KINDS = ["wallet", "passkey"] as const;
/** What the visitor pressed on /login for each way in through Pollar, in words for the record. */
export const ENTERED_WITH = {
  "pollar-google": "Google, through Pollar, which keeps the wallet",
  "pollar-wallet": "the visitor's own wallet, through Pollar",
  "pollar-passkey": "a passkey, through Pollar, which keeps the wallet",
} as const;
export type OwnKind = (typeof OWN_KINDS)[number];
export type PollarKind = keyof typeof ENTERED_WITH;
export type Kind = OwnKind | PollarKind;
export const POLLAR_KINDS = Object.keys(ENTERED_WITH) as PollarKind[];
export const KINDS: readonly Kind[] = [...OWN_KINDS, ...POLLAR_KINDS];
export const isPollar = (kind: Kind): kind is PollarKind => Object.hasOwn(ENTERED_WITH, kind);

export const STEPS = ["deposit", "dollarsOut", "repay", "withdraw"] as const;
export type StepName = (typeof STEPS)[number];

interface Run {
  account: string;
  recordedAt: string;
  transactions: Record<StepName, RecordedTx>;
}

export interface OwnRun extends Run {
  kind: OwnKind;
  /** Who made the run, and with what, as stated on the command line. */
  by: string;
  device: string;
  /** For a passkey: the site its signatures were made on, and who paid the fees. */
  site: string | null;
  sponsor: string | null;
}

/** Who paid the network for a transaction, by its envelope and its result. */
export interface Fee {
  payer: string;
  paidBy: "the account itself" | "another account";
  /** What the network charged, in stroops. */
  stroops: string;
}

export interface PollarRun extends Run {
  kind: PollarKind;
  /** Read from the transactions, and computed again from them by every check. */
  ledger: { fees: Record<StepName, Fee> };
  /** What the ledger does not show. */
  stated: { about: string; enteredWith: string; by: string; device: string; site: string };
}

export type RealRun = OwnRun | PollarRun;

export interface RealRunsFile {
  about: string;
  network: "testnet";
  runs: RealRun[];
}

export interface RunContracts {
  vault: string;
}

/** The published site, as docs/claims.json names it. The environment has no say: a record is checked against the file. */
export function publishedSite(claimsFile: string): string {
  const { claims } = JSON.parse(claimsFile) as { claims: { id: string; command?: string[] }[] };
  const url = claims.find(({ id }) => id === "live-site")?.command?.find((word) => word.startsWith("https://"));
  if (!url) throw new Error("docs/claims.json does not name the live site");
  return new URL(url).origin;
}

const WRAPPED = "its fee was paid through a fee bump, which the app's own ways in never use: that is a run through Pollar";
const payerOf = ({ feeBump, source }: Call) => feeBump?.payer ?? source;

export function feesOf(account: string, transactions: Run["transactions"]): Record<StepName, Fee> {
  const fee = (step: StepName): Fee => {
    const call = soundCall(transactions[step]);
    const payer = payerOf(call);
    return { payer, paidBy: payer === account ? "the account itself" : "another account", stroops: `${call.feeCharged}` };
  };
  return Object.fromEntries(STEPS.map((step) => [step, fee(step)])) as Record<StepName, Fee>;
}

/** Who paid, in one line. */
export function feesLine({ ledger }: Pick<PollarRun, "ledger">): string {
  const paid = STEPS.map((step) => ledger.fees[step]);
  const others = [...new Set(paid.filter(({ paidBy }) => paidBy === "another account").map(({ payer }) => payer))];
  const own = paid.filter(({ paidBy }) => paidBy === "the account itself").length;
  if (others.length === 0) return "the account itself paid every fee";
  return `${own === 0 ? "every fee" : `${paid.length - own} of ${paid.length} fees`} paid by ${others.join(" and ")}, not by the account`;
}

/** The longest an app's test account key lets a transaction live, in seconds. A wallet gets five minutes. */
const TEST_KEY_SECONDS = 60;

/**
 * The deposits that docs/entry.md lists as made at localhost, on the development page. The ledger
 * does not tell them from the published site's, so they are named here and never count as its runs.
 */
export const LOCAL_CALLS: readonly string[] = [
  "4d5cbab9ea1f2ee6cdf2812e8635ffbfd2b0d0a352c8898b26e112a82a816ed1",
  "9a02d060e30d8955562d38aa1e421e295202160c575d6b9a0f618996fe309938",
];

/** Why a transaction of the run is not one of that kind, or null. */
export function kindProblem(kind: Kind, account: string, call: Call, envelopeXdr: string, site: string): string | null {
  if (kind !== "passkey") {
    if (call.source !== account) return "it was not sent by the account itself";
    if (call.maxTime - call.closedAt <= TEST_KEY_SECONDS) return `it was valid for a minute at most: that is the app's test account, not ${kind === "wallet" ? "a wallet" : "one of Pollar's"}`;
    if (!isPollar(kind)) return call.feeBump ? WRAPPED : null;
    if (LOCAL_CALLS.includes(call.hash)) return "it was made at localhost, on the development page";
    if (kind !== "pollar-wallet" && payerOf(call) === account) return "the account paid for it itself, and Pollar pays for the wallets it keeps";
    return null;
  }
  if (call.feeBump) return WRAPPED;
  if (call.source === account || !StrKey.isValidEd25519PublicKey(call.source)) return "no sponsor paid for it";
  const origins = signedOrigins(envelopeXdr);
  if (origins.length === 0) return "it holds no passkey signature";
  const other = origins.find((origin) => origin !== site);
  if (other !== undefined) return `the passkey signed on ${isLocalSite(other) ? "a copy on somebody's own computer" : other}, not on ${site}`;
  return null;
}

const METHODS: Record<StepName, readonly string[]> = { deposit: ["deposit"], dollarsOut: ["mint", "pay"], repay: ["repay"], withdraw: ["withdraw"] };
const WORDS: Record<StepName, string> = {
  deposit: "bonds set aside",
  dollarsOut: "dollars taken out after the bonds were set aside",
  repay: "everything given back after the dollars were taken out",
  withdraw: "every bond taken back after the dollars were given back",
};

/** Whether the call is that step of the account's loan: by what was called and by what the vault's event says it left. */
function isStep(name: StepName, call: Call, account: string, { vault }: RunContracts): boolean {
  if (call.contract !== vault || !METHODS[name].includes(call.method) || call.args[0] !== account) return false;
  const left = (event: string, field: string) => eventAmount(eventData(call, vault, [event, account]), field);
  if (name === "deposit") return left("deposited", "collateral") !== null;
  if (name === "dollarsOut") return (left(call.method === "pay" ? "paid" : "minted", "debt") ?? 0n) > 0n;
  if (name === "repay") return left("repaid", "debt") === 0n;
  return left("withdrawn", "collateral") === 0n;
}

export type Found = { transactions: RealRun["transactions"] } | { missing: string };

/** The most recent whole loan of `account` among `transactions` that fits `kind`, or the first step that is missing. */
export function findRun(kind: Kind, account: string, transactions: readonly RecordedTx[], contracts: RunContracts, site: string): Found {
  const calls: { tx: RecordedTx; call: Call }[] = [];
  const refused: string[] = [];
  for (const tx of [...transactions].sort((a, b) => a.ledger - b.ledger)) {
    let call: Call;
    try {
      call = soundCall(tx);
    } catch {
      continue;
    }
    if (call.args[0] !== account) continue;
    const why = kindProblem(kind, account, call, tx.envelopeXdr, site);
    if (why) refused.push(`${tx.hash.slice(0, 8)}…: ${why}`);
    else calls.push({ tx, call });
  }
  // How far the best attempt got, to name what is missing.
  let missing = 0;
  const before = (name: StepName, ledger: number) => calls.filter((one) => one.call.ledger < ledger && isStep(name, one.call, account, contracts)).at(-1);
  const chain = (from: number, ledger: number, found: Partial<RealRun["transactions"]>): RealRun["transactions"] | null => {
    if (from < 0) return found as RealRun["transactions"];
    const one = before(STEPS[from], ledger);
    return one ? chain(from - 1, one.call.ledger, { [STEPS[from]]: one.tx, ...found }) : null;
  };
  const whole = chain(STEPS.length - 1, Infinity, {});
  // The bonds may be set aside and taken back again later: the release of this loan is the first after what was given back.
  const release = whole && calls.find(({ call }) => call.ledger > soundCall(whole.repay).ledger && isStep("withdraw", call, account, contracts));
  if (release) return { transactions: { ...whole, withdraw: release.tx } };
  let after = 0;
  while (missing < STEPS.length) {
    const one = calls.find(({ call }) => call.ledger > after && isStep(STEPS[missing], call, account, contracts));
    if (!one) break;
    after = one.call.ledger;
    missing += 1;
  }
  const why = refused.length === 0 ? "" : `. Not counted: ${refused.join("; ")}`;
  return { missing: `no transaction with ${WORDS[STEPS[missing]]}${why}` };
}

/** The record of a run through Pollar. `given` is the word of whoever records it. */
export function pollarRun(kind: PollarKind, account: string, transactions: Run["transactions"], given: { by: string; device: string; site: string }): PollarRun {
  return {
    ...{ kind, account, recordedAt: new Date().toISOString() },
    ledger: { fees: feesOf(account, transactions) },
    stated: { about: STATED, enteredWith: ENTERED_WITH[kind], ...given },
    transactions,
  };
}

const STATED =
  "The word of whoever made the run, not a fact of the ledger: how they signed in, that it was through Pollar and that an account which paid for another is Pollar's, who they are, on what device and on which site.";

export function runProblems(run: RealRun, contracts: RunContracts, site: string): string[] {
  const name = `the ${run.kind} run`;
  if (!KINDS.includes(run.kind)) return [`a run of the unknown kind ${String(run.kind)}`];
  const problems: string[] = [];
  const passkey = run.kind === "passkey";
  if (!(passkey ? StrKey.isValidContract(run.account) : StrKey.isValidEd25519PublicKey(run.account))) problems.push(`${name}: the account is not ${passkey ? "a C" : "a G"} address`);
  const said = "stated" in run ? run.stated : "by" in run ? run : undefined;
  if (!said?.by?.trim()) problems.push(`${name}: nobody is named`);
  if (!said?.device?.trim()) problems.push(`${name}: no device is named`);
  const transactions = STEPS.map((step) => run.transactions?.[step]);
  if (transactions.some((tx) => !tx)) return [...problems, `${name}: it does not hold ${STEPS.join(", ")}`];
  for (const tx of transactions) {
    try {
      soundCall(tx);
    } catch (error) {
      problems.push(`${name}: ${(error as Error).message}`);
    }
  }
  if (problems.length > 0) return problems;
  const found = findRun(run.kind, run.account, transactions, contracts, site);
  if ("missing" in found) return [`${name}: ${found.missing}`];
  for (const step of STEPS) if (found.transactions[step].hash !== run.transactions[step].hash) problems.push(`${name}: ${step} is not that step`);
  if (isPollar(run.kind)) {
    const { ledger, stated } = run as PollarRun;
    if (stated.about !== STATED || stated.enteredWith !== ENTERED_WITH[run.kind]) problems.push(`${name}: what is stated is not marked as that, or is of another way in`);
    if (stated.site !== site) problems.push(`${name}: it is stated to be of ${stated.site}, not of ${site}`);
    const fees = feesOf(run.account, run.transactions);
    for (const step of STEPS) {
      const [kept, found] = [ledger?.fees?.[step], fees[step]];
      if (kept?.payer !== found.payer || kept.paidBy !== found.paidBy || kept.stroops !== found.stroops) problems.push(`${name}: the fee of ${step} is not what its transaction shows`);
    }
  }
  if (run.kind === "passkey") {
    if (run.site !== site) problems.push(`${name}: site is ${run.site}, not ${site}`);
    if (transactions.some((tx) => soundCall(tx).source !== run.sponsor)) problems.push(`${name}: not every transaction was paid by ${run.sponsor}`);
  }
  return problems;
}

/** What is wrong with the file: each run by itself, and one loan recorded as two. */
export function fileProblems(file: RealRunsFile, contracts: RunContracts, site: string): string[] {
  if (file.network !== "testnet" || file.runs.length === 0) return ["it holds no run on testnet"];
  const problems = file.runs.flatMap((run) => runProblems(run, contracts, site));
  const seen = new Map<string, Kind>();
  for (const { kind, transactions } of file.runs) {
    const before = STEPS.map((step) => seen.get(transactions?.[step]?.hash)).find((other) => other !== undefined);
    if (before !== undefined) problems.push(`the ${kind} run has a transaction of the ${before} run: one loan was made one way`);
    for (const step of STEPS) if (transactions?.[step]) seen.set(transactions[step].hash, kind);
  }
  return problems;
}

/** The file with this run in it, in place of an earlier one of the same kind and account. */
export function withRun(file: RealRunsFile | null, run: RealRun): RealRunsFile {
  const kept = file?.runs.filter((one) => one.kind !== run.kind || one.account !== run.account) ?? [];
  return {
    about:
      "Whole loans on Stellar testnet made with a real wallet extension or a real passkey, or signed in through Pollar, read from the public ledger by pnpm real-run:record. " +
      "How they entered, who did it and on what device is as stated by whoever ran it. In a run through Pollar that is under `stated`, and what the ledger shows is under `ledger` and `transactions`.",
    network: "testnet",
    runs: [...kept, run],
  };
}
