/**
 * Who may be named in docs/evidence/testers.json, and whether an entry still
 * holds. Used by `pnpm testers:add` and `pnpm judge`. The rules are pure; only
 * `transactionProblems` and `issueProblems` ask the network.
 */
import { StrKey } from "@stellar/stellar-sdk";
import { en } from "../../lib/i18n/en.ts";
import { es } from "../../lib/i18n/es.ts";
import { pt } from "../../lib/i18n/pt.ts";
import { TESTER_STEPS, type AccountsRecord, type Tester, type VaultEvent } from "../../lib/potosi/accounts.ts";
import { accountsNamed } from "../../lib/tester-issue.ts";
import { readIssue, type Issue } from "./github-issue.ts";
import { loanOf } from "./judge-accounts.ts";
import { horizonTransaction } from "./judge-net.ts";

export const TESTERS_FILE = "docs/evidence/testers.json";
export const NOT_STATED = "not stated";
const LOGIN = /^[A-Za-z0-9][A-Za-z0-9-]*$/;

/** What each step of a loan is called, in the order of `loanOf`. */
const STEPS = ["set bonds aside", "got dollars", "gave back all the dollars", "took its bonds back"];

const words = (text: string) => text.replace(/\s+/g, " ").trim();
const AGREEMENTS = [en, es, pt].map(({ free }) => words(free.tell.issue.agreement));
/** The words that agree, however the rest of the sentence is put. */
const CLAUSES = ["i agree to be named by my github user", "acepto que me nombren por mi usuario de github", "aceito ser nomeado pelo meu usuário do github"];
/** Whether a text agrees to be named: with the app's sentence as it is, or with the clause that does the agreeing inside a sentence of the writer's own. */
export function agrees(body: string): boolean {
  const said = words(body);
  return AGREEMENTS.some((agreement) => said.includes(agreement)) || CLAUSES.some((clause) => said.toLowerCase().includes(clause));
}

const ownerOf = (repository: string) => new URL(repository).pathname.split("/")[1];

/** Why whoever opened an issue cannot be somebody from outside, or null. */
export function authorProblem({ url, login }: Pick<Issue, "url" | "login">, repository: string): string | null {
  if (!LOGIN.test(login)) return `${url} has no author any more`;
  return login.toLowerCase() === ownerOf(repository).toLowerCase() ? `${url} is by ${login}, who owns the repository` : null;
}

/** The number of an issue of this repository, or null for any other place. */
export function issueNumber(repository: string, place: string | undefined): number | null {
  const found = place?.startsWith(`${repository}/issues/`) ? /^[1-9]\d*$/.exec(place.slice(`${repository}/issues/`.length)) : null;
  return found ? Number(found[0]) : null;
}

export const namedTesters = (count: number) => (count === 0 ? "no tester is named yet" : count === 1 ? "one tester is named" : `${count} testers are named`);

/** Whoever asks to be added, before their loan is looked up. */
export type Candidate = Required<Pick<Tester, "name" | "account" | "date" | "agreedIn" | "relation">> & Pick<Tester, "said">;

export function requireAddress(account: string): void {
  if (!StrKey.isValidEd25519PublicKey(account) && !StrKey.isValidContract(account)) throw new Error(`${account} is not a Stellar address: a letter is wrong or missing`);
}

/** What an issue says, or why it cannot name a tester. */
export function readCandidate(issue: Issue, repository: string, relation = NOT_STATED): Candidate {
  const { url, login, createdAt, body } = issue;
  const author = authorProblem(issue, repository);
  if (author !== null) throw new Error(author);
  const accounts = accountsNamed(body);
  if (accounts.length === 0) throw new Error(`${url} has no line "Account: G…"`);
  if (accounts.length > 1) throw new Error(`${url} names ${accounts.length} accounts, and one is needed`);
  if (!agrees(body)) throw new Error(`${url} does not hold the sentence that agrees to be named`);
  requireAddress(accounts[0]);
  return { name: login, account: accounts[0], date: createdAt.slice(0, 10), agreedIn: url, relation };
}

/** Why an account cannot be a visitor's, or null. `loanAccount` made the loan that `pnpm judge` decodes, with our script. */
export function whyOurs(account: string, listed: ReadonlySet<string>, decided: AccountsRecord["decided"], loanAccount: string): string | null {
  if (listed.has(account)) return `${account} is on the project's own list of accounts`;
  if (account === loanAccount) return `${account} is the project's own: our script made the recorded loan with it`;
  const tie = decided.find((decision) => decision.account === account);
  return tie === undefined ? null : `${account} is tied to the project by the transaction ${tie.hash}`;
}

