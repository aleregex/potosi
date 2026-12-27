/** The checks of `pnpm judge`. Those in `OFFLINE` read files of this repository and nothing else. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Account, Address, Contract, Networks, StrKey, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { ACCOUNT_EVENTS, countAccounts, mergeEvents, parseTesters, type AccountsRecord, type VaultEvent } from "../../lib/potosi/accounts.ts";
import { replayFebruary } from "../../lib/potosi/february.ts";
import { formatAmount } from "../../lib/potosi/units.ts";
import { figures as accrualFigures } from "./accrual.ts";
import { recheckHistory } from "./accrual-main.ts";
import { differences, eventOfReply, madeACompleteLoan, recordProblems, recount } from "./judge-accounts.ts";
import { answerProblems, checkClaims, NoAnswer, parseClaims, type Answers, type Claim, type Observation } from "./claims.ts";
import { checkLoan, comparableMeta, LOAN_FILE, type LoanFile } from "./judge-loan.ts";
import { addressExists, asPrinted, contractCode, contractCodeHash, horizonTransaction, horizonUrl, request, rpcCall, rpcTransaction, twice } from "./judge-net.ts";
import { line, type CheckResult, type Criterion, type Report } from "./judge-report.ts";
import { COVERAGE_FILE, coverageProblems, percent, type CoverageRecord } from "./coverage.ts";
import { MUTATION_FILE, mutationProblems, SUITES, viable, type MutationRecord } from "./mutation.ts";
import { allBrokenLinks, collect, filled, linkCount, miscounted, PAGES, read, ROOT, shown } from "./readme-pages.ts";
import { CRATES, recordedHashes, wasmFile } from "./wasm-hashes.ts";

const ANSWERS = "docs/evidence/claims-observed.json";

/** One check. It returns what it saw, or throws what is wrong. */
interface Check {
  id: string;
  title: string;
  criteria: readonly Criterion[];
  run: () => string | Promise<string>;
}

const json = <T>(path: string) => JSON.parse(read(path)) as T;
const fileSha256 = (path: string) => createHash("sha256").update(readFileSync(join(ROOT, path))).digest("hex");

function demand(problems: string[]): void {
  if (problems.length > 0) throw new Error(problems.join("; "));
}

interface Deployment {
  bond: { contractId: string };
  price: { contractId: string };
  ptsi: { contractId: string };
  vault: { contractId: string };
  testOracles: { contractId: string }[];
}

// ---- Without a network ----

function recordedLoan(): string {
  const { bond, price, ptsi, vault } = json<Deployment>("deployments/testnet.json");
  const contracts = { bond: bond.contractId, price: price.contractId, ptsi: ptsi.contractId, vault: vault.contractId };
  const { problems, seen } = checkLoan(json<LoanFile>(LOAN_FILE), contracts);
  demand(problems);
  return seen;
}

function priceRule(): string {
  const { analysis, problems } = recheckHistory();
  const { worstSingleMilliBps, worstAnySilenceMilliBps } = accrualFigures(analysis);
  // The README's figures are these two rounded up to two decimals.
  const figures = collect();
  const readme = read("README.md");
  for (const name of ["accrual-worst", "accrual-worst-silence"]) {
    if (shown(readme, name) !== figures[name]) problems.push(`README.md says ${shown(readme, name)} basis points, recomputed ${figures[name]}`);
  }
  demand(problems);
  const bps = (milli: string) => (Number(milli) / 1000).toFixed(3);
  return `${analysis.points.length} official values of USTRY; at most ${bps(worstSingleMilliBps)} basis points too high, ${bps(worstAnySilenceMilliBps)} after any silence`;
}

function february(): string {
  const { problems, naiveLent, bondsWorth, potosiLent, loans } = replayFebruary();
  demand(problems);
  const dollars = (value: bigint) => `$${formatAmount(value, { maxDecimals: 0 })}`;
  return `at the pushed price a naive lender gives ${dollars(naiveLent)} for bonds worth ${dollars(bondsWorth)}; our rules give ${dollars(potosiLent)} and refuse all ${loans.length} loans`;
}

const hashes = () => recordedHashes(json("deployments/testnet.json"), json("docs/claims.json"));

function fingerprints(): string {
  const recorded = hashes();
  demand(
    recorded.flatMap(({ crate, sha256, source }) => {
      const found = fileSha256(wasmFile(crate));
      return found === sha256 ? [] : [`${wasmFile(crate)} has SHA-256 ${found}, and ${source} says ${sha256}`];
    }),
  );
  return `${recorded.length} compiled contracts have the recorded SHA-256 (pnpm wasm:hashes rebuilds them from source)`;
}

