/** The generated parts of the first lines of README.md that no other module gives. Used by `readme-pages.ts`. */
import type { AccountsRecord } from "../../lib/potosi/accounts.ts";
import { HOUR, type Params } from "../../lib/potosi/params.ts";
import { FEE_PER_THOUSAND } from "../../lib/potosi/pool.ts";
import { grouped, longDate } from "./readme.ts";
import { namedTesters } from "./testers.ts";

const TRANSACTION = "https://stellar.expert/explorer/testnet/tx";

export interface Loan {
  recordedAt: string;
  transactions: { name: string; hash: string; closedAt: number }[];
}

export interface ThirdParty {
  readOn: string;
  packages: { name: string; version: string; licence: string; from: "npm" | "crates.io" }[];
  contracts: { name: string; licence: string; url: string }[];
}

/** How long a run of `pnpm judge` took, written by `pnpm readme:figures --update`. */
export interface JudgeRun {
  ranAt: string;
  seconds: number;
  /** How many checks it made. */
  checks: number;
}

/** How long `pnpm test:contracts` took with nothing compiled, written by `pnpm readme:figures --time-contracts`. */
export interface ContractsTime {
  ranAt: string;
  seconds: number;
  machine: string;
}

export interface FirstScreen {
  loan: Loan;
  accounts: Pick<AccountsRecord, "recordedAt" | "totals">;
  /** How many people docs/evidence/testers.json names. */
  testers: number;
  params: Params;
  thirdParty: ThirdParty;
  judge: JudgeRun;
  contractsTime: ContractsTime;
  /** The source of the browser test that times the path from the one tap. */
  oneTapTest: string;
}

const LOAN_STEPS: [name: string, words: string][] = [
  ["faucet", "test bonds received"],
  ["deposit", "bonds set aside"],
  ["mint", "dollars out"],
  ["repay", "dollars given back"],
  ["withdraw", "bonds free"],
];

function transaction(loan: Loan, name: string) {
  const found = loan.transactions.find((one) => one.name === name);
  if (!found) throw new Error(`the recorded loan has no transaction called "${name}"`);
  return found;
}

const link = (loan: Loan, name: string, words: string) => `[${words}](${TRANSACTION}/${transaction(loan, name).hash})`;

/** docs/templates/video.json: the address of the video, or null while there is none. */
export interface Video {
  url: string | null;
}

/** What follows the live link in README.md: the video's, or nothing at all. */
export function videoLink({ url }: Video): string {
  if (url === null) return "";
  if (!/^https:\/\/[^\s()<>"]+$/.test(url)) throw new Error("the url of docs/templates/video.json is not an https address, nor null");
  return ` [Watch the video](${url}).`;
}

/** The limit the test sets, in seconds: `const PATH_LIMIT_MS = 90_000;` gives 90. */
export function oneTapSeconds(source: string): number {
  const found = /^const PATH_LIMIT_MS = ([\d_]+);$/m.exec(source)?.[1];
  if (!found) throw new Error("the one-tap test has no PATH_LIMIT_MS");
  return Number(found.replaceAll("_", "")) / 1000;
}

/** Consecutive versions of one package become one entry. */
function packages(all: ThirdParty["packages"]): string {
  const versions = new Map<string, string[]>();
  for (const { name, version, licence } of all) {
    const key = `${name}|${licence}`;
    versions.set(key, [...(versions.get(key) ?? []), version]);
  }
  return [...versions].map(([key, found]) => `\`${key.split("|")[0]}\` ${found.join(" and ")} (${key.split("|")[1]})`).join(", ");
}

/** The pool price at which buying PTSI to exchange it for bonds stops paying: what is left of 1 after the redemption fee and the pool's. */
export const floorOfPtsi = ({ redeemFeeBps }: Pick<Params, "redeemFeeBps">) => ((1 - redeemFeeBps / 10_000) * (1 - Number(FEE_PER_THOUSAND) / 1_000)).toFixed(3);

export function firstScreenFigures({ loan, accounts, testers, params, thirdParty, judge, contractsTime, oneTapTest }: FirstScreen): Record<string, string> {
  const { totals } = accounts;
  const percent = (bps: number) => `${bps / 100}%`;
  return {
    "limit-fresh": percent(params.ltvFreshBps),
    "limit-aged": percent(params.ltvAgedBps),
    "loan-date": longDate(new Date(transaction(loan, "withdraw").closedAt * 1000).toISOString()),
    "loan-links": LOAN_STEPS.map(([name, words]) => link(loan, name, words)).join(", "),
    "loan-refused": link(loan, "refused", "a request over the limit, refused"),
    "one-tap-limit": `${oneTapSeconds(oneTapTest)} seconds`,
    "reading-age": `${params.oracleMaxAgeSecs / HOUR} hours`,
    "pause-age": `${params.pauseSecs / HOUR} hours`,
    "aged-age": `${params.agedSecs / HOUR} hours`,
    "close-line": percent(params.closeLtvBps),
    "redeem-line": percent(params.redeemFromMinLtvBps),
    "ptsi-floor": floorOfPtsi(params),
    "judge-time": `${judge.seconds.toFixed(1)} seconds`,
    "judge-date": longDate(judge.ranAt),
    "contracts-time": `${Math.ceil(contractsTime.seconds / 60)} minutes`,
    "contracts-machine": contractsTime.machine,
    "accounts-date": longDate(new Date(accounts.recordedAt * 1000).toISOString()),
    "accounts-total": grouped(totals.accounts),
    "accounts-ours": grouped(totals.ours),
    "accounts-cannot-tell": grouped(totals.cannotTell),
    "accounts-not-ours": grouped(totals.notOurs),
    "testers-named": namedTesters(testers),
    "third-party-packages": packages(thirdParty.packages),
    "third-party-contracts": thirdParty.contracts.map(({ name, licence, url }) => `${name} ([${licence}](${url}))`).join(", "),
  };
}