/** The entry of somebody whose account made a complete loan. Throws with the first step that is missing. */
export function testerOf(candidate: Candidate, events: readonly VaultEvent[]): Tester {
  const { name, said, date, account, agreedIn, relation } = candidate;
  const loan = loanOf(events.filter((event) => event.account === account));
  if (loan.length < STEPS.length) {
    const done = loan.length === 0 ? "it" : `it ${STEPS.slice(0, loan.length).join(", ")}, and after that`;
    throw new Error(`${account} made no complete loan on the vault: ${done} never ${STEPS[loan.length]}`);
  }
  const [setAside, gotDollars, gaveBack] = loan.map(({ hash }) => hash);
  return { name, ...(said === undefined ? {} : { said }), date, account, agreedToBeNamed: true, agreedIn, relation, transactions: { setAside, gotDollars, gaveBack } };
}

const sorted = (testers: readonly Tester[]) => [...testers].sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.account < b.account ? -1 : 1));

/** The list with one more. A person and an account are named once. */
export function withTester(testers: readonly Tester[], tester: Tester): Tester[] {
  const before = testers.find(({ name, account }) => account === tester.account || name.toLowerCase() === tester.name.toLowerCase());
  if (before !== undefined) throw new Error(`already named: ${before.name}, with ${before.account}`);
  return sorted([...testers, tester]);
}

export const written = (testers: readonly Tester[]) => `${JSON.stringify(testers, null, 2)}\n`;

/** What is wrong with the list, by the files alone. */
export function testerProblems(testers: readonly Tester[], record: Pick<AccountsRecord, "events" | "decided">, listed: ReadonlySet<string>, loanAccount: string, repository: string): string[] {
  const problems: string[] = [];
  const once = (what: string, values: string[]) => {
    if (new Set(values).size !== values.length) problems.push(`the testers file names ${what} twice`);
  };
  once("an account", testers.map(({ account }) => account));
  once("a person", testers.map(({ name }) => name.toLowerCase()));
  if (sorted(testers).some((tester, at) => tester !== testers[at])) problems.push("the testers file is not in order of date");
  for (const { name, account, agreedIn, relation, transactions } of testers) {
    if (agreedIn === undefined || relation === undefined || transactions === undefined) {
      problems.push(`${name}: the entry lacks where they agreed, their relation or the transactions`);
      continue;
    }
    if (issueNumber(repository, agreedIn) !== null && (!LOGIN.test(name) || name.toLowerCase() === ownerOf(repository).toLowerCase())) problems.push(`${name} is not the GitHub name of a visitor`);
    const ours = whyOurs(account, listed, record.decided, loanAccount);
    if (ours !== null) problems.push(`${name}: ${ours}`);
    const own = record.events.filter((event) => event.account === account);
    if (own.length === 0) problems.push(`${name}'s account is not in the recorded accounts: run pnpm record:accounts`);
    else if (loanOf(own).length < STEPS.length) problems.push(`${name}'s account made no complete loan by the record`);
    else if (loanOf(own.filter(({ hash }) => Object.values(transactions).includes(hash))).length !== TESTER_STEPS.length) problems.push(`${name}: the three transactions are not the steps of a loan of that account`);
  }
  return problems;
}

/** Asks Horizon for the three transactions: each succeeded, in the recorded ledger, and names the account and the vault. */
export async function transactionProblems({ name, account, transactions }: Tester, events: readonly VaultEvent[], vault: string): Promise<string[]> {
  const raw = (address: string) => Buffer.from(StrKey.isValidContract(address) ? StrKey.decodeContract(address) : StrKey.decodeEd25519PublicKey(address));
  const problems: string[] = [];
  for (const hash of Object.values(transactions ?? {})) {
    const event = events.find((one) => one.hash === hash && one.account === account);
    const transaction = await horizonTransaction(hash);
    if (transaction === null) {
      problems.push(`${name}: testnet has no transaction ${hash}`);
      continue;
    }
    // An event's id opens with its place in the chain, whose upper half is the ledger.
    const ledger = event && Number(BigInt(event.id.split("-")[0]) >> 32n);
    const envelope = Buffer.from(transaction.envelope_xdr, "base64");
    const names = [account, vault].every((address) => envelope.includes(raw(address)));
    if (!transaction.successful || transaction.ledger !== ledger || !names) problems.push(`${name}: testnet does not show ${hash} as that account's`);
  }
  return problems;
}

/** Asks GitHub for the issue of a tester who agreed in one. Nothing to ask for the others. */
export async function issueProblems(tester: Tester, repository: string): Promise<string[]> {
  const number = issueNumber(repository, tester.agreedIn);
  if (number === null) return [];
  const issue = await readIssue(repository, number);
  if (issue === null) return [`${tester.name}: the repository has no issue ${number}`];
  try {
    const { name, account } = readCandidate(issue, repository);
    return [
      ...(name === tester.name ? [] : [`${tester.name}: issue ${number} is by ${name}`]),
      ...(account === tester.account ? [] : [`${tester.name}: issue ${number} names ${account}`]),
    ];
  } catch (error) {
    return [`${tester.name}: ${(error as Error).message}`];
  }
}