const isMarket = (name: string) => /^(market|assets|networks|earn|fee|quote)-/.test(name);

/** The figures of the pages that pass `wanted`, compared with their sources. */
function compareFigures(wanted: (name: string) => boolean): number {
  const figures = collect();
  let count = 0;
  const problems: string[] = [];
  for (const path of PAGES) {
    const page = read(path);
    const right = filled(path, figures);
    for (const [, name] of page.matchAll(/<!-- figure:([a-z-]+) -->/g)) {
      if (!wanted(name)) continue;
      count += 1;
      if (shown(page, name) !== shown(right, name)) problems.push(`${path}: ${name} is ${shown(page, name).trim()}, and its source gives ${shown(right, name).trim()}`);
    }
  }
  demand(problems);
  return count;
}

function marketFigures(): string {
  const count = compareFigures(isMarket);
  const { "assets-total": total, "assets-date": date, "market-total": ustry } = collect();
  return `${count} figures equal their recorded sources; on ${date} Stellar held ${total} of tokenized Treasuries, ${ustry} of it USTRY`;
}

function readmeFigures(): string {
  const count = compareFigures((name) => !isMarket(name));
  demand(miscounted());
  const undated = collect()["first-commit"] === undefined ? ", except the first commit's date: no git history here" : "";
  return `${count} generated figures equal their source files${undated}`;
}

function readmeLinks(): string {
  demand(allBrokenLinks());
  return `${linkCount("README.md")} local links of README.md point to files and headings that exist`;
}

function claimsFile(): string {
  const { claims } = parseClaims(read("docs/claims.json"));
  const { answers } = json<{ answers: Answers }>(ANSWERS);
  demand(answerProblems(claims, answers));
  const oldest = claims.map(({ id }) => answers[id].at).sort()[0].slice(0, 10);
  return `${claims.length} claims of a known kind, each with a recorded answer that supports it, none older than ${oldest}`;
}

const ACCOUNTS = "docs/evidence/accounts.json";

function accountFiles() {
  return {
    record: json<AccountsRecord>(ACCOUNTS),
    ours: json<{ address: string; what: string }[]>("docs/evidence/our-accounts.json"),
    testers: parseTesters(json("docs/evidence/testers.json")),
  };
}

function recordedAccounts(): string {
  const { record, ours, testers } = accountFiles();
  demand(recordProblems(record, json<Deployment>("deployments/testnet.json").vault.contractId, ours, testers));
  const { accounts, ours: mine, cannotTell, notOurs } = record.totals;
  const day = new Date(record.recordedAt * 1000).toISOString().slice(0, 10);
  return `on ${day}, ${accounts} accounts had used the vault: ${mine} ours, ${cannotTell} cannot tell, ${notOurs} confirmed not ours; ${testers.length} named testers`;
}

/** The records of the runs, not the runs: those need Rust and take an hour. */
function mutantsAndCoverage(): string {
  const mutation = json<MutationRecord>(MUTATION_FILE);
  const coverage = json<CoverageRecord>(COVERAGE_FILE);
  demand([...mutationProblems(mutation, ROOT), ...coverageProblems(coverage, ROOT)]);
  const caught = SUITES.map((suite) => `${suite} ${mutation[suite].caught} of ${viable(mutation[suite])}`);
  const left = SUITES.reduce((sum, suite) => sum + mutation[suite].survivors.length, 0);
  const { price, vault } = coverage.contracts;
  return `recorded: mutants caught, ${caught.join(", ")}; each of the ${left} others has a written reason; lines run by tests, price ${percent(price.totals.lines!)}, vault ${percent(vault.totals.lines!)}`;
}

const OFFLINE: Check[] = [
  { id: "loan", title: "recorded loan", criteria: ["working product"], run: recordedLoan },
  { id: "price-rule", title: "price rule on real history", criteria: ["innovation"], run: priceRule },
  { id: "february", title: "February replay", criteria: ["innovation"], run: february },
  { id: "fingerprints", title: "contract fingerprints", criteria: ["code quality"], run: fingerprints },
  { id: "market", title: "market figures", criteria: ["market fit"], run: marketFigures },
  { id: "readme-figures", title: "README figures", criteria: ["code quality"], run: readmeFigures },
  { id: "readme-links", title: "README local links", criteria: ["code quality"], run: readmeLinks },
  { id: "claims", title: "claims and their answers", criteria: ["working product", "code quality"], run: claimsFile },
  { id: "accounts", title: "recorded accounts", criteria: ["working product"], run: recordedAccounts },
  { id: "mutants", title: "mutants and coverage", criteria: ["code quality"], run: mutantsAndCoverage },
];

