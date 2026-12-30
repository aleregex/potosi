/**
 * Records somebody who tried Potosí and agreed to be named, in
 * docs/evidence/testers.json, after checking on testnet that their account made
 * a complete loan on the deployed vault. It also brings
 * docs/evidence/accounts.json up to date, which counts that account.
 *
 * Usage:
 *   pnpm testers:add --issue <number> [--relation "<relation to the author>"]
 *   pnpm testers:add --name "<name>" --account G… [--relation "<…>"]
 *                    [--source "<where they agreed>"] [--said "<their words>"]
 *   pnpm testers:add --check
 *
 *   --issue     take the name, the account and the date from an issue of this
 *               repository, through GitHub's public API, without a token
 *   --name      somebody who agreed another way. Use it only if they did
 *   --dry-run   with either: check everything and write nothing
 *   --check     check every entry again, on testnet and on GitHub
 *
 * What is not given is recorded as "not stated". It only reads the network, and
 * takes no key. Exit status: 0 when done, 1 when somebody cannot be added, an
 * entry no longer holds or something could not be checked, 2 for wrong arguments.
 */
import { parseArgs } from "node:util";
import "./lib/keeper-resolve.ts";
import "./lib/json-modules.ts";
import type { LoanFile } from "./lib/judge-loan.ts";
import type { Files } from "./lib/testers-main.ts";

const USAGE = `Usage:
  pnpm testers:add --issue <number> [--relation "<relation to the author>"]
  pnpm testers:add --name "<name>" --account G… [--relation "<…>"] [--source "<where they agreed>"] [--said "<their words>"]
  pnpm testers:add --check
Add --dry-run to check somebody and write nothing.`;

const text = { type: "string" } as const;
const flag = { type: "boolean" } as const;
const OPTIONS = { issue: text, name: text, account: text, relation: text, source: text, said: text, "dry-run": flag, check: flag };

function wrong(why?: string): never {
  console.error(why === undefined ? USAGE : `testers: ${why}\n${USAGE}`);
  process.exit(2);
}

function options() {
  try {
    return parseArgs({ options: OPTIONS }).values;
  } catch (error) {
    return wrong((error as Error).message);
  }
}

const { issue, name, account, relation, source, said, check, "dry-run": dry = false } = options();
const given = [issue, name, account, relation, source, said];
if (check ? dry || given.some((value) => value !== undefined) : given.every((value) => value === undefined)) wrong(check ? "--check goes alone" : undefined);
if (given.some((value) => value !== undefined && value.trim() === "")) wrong("an option is empty");
if (!check && (issue === undefined ? name === undefined || account === undefined : [name, account, source, said].some((value) => value !== undefined))) wrong("give --issue, or --name with --account");
if (issue !== undefined && !/^[1-9]\d*$/.test(issue)) wrong("--issue takes the number of an issue");

// After the hooks above, which let lib/potosi load.
const { parseTesters } = await import("../lib/potosi/accounts.ts");
const { extendRecord, json, recordOfThisVault, save, saveRecord } = await import("./lib/accounts-record.ts");
const { issueNumber, namedTesters, NOT_STATED, TESTERS_FILE, written } = await import("./lib/testers.ts");
const { add, candidateOfIssue, recheck } = await import("./lib/testers-main.ts");

async function main(): Promise<number> {
  const { repository } = json<{ repository: string }>("package.json");
  const files: Files = {
    testers: parseTesters(json(TESTERS_FILE)),
    listed: new Set(json<Array<{ address: string }>>("docs/evidence/our-accounts.json").map(({ address }) => address)),
    loanAccount: json<LoanFile>("docs/evidence/judge-loan.json").account,
    repository,
  };

  if (check) {
    const record = recordOfThisVault();
    if (record === null) throw new Error("there is no record of the deployed vault: run pnpm record:accounts");
    const { problems, unread } = await recheck(files, record);
    for (const problem of problems) console.error(`NO LONGER HOLDS  ${problem}`);
    for (const one of unread) console.error(`COULD NOT CHECK  ${one}`);
    if (problems.length + unread.length > 0) return 1;
    console.log(`OK: ${namedTesters(files.testers.length)}${files.testers.length === 0 ? "" : ", and every entry holds"}`);
    return 0;
  }

  if (issueNumber(repository, source) !== null) wrong("an issue of this repository goes with --issue");
  const today = new Date().toISOString().slice(0, 10);
  const candidate =
    issue === undefined
      ? { name: name!.trim(), account: account!.trim(), date: today, agreedIn: source?.trim() ?? NOT_STATED, relation: relation?.trim() ?? NOT_STATED, ...(said === undefined ? {} : { said: said.trim() }) }
      : await candidateOfIssue(Number(issue), repository, relation?.trim());
  const { tester, testers, record } = await add(candidate, files, extendRecord);
  console.log(JSON.stringify(tester, null, 2));
  if (dry) {
    console.log("dry run: nothing was written");
    return 0;
  }
  saveRecord(record);
  save(TESTERS_FILE, written(testers));
  console.log(`${namedTesters(testers.length)}. Now run pnpm readme:figures, and commit README.md and docs/evidence`);
  return 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(`testers: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
