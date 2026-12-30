/** What `pnpm testers:add` does, apart from its arguments and its files. */
import type { AccountsRecord, Tester } from "../../lib/potosi/accounts.ts";
import type { Extension } from "./accounts-record.ts";
import { NoAnswer } from "./claims.ts";
import { readIssue } from "./github-issue.ts";
import { issueProblems, readCandidate, requireAddress, testerOf, testerProblems, transactionProblems, whyOurs, withTester, type Candidate } from "./testers.ts";

export interface Files {
  testers: readonly Tester[];
  /** The addresses of our own list. */
  listed: ReadonlySet<string>;
  /** Who made the loan of docs/evidence/judge-loan.json. */
  loanAccount: string;
  repository: string;
}

export async function candidateOfIssue(number: number, repository: string, relation?: string): Promise<Candidate> {
  const issue = await readIssue(repository, number);
  if (issue === null) throw new Error(`${repository} has no issue ${number}`);
  return readCandidate(issue, repository, relation);
}

/** The new list and the record that goes with it, or an error that says why not. Writes nothing. */
export async function add(candidate: Candidate, files: Files, extend: (options: Extension) => Promise<{ record: AccountsRecord }>): Promise<{ tester: Tester; testers: Tester[]; record: AccountsRecord }> {
  const { account } = candidate;
  requireAddress(account);
  const refuseOurs = (decided: AccountsRecord["decided"]) => {
    const why = whyOurs(account, files.listed, decided, files.loanAccount);
    if (why !== null) throw new Error(why);
  };
  refuseOurs([]);
  const named = new Set([...files.testers.map((tester) => tester.account), account]);
  const { record } = await extend({ named, only: account });
  // Reading may have found the transaction that ties it to us.
  refuseOurs(record.decided);
  const tester = testerOf(candidate, record.events);
  return { tester, testers: withTester(files.testers, tester), record };
}

export interface Asked {
  problems: string[];
  /** What could not be checked, because testnet or GitHub did not answer. */
  unread: string[];
}

/** Asks testnet for the transactions of each entry, and GitHub for its issue. One that is silent hides nothing the other says. */
export async function askAgain(testers: readonly Tester[], events: AccountsRecord["events"], vault: string, repository: string): Promise<Asked> {
  const problems: string[] = [];
  const unread: string[] = [];
  for (const tester of testers) {
    for (const ask of [() => transactionProblems(tester, events, vault), () => issueProblems(tester, repository)]) {
      try {
        problems.push(...(await ask()));
      } catch (error) {
        if (!(error instanceof NoAnswer)) throw error;
        unread.push(`${tester.name}: ${error.message}`);
      }
    }
  }
  return { problems, unread };
}

/** Every entry again, by the files and by the network. */
export async function recheck({ testers, listed, loanAccount, repository }: Files, record: AccountsRecord): Promise<Asked> {
  const { problems, unread } = await askAgain(testers, record.events, record.vault, repository);
  return { problems: [...testerProblems(testers, record, listed, loanAccount, repository), ...problems], unread };
}