// ---- Against the network ----

async function loanOnNetwork(): Promise<string> {
  const { transactions } = json<LoanFile>(LOAN_FILE);
  const problems: string[] = [];
  let compared = 0;
  for (const { name, hash, ledger, successful, envelopeXdr, resultXdr, resultMetaXdr } of transactions) {
    const found = await horizonTransaction(hash);
    if (found === null) {
      problems.push(`${name}: testnet has no transaction ${hash}`);
      continue;
    }
    if (found.envelope_xdr !== envelopeXdr) problems.push(`${name}: the network has another envelope`);
    if (found.result_xdr !== resultXdr) problems.push(`${name}: the network has another result`);
    if (found.ledger !== ledger || found.successful !== successful) problems.push(`${name}: the network has another ledger or outcome`);
    const recent = await rpcTransaction(hash);
    if (recent.status === "NOT_FOUND") continue;
    compared += 1;
    if (comparableMeta(recent.resultMetaXdr) !== comparableMeta(resultMetaXdr)) problems.push(`${name}: the network has other metadata`);
  }
  demand(problems);
  const meta = compared === transactions.length ? "the metadata agrees too" : `metadata compared for ${compared}: the public RPC forgets it after about 7 days`;
  return `${transactions.length} envelopes and results equal the network's, byte for byte; ${meta}`;
}

async function codeOnNetwork(): Promise<string> {
  const deployment = json<Deployment>("deployments/testnet.json");
  const recorded = hashes();
  const problems: string[] = [];
  let contracts = 0;
  for (const crate of CRATES) {
    const { sha256 } = recorded.find((entry) => entry.crate === crate)!;
    for (const { contractId } of crate === "test-oracle" ? deployment.testOracles : [deployment[crate]]) {
      contracts += 1;
      const running = await contractCodeHash(contractId);
      if (running !== sha256) problems.push(`${crate} ${contractId} runs ${running || "no code"}, not ${sha256}`);
    }
    const code = await contractCode(sha256);
    if (code === null || !readFileSync(join(ROOT, wasmFile(crate))).equals(code)) problems.push(`${wasmFile(crate)} is not what the network holds`);
  }
  demand(problems);
  return `${contracts} contracts run the ${recorded.length} files of deployments/wasm, byte for byte`;
}

