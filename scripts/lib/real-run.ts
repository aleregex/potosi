/**
 * A whole loan that somebody made with a real wallet extension or a real
 * passkey: bonds set aside, dollars out, given back, bonds free. Pure: it reads
 * recorded transactions and says whether they show that. No network.
 *
 * The ledger cannot tell an extension from a script, nor a fingerprint reader
 * from a simulated one. What it does tell is checked in `kindProblem`; the rest
 * is the word of whoever is named in the record.
 */
import { StrKey } from "@stellar/stellar-sdk";
import { isLocalSite, signedOrigins } from "./account-owners.ts";
import { eventAmount, eventData, soundCall, type Call, type RecordedTx } from "./ledger-record.ts";

export const REAL_RUNS_FILE = "docs/evidence/real-runs.json";

export type Kind = "wallet" | "passkey";
export const STEPS = ["deposit", "dollarsOut", "repay", "withdraw"] as const;
export type StepName = (typeof STEPS)[number];

export interface RealRun {
  kind: Kind;
  account: string;
  /** Who made the run, and with what, as stated on the command line. */
  by: string;
  device: string;
  recordedAt: string;
  /** For a passkey: the site its signatures were made on, and who paid the fees. */
  site: string | null;
  sponsor: string | null;
  transactions: Record<StepName, RecordedTx>;
}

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

/** The longest an app's test account key lets a transaction live, in seconds. A wallet gets five minutes. */
const TEST_KEY_SECONDS = 60;

/** Why a transaction of the run is not one of that kind, or null. */
export function kindProblem(kind: Kind, account: string, call: Call, envelopeXdr: string, site: string): string | null {
  if (kind === "wallet") {
    if (call.source !== account) return "it was not sent by the account itself";
    if (call.maxTime - call.closedAt <= TEST_KEY_SECONDS) return "it was valid for a minute at most: that is the app's test account, not a wallet";
    return null;
  }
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
  if (whole) return { transactions: whole };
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

export function runProblems(run: RealRun, contracts: RunContracts, site: string): string[] {
  const name = `the ${run.kind} run`;
  if (run.kind !== "wallet" && run.kind !== "passkey") return [`a run of the unknown kind ${String(run.kind)}`];
  const problems: string[] = [];
  const passkey = run.kind === "passkey";
  if (!(passkey ? StrKey.isValidContract(run.account) : StrKey.isValidEd25519PublicKey(run.account))) problems.push(`${name}: the account is not ${passkey ? "a C" : "a G"} address`);
  if (!run.by?.trim()) problems.push(`${name}: nobody is named`);
  if (!run.device?.trim()) problems.push(`${name}: no device is named`);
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
  if (passkey) {
    if (run.site !== site) problems.push(`${name}: site is ${run.site}, not ${site}`);
    if (transactions.some((tx) => soundCall(tx).source !== run.sponsor)) problems.push(`${name}: not every transaction was paid by ${run.sponsor}`);
  }
  return problems;
}

/** The file with this run in it, in place of an earlier one of the same kind and account. */
export function withRun(file: RealRunsFile | null, run: RealRun): RealRunsFile {
  const kept = file?.runs.filter((one) => one.kind !== run.kind || one.account !== run.account) ?? [];
  return {
    about:
      "Whole loans on Stellar testnet made with a real wallet extension or a real passkey, read from the public ledger by pnpm real-run:record. " +
      "That it was an extension or a real passkey, who did it and on what device is as stated by whoever ran it.",
    network: "testnet",
    runs: [...kept, run],
  };
}