/** Simulates a read-only call, unsigned, from a public key. */
async function call({ contractId, function: name, args, expected }: Extract<Claim, { kind: "view" }>, source: string): Promise<unknown> {
  const values = Object.entries(args).map(([argument, value]) => {
    if (!StrKey.isValidEd25519PublicKey(value) && !StrKey.isValidContract(value)) throw new Error(`${argument}: only addresses can be passed`);
    return new Address(value).toScVal();
  });
  const transaction = new TransactionBuilder(new Account(source, "0"), { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(new Contract(contractId).call(name, ...values))
    .setTimeout(0)
    .build()
    .toEnvelope()
    .toXdr("base64");
  const { error, results } = await rpcCall<{ error?: string; results?: { xdr: string }[] }>("simulateTransaction", { transaction });
  if (error !== undefined || !results?.[0]) throw new Error((error ?? "no result").split("\n")[0]);
  const value = asPrinted(xdr.ScVal.fromXdr(results[0].xdr, "base64"));
  // A variant of a Rust enum arrives as a list, its name and its content. The CLI knows the type and prints {name: content}.
  const variant = typeof expected === "object" && expected !== null && !Array.isArray(expected) && Object.keys(expected).length === 1;
  return variant && Array.isArray(value) && value.length === 2 && typeof value[0] === "string" ? { [value[0]]: value[1] } : value;
}

async function claimsOnNetwork(): Promise<string> {
  const { claims, sourceAccount } = parseClaims(read("docs/claims.json"));
  const remote = claims.filter(({ kind }) => kind !== "command");
  const results = await checkClaims(remote, async (claim): Promise<Observation> => {
    if (claim.kind === "tx") {
      const found = await horizonTransaction(claim.hash);
      return found === null ? { kind: "tx", found: false } : { kind: "tx", found: true, successful: found.successful };
    }
    if (claim.kind === "wasm") return { kind: "wasm", sha256: (await contractCodeHash(claim.contractId)) ?? "" };
    if (claim.kind === "view") return { kind: "view", value: await call(claim, sourceAccount) };
    throw new Error("runs a local program");
  });
  const failed = results.filter(({ result }) => result === "FAIL");
  const silent = failed.find(({ detail }) => detail.startsWith("the network did not answer"));
  const wrong = failed.filter(({ detail }) => !detail.startsWith("the network did not answer"));
  demand(wrong.map(({ id, detail }) => `${id}: ${detail}`));
  if (silent) throw new NoAnswer(silent.detail);
  return `${remote.length} claims of kind tx, wasm and view hold now; not run: ${claims.length - remote.length} of kind command, which start local programs (pnpm proof)`;
}

const LINK = /https:\/\/stellar\.expert\/explorer\/testnet\/(tx|contract|account)\/([A-Za-z0-9]+)/g;

/** Looks up what each explorer link of a page names, on the network itself: the explorer answers 200 to anything. */
async function linkedOnNetwork(page: string): Promise<string> {
  const links = new Map([...page.matchAll(LINK)].map(([url, kind, id]) => [url, { kind, id }]));
  if (links.size === 0) throw new Error("it links to no address or transaction");
  const missing: string[] = [];
  let transactions = 0;
  for (const [url, { kind, id }] of links) {
    if (kind === "tx") transactions += 1;
    const valid = kind === "tx" ? /^[0-9a-f]{64}$/.test(id) : StrKey.isValidContract(id) || StrKey.isValidEd25519PublicKey(id);
    const exists = valid && (kind === "tx" ? (await horizonTransaction(id)) !== null : await addressExists(id));
    if (!exists) missing.push(`not on testnet: ${url}`);
  }
  demand(missing);
  return `${links.size - transactions} linked addresses and ${transactions} linked transactions exist on testnet`;
}

/** The live site, as docs/claims.json names it. */
function siteUrl(): string {
  if (process.env.POTOSI_SITE_URL) return process.env.POTOSI_SITE_URL.replace(/\/+$/, "");
  const claim = parseClaims(read("docs/claims.json")).claims.find(({ id }) => id === "live-site");
  const url = claim?.kind === "command" ? claim.command.find((word) => word.startsWith("https://")) : undefined;
  if (url === undefined) throw new Error("docs/claims.json does not name the live site");
  return url.replace(/\/+$/, "");
}

async function proofPage(): Promise<string> {
  const url = `${siteUrl()}/proof`;
  // Stellar answered before this ran, so a silent site is the site's own failure.
  const { status, text } = await twice(() => request(url)).catch((error: Error) => {
    throw new Error(`the live site did not answer: ${error.message}`);
  });
  if (status !== 200) throw new Error(`${url} answered ${status}: the live site does not serve this page`);
  return `${url}: ${await linkedOnNetwork(text)}`;
}

interface EventsReply {
  events: Parameters<typeof eventOfReply>[0][];
  cursor: string;
  latestLedger: number;
  latestLedgerCloseTime: string;
}

/** The vault's events the RPC still has, from `since` ledgers on, asked and read without the app's own client. */
async function eventsOnNetwork(vault: string, since: number) {
  const { oldestLedger } = await rpcCall<{ oldestLedger: number }>("getHealth");
  // The oldest ledger moves on while the requests are on their way.
  const startLedger = Math.max(since, oldestLedger + 120);
  const filters = [{ type: "contract", contractIds: [vault] }];
  const replies: EventsReply["events"] = [];
  let cursor: string | undefined;
  for (;;) {
    const page: EventsReply = await rpcCall("getEvents", { filters, ...(cursor === undefined ? { startLedger } : {}), pagination: { limit: 1000, ...(cursor === undefined ? {} : { cursor }) } });
    replies.push(...page.events);
    // A cursor names a ledger in its upper half.
    const reached = Number(BigInt(page.cursor.split("-")[0]) >> 32n);
    if (reached >= page.latestLedger || page.cursor === cursor) return { replies, startLedger, now: Number(page.latestLedgerCloseTime) };
    cursor = page.cursor;
  }
}

/** The counts the page would show now, against a count of the same events made apart from it. */
async function accountsOnNetwork(): Promise<string> {
  const { record, ours, testers } = accountFiles();
  const { replies, now } = await eventsOnNetwork(record.vault, record.deployed.ledger);
  const listed = new Set(ours.map(({ address }) => address));
  const network = replies.flatMap((reply) => eventOfReply(reply, ACCOUNT_EVENTS) ?? []);
  const problems: string[] = [];

  // What both have must be the same, and nothing from before the reading may be missing from the record.
  const kept = new Map(record.events.map((event) => [event.id, JSON.stringify(event)]));
  for (const event of network) {
    const recorded = kept.get(event.id);
    if (recorded === undefined && event.time < record.recordedAt) problems.push(`event ${event.id} is on the network and not in the record`);
    if (recorded !== undefined && recorded !== JSON.stringify(event)) problems.push(`event ${event.id} is recorded differently`);
  }
  const first = network[0]?.time ?? now;
  const found = new Set(network.map(({ id }) => id));
  problems.push(...record.events.filter(({ id, time }) => time > first && !found.has(id)).map(({ id }) => `event ${id} is recorded and not on the network`));

  const every = new Map<string, VaultEvent>([...record.events, ...network].map((event) => [event.id, event]));
  const merged = [...every.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  const { decodeVaultEvent } = await import("../../lib/potosi/soroban/account-events.ts");
  const asTheApp = replies.flatMap((reply) => {
    const topic = reply.topic.map((text) => xdr.ScVal.fromXdr(text, "base64"));
    return decodeVaultEvent({ ...reply, topic, value: xdr.ScVal.fromXdr(reply.value, "base64") }) ?? [];
  });
  const page = countAccounts(mergeEvents(record.events, asTheApp), listed, new Set(testers.map(({ account }) => account)), now);
  problems.push(...differences(page, recount(merged, listed, testers, now)));

  for (const { name, account } of testers) {
    if (!madeACompleteLoan(merged.filter((event) => event.account === account))) problems.push(`${name}'s account made no complete loan`);
  }
  demand(problems);
  const loans = testers.length === 0 ? "no tester is named yet" : `each of the ${testers.length} named testers' accounts made a complete loan`;
  return `${network.length} events agree with the record; counted apart from the page, ${page.accounts} accounts: ${page.ours} ours, ${page.cannotTell} cannot tell, ${page.notOurs} not ours; ${loans}`;
}

const LIVE: Check[] = [
  { id: "loan-live", title: "loan on the network", criteria: ["working product"], run: loanOnNetwork },
  { id: "code-live", title: "code on the network", criteria: ["code quality"], run: codeOnNetwork },
  { id: "claims-live", title: "claims on the network", criteria: ["working product", "code quality"], run: claimsOnNetwork },
  { id: "readme-live", title: "README links on the network", criteria: ["working product"], run: () => linkedOnNetwork(read("README.md")) },
  { id: "accounts-live", title: "accounts on the network", criteria: ["working product"], run: accountsOnNetwork },
  { id: "proof-page", title: "live proof page", criteria: ["working product"], run: proofPage },
];

/** Why the network cannot be asked, or null when both services answer. */
async function outage(): Promise<string | null> {
  try {
    await Promise.all([rpcCall("getHealth"), twice(() => request(horizonUrl()))]);
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}

// ---- Running them ----

export async function runChecks(live: boolean, print: (line: string) => void): Promise<Report> {
  const started = performance.now();
  const checks: CheckResult[] = [];
  let network: string | undefined;

  async function runOne({ id, title, criteria, run }: Check): Promise<void> {
    const from = performance.now();
    let result: CheckResult["result"] = "FAIL";
    let detail: string;
    try {
      detail = await run();
      result = "PASS";
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      const silent = error instanceof NoAnswer;
      if (silent) network ??= reason;
      detail = silent ? `not compared, the network did not answer: ${reason}` : reason;
    }
    const check = { id, title, result, detail, ms: Math.round(performance.now() - from), criteria };
    checks.push(check);
    print(line(check));
  }

  for (const check of OFFLINE) await runOne(check);
  if (live) {
    const silent = await outage();
    for (const check of LIVE) {
      await runOne(silent === null ? check : { ...check, run: () => Promise.reject(new NoAnswer(silent)) });
    }
  }
  const seconds = Math.round((performance.now() - started) / 100) / 10;
  return { passed: checks.every(({ result }) => result === "PASS"), live, seconds, ...(network === undefined ? {} : { network }), checks };
}
