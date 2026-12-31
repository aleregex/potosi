/** The checks of `pnpm judge`. Those in `OFFLINE` read files of this repository and nothing else. */
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { StrKey, xdr } from "@stellar/stellar-sdk";
import { ACCOUNT_EVENTS, countAccounts, mergeEvents, oursOf, parseTesters, type AccountsRecord, type VaultEvent } from "../../lib/potosi/accounts.ts";
import { replayFebruary } from "../../lib/potosi/february.ts";
import { formatAmount } from "../../lib/potosi/units.ts";
import { figures as accrualFigures } from "./accrual.ts";
import { appRunProblems, countProblems } from "./app-tests.ts";
import { recheckHistory } from "./accrual-main.ts";
import { chosenShare, recheckFreshness } from "./freshness-main.ts";
import { comparedProblems, FEBRUARY_FILE, type FebruaryRecord } from "./february-record.ts";
import { stillShown } from "./account-owners.ts";
import { differences, eventOfReply, madeACompleteLoan, recordProblems, recount } from "./judge-accounts.ts";
import { answerProblems, checkClaims, NoAnswer, parseClaims, type Answers, type Claim, type Observation } from "./claims.ts";
import { checkLoan, comparableMeta, LOAN_FILE, type LoanFile } from "./judge-loan.ts";
import { describeNow, whyNoLoan, type Now } from "./judge-now.ts";
import { OWNER_RUNS, ownerRunsLive } from "./judge-owner-runs.ts";
import { siteUrl } from "./live-site.ts";
import { addressExists, argumentValue, contractCode, contractCodeHash, horizonTransaction, horizonUrl, request, rpcCall, rpcTransaction, simulate, twice } from "./judge-net.ts";
import { issueNumber, namedTesters, testerProblems, TESTERS_FILE } from "./testers.ts";
import { askAgain } from "./testers-main.ts";
import { line, type CheckResult, type Criterion, type Report } from "./judge-report.ts";
import type { MarketAssets } from "./market-assets.ts";
import { recordProblems as roundTripProblems, ROUND_TRIPS_FILE, wanted, type SavedRecord } from "./round-trips-record.ts";
import { COVERAGE_FILE, coverageProblems, percent, type CoverageRecord } from "./coverage.ts";
import { MUTATION_FILE, mutationProblems, SUITES, viable, type MutationRecord } from "./mutation.ts";
import { allBrokenLinks, collect, COUNTS, figuresOn, linkCount, miscounted, PAGES, read, README, readmeDifference, ROOT, type Counts } from "./readme-pages.ts";
import { grouped } from "./readme.ts";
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
  testOracles: { contractId: string; standsFor: string }[];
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
  const onReadme = figuresOn(README, collect());
  for (const name of ["accrual-worst", "accrual-worst-silence"]) {
    const found = onReadme.find((one) => one.name === name);
    if (found?.shown !== found?.right || !found) problems.push(`README.md says ${found?.shown ?? "nothing about the"} basis points, recomputed ${collect()[name]}`);
  }
  demand(problems);
  const bps = (milli: string) => (Number(milli) / 1000).toFixed(3);
  return `${analysis.points.length} official values of USTRY; at most ${bps(worstSingleMilliBps)} basis points too high, ${bps(worstAnySilenceMilliBps)} after any silence`;
}

function freshness(): string {
  const { freshness: found, problems } = recheckFreshness();
  demand(problems);
  const days = Math.floor((found.to - found.from) / 86_400);
  return `over ${days} days of USTRY's two real price sources, the age limit of ${found.chosen! / 3600} hours keeps dollars available ${chosenShare(found)} of the time`;
}

function february(): string {
  const record = json<FebruaryRecord>(FEBRUARY_FILE);
  const { problems, naiveLent, bondsWorth, potosiLent, loans } = replayFebruary();
  demand([...comparedProblems(record), ...problems]);
  const dollars = (value: bigint) => `$${formatAmount(value, { maxDecimals: 0 })}`;
  return `at the pushed price a naive lender gives ${dollars(naiveLent)} for bonds worth ${dollars(bondsWorth)}; our rules give ${dollars(potosiLent)} and refuse all ${loans.length} loans. Its ${record.facts.length} numbers are the ones compared with their sources on ${record.compared!.at.slice(0, 10)}; pnpm february compares them now`;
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
  return `${recorded.length} files in deployments/wasm have the recorded SHA-256. This compares files with hashes, not with the source: pnpm wasm:hashes builds them again`;
}

const isMarket = (name: string) => /^(market|assets|networks|earn|fee|quote)-/.test(name);

/** The figures of the pages that pass `wanted`, compared with their sources. */
function compareFigures(wanted: (name: string) => boolean): { count: number; problems: string[] } {
  const figures = collect();
  let count = 0;
  const problems: string[] = [];
  for (const path of [README, ...PAGES]) {
    for (const { name, shown, right } of figuresOn(path, figures)) {
      if (!wanted(name)) continue;
      count += 1;
      if (shown !== right) problems.push(`${path}: ${name} is ${shown.trim()}, and its source gives ${right.trim()}`);
    }
  }
  return { count, problems };
}

function marketFigures(): string {
  const { count, problems } = compareFigures(isMarket);
  demand(problems);
  const f = collect();
  return (
    `${count} figures equal their recorded sources; on ${f["assets-date"]} the ${f["assets-count"]} tokenized Treasuries whose address we confirmed held ${f["assets-total"]} on Stellar, ` +
    `${f["market-total"]} of it USTRY; not counted: ${f["assets-left-out"]}; ${f["networks-name"]} gives ${f["networks-stellar"]} for Stellar`
  );
}

/** The results worked out again from the recorded orders, and what the pages show of them. */
function roundTrips(): string {
  const { problems: shown } = compareFigures((name) => name.startsWith("market-trips-"));
  demand([...roundTripProblems(json<SavedRecord>(ROUND_TRIPS_FILE), wanted(json<MarketAssets>("docs/evidence/market-assets.json"))), ...shown]);
  const f = collect();
  return (
    `from ${f["market-trips-from"]} to ${f["market-trips-to"]}, ${f["market-trips-accounts"]} of the ${f["market-trips-sellers"]} accounts that sold for dollars, after the exclusions, bought back within 30 days: ` +
    `${f["market-trips-times"]} times, ${f["market-trips-dollars"]}. Worked out again from the recorded orders; pnpm market:round-trips --check looks the operations up on mainnet`
  );
}

/** Also that README.md is, byte for byte, what its template gives with them, and that the counts of tests are those of the tests that are here, which did not change after they last passed. It runs none. */
function readmeFigures(): string {
  const { count, problems } = compareFigures((name) => !isMarket(name));
  const { app } = json<CoverageRecord>(COVERAGE_FILE);
  const { passed } = json<Counts>(COUNTS);
  // A wrong figure is said by its name. What is left is text that the template does not have.
  const other = problems.some((problem) => problem.startsWith(`${README}:`)) ? null : readmeDifference(collect());
  demand([...problems, ...(other === null ? [] : [other]), ...miscounted(), ...appRunProblems(app, ROOT), ...countProblems(app, passed, ROOT)]);
  const undated = collect()["first-commit"] === undefined ? ", except the first commit's date: no git history here" : "";
  return (
    `${count} generated figures equal their source files${undated}, and README.md is what its template gives. Tests were not run here (pnpm judge --tests runs the app's): no test of the app nor file of lib/potosi changed since ` +
    `${app.date.slice(0, 10)}, when ${grouped(passed.app)} passed; ${grouped(passed.contracts)} contract tests are written`
  );
}

function readmeLinks(): string {
  demand(allBrokenLinks());
  return `${linkCount(README)} local links of README.md point to files and headings that exist`;
}

function claimsFile(): string {
  const { claims } = parseClaims(read("docs/claims.json"));
  const { answers } = json<{ answers: Answers }>(ANSWERS);
  demand(answerProblems(claims, answers));
  const oldest = claims.map(({ id }) => answers[id].at).sort()[0].slice(0, 10);
  return `${claims.length} claims of a known kind, each with a recorded answer that supports it, none older than ${oldest}`;
}

const ACCOUNTS = "docs/evidence/accounts.json";

const repository = () => json<{ repository: string }>("package.json").repository;

function accountFiles() {
  return {
    record: json<AccountsRecord>(ACCOUNTS),
    ours: json<{ address: string; what: string }[]>("docs/evidence/our-accounts.json"),
    testers: parseTesters(json(TESTERS_FILE)),
  };
}

function recordedAccounts(): string {
  const { record, ours, testers } = accountFiles();
  const listed = new Set(ours.map(({ address }) => address));
  demand([
    ...recordProblems(record, json<Deployment>("deployments/testnet.json").vault.contractId, ours, testers),
    ...testerProblems(testers, record, listed, json<LoanFile>(LOAN_FILE).account, repository()),
  ]);
  const { accounts, ours: mine, cannotTell, notOurs } = record.totals;
  const day = new Date(record.recordedAt * 1000).toISOString().slice(0, 10);
  return `on ${day}, ${accounts} accounts had used the vault: ${mine} ours (${record.decided.length} of them by a transaction and not by the list), ${cannotTell} cannot tell, ${notOurs} confirmed not ours; ${namedTesters(testers.length)}. pnpm judge --live counts now`;
}

/** The records of the runs, not the runs: those need Rust and take an hour. */
function mutantsAndCoverage(): string {
  const mutation = json<MutationRecord>(MUTATION_FILE);
  const coverage = json<CoverageRecord>(COVERAGE_FILE);
  demand([...mutationProblems(mutation, ROOT), ...coverageProblems(coverage, ROOT)]);
  const caught = SUITES.map((suite) => `${suite} ${mutation[suite].caught} of ${viable(mutation[suite])}`);
  const left = SUITES.reduce((sum, suite) => sum + mutation[suite].survivors.length, 0);
  const { contracts: { price, vault }, app } = coverage;
  return `recorded: mutants caught, ${caught.join(", ")}; each of the ${left} others has a written reason; lines run by tests, price ${percent(price.totals.lines!)}, vault ${percent(vault.totals.lines!)}, lib/potosi ${percent(app.totals.lines!)}`;
}

/** What `--tests` adds: the tests themselves. */
function testsNow(): string {
  const dir = mkdtempSync(join(tmpdir(), "potosi-judge-tests-"));
  try {
    const file = join(dir, "vitest.json");
    const { status, error } = spawnSync(process.execPath, [join(ROOT, "node_modules/vitest/vitest.mjs"), "run", "--reporter=json", `--outputFile=${file}`], { cwd: ROOT, stdio: "ignore", maxBuffer: 1 << 28 });
    if (error) throw error;
    const { numPassedTests: passed, numFailedTests: failed } = JSON.parse(readFileSync(file, "utf8")) as { numPassedTests: number; numFailedTests: number };
    const recorded = json<Counts>(COUNTS).passed.app;
    demand([
      ...(status === 0 && failed === 0 ? [] : [`${failed} of the app's tests failed: pnpm test says which`]),
      ...(passed === recorded ? [] : [`${grouped(passed)} tests passed, and ${COUNTS} says ${grouped(recorded)}`]),
    ]);
    return `${grouped(passed)} tests of the app ran now and passed, the recorded count. Not run: the contracts' tests (pnpm test:contracts)`;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The record of the reviews by itself, then what the generated pages show of it. */
function reviews(): string {
  const said = OWNER_RUNS.reviews.offline();
  demand(compareFigures((name) => name.startsWith("reviews-")).problems);
  return said;
}

const OFFLINE: Check[] = [
  { id: "loan", title: "recorded loan decodes and adds up", criteria: ["working product"], run: recordedLoan },
  { id: "price-rule", title: "price rule replayed on real history", criteria: ["innovation"], run: priceRule },
  { id: "freshness", title: "age limit replayed on real sources", criteria: ["innovation"], run: freshness },
  { id: "february", title: "February replay refuses the three loans", criteria: ["innovation"], run: february },
  { id: "fingerprints", title: "compiled files equal recorded hashes", criteria: ["code quality"], run: fingerprints },
  { id: "market", title: "market figures equal their records", criteria: ["market fit"], run: marketFigures },
  { id: "round-trips", title: "bonds sold and bought back add up", criteria: ["market fit"], run: roundTrips },
  { id: "readme-figures", title: "README figures equal their records", criteria: ["code quality"], run: readmeFigures },
  { id: "readme-links", title: "README local links resolve", criteria: ["code quality"], run: readmeLinks },
  { id: "claims", title: "claims have a supporting answer", criteria: ["working product", "code quality"], run: claimsFile },
  { id: "accounts", title: "recorded accounts add up", criteria: ["working product"], run: recordedAccounts },
  { id: "mutants", title: "mutant and coverage records are current", criteria: ["code quality"], run: mutantsAndCoverage },
  { id: "admin-signers", title: "admin signers record", criteria: OWNER_RUNS.admin.criteria, run: OWNER_RUNS.admin.offline },
  { id: "paid", title: "PTSI paid as a dollar record", criteria: OWNER_RUNS.paid.criteria, run: OWNER_RUNS.paid.offline },
  { id: "real-runs", title: "real wallet, passkey and Pollar records", criteria: OWNER_RUNS.real.criteria, run: OWNER_RUNS.real.offline },
  { id: "hosted-helper", title: "hosted helper's scheduled action record", criteria: OWNER_RUNS.helper.criteria, run: OWNER_RUNS.helper.offline },
  { id: "builders", title: "who builds on the client", criteria: OWNER_RUNS.builders.criteria, run: OWNER_RUNS.builders.offline },
  { id: "reviews", title: "reviews from outside record", criteria: OWNER_RUNS.reviews.criteria, run: reviews },
];

const TESTS: Check = { id: "tests-now", title: "the app's tests pass now", criteria: ["code quality"], run: testsNow };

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

/** The call a claim describes. */
async function call({ contractId, function: name, args, expected }: Extract<Claim, { kind: "view" }>, source: string): Promise<unknown> {
  const values = Object.entries(args).map(([argument, value]) => argumentValue(argument, value));
  const value = await simulate(contractId, name, source, values);
  // A variant of a Rust enum arrives as a list, its name and its content. The CLI knows the type and prints {name: content}.
  const variant = typeof expected === "object" && expected !== null && !Array.isArray(expected) && Object.keys(expected).length === 1;
  return variant && Array.isArray(value) && value.length === 2 && typeof value[0] === "string" ? { [value[0]]: value[1] } : value;
}

/** What the app reads before it offers a loan, asked again without the app. */
async function loanPossibleNow(): Promise<string> {
  const { price, vault, testOracles } = json<Deployment>("deployments/testnet.json");
  const { sourceAccount } = parseClaims(read("docs/claims.json"));
  const ask = <T>(contractId: string, name: string, values?: xdr.ScVal[]) => simulate(contractId, name, sourceAccount, values) as Promise<T>;
  const params = await ask<{ oracle_max_age_secs: number; min_oracles: number }>(price.contractId, "params");
  const { timestamp } = await ask<{ timestamp: number }>(price.contractId, "last_report");
  const officialAge = await ask<number>(price.contractId, "staleness_secs");
  // `asset()` answers Other(symbol): the name and its content.
  const [kind, symbol] = await ask<[string, string]>(price.contractId, "asset");
  const asset = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(kind), xdr.ScVal.scvSymbol(symbol)]);
  const sources: Now["sources"] = [];
  for (const { contractId, standsFor } of testOracles) {
    const reading = await ask<{ timestamp: number } | null>(contractId, "lastprice", [asset]);
    sources.push({ name: standsFor, age: reading === null ? null : timestamp + officialAge - reading.timestamp });
  }
  const mintPrice = await ask<string>(price.contractId, "mint_price").then(
    (value) => ({ value: BigInt(value) }),
    (error: Error) => {
      if (error instanceof NoAnswer) throw error;
      const code = /Error\(Contract, #(\d+)\)/.exec(error.message)?.[1];
      return { code: code === undefined ? null : Number(code), reason: error.message };
    },
  );
  const health = await ask<{ bonds_expected: string; bonds_held: string; frozen: boolean }>(vault.contractId, "health");
  const totals = await ask<{ debt: string; sold: string }>(vault.contractId, "totals");
  const now: Now = {
    mintPrice,
    limitBps: await ask<number>(price.contractId, "max_ltv_bps"),
    officialAge,
    sources,
    maxAgeSecs: params.oracle_max_age_secs,
    minSources: params.min_oracles,
    paused: await ask<boolean>(vault.contractId, "paused"),
    exitOnly: await ask<boolean>(vault.contractId, "exit_only"),
    frozen: health.frozen,
    unbooked: BigInt(health.bonds_expected) - BigInt(health.bonds_held),
    capLeft: BigInt((await ask<{ total_cap: string }>(vault.contractId, "config")).total_cap) - BigInt(totals.debt) - BigInt(totals.sold),
  };
  demand(whyNoLoan(now).map((why) => `nobody can get dollars now: ${why}`));
  return describeNow(now);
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

/** README.md, and the page it sends to for the addresses of the contracts. */
const LINKING = [README, "docs/running.md"];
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

async function proofPage(): Promise<string> {
  const url = `${siteUrl(read("docs/claims.json"))}/proof`;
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
  const mine = oursOf(ours, record.decided);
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
  const page = countAccounts(mergeEvents(record.events, asTheApp), mine, new Set(testers.map(({ account }) => account)), now);
  problems.push(...differences(page, recount(merged, mine, testers, now)));

  for (const decision of record.decided) {
    const transaction = await horizonTransaction(decision.hash);
    if (transaction === null || !stillShown(decision, record.events, transaction, listed)) problems.push(`the network does not show that ${decision.account} is ours`);
  }

  for (const { name, account } of testers) {
    if (!madeACompleteLoan(merged.filter((event) => event.account === account))) problems.push(`${name}'s account made no complete loan`);
  }
  const { problems: wrong, unread } = await askAgain(testers, merged, record.vault, repository());
  problems.push(...wrong);
  demand(problems);
  if (unread.length > 0) throw new NoAnswer(`could not check ${unread.join("; ")}`);
  const issues = testers.filter(({ agreedIn }) => issueNumber(repository(), agreedIn) !== null).length;
  const loans =
    testers.length === 0
      ? namedTesters(0)
      : `${namedTesters(testers.length)}, ${issues} of them by an issue read again on GitHub, and testnet has the complete loan of ${testers.length === 1 ? "that account" : "each account"}`;
  return `${network.length} events agree with the record; counted apart from the page, ${page.accounts} accounts: ${page.ours} ours, ${page.cannotTell} cannot tell, ${page.notOurs} not ours; ${record.decided.length} are ours by a transaction, read again; ${loans}`;
}

const LIVE: Check[] = [
  { id: "loan-live", title: "recorded loan equals the network's", criteria: ["working product"], run: loanOnNetwork },
  { id: "loan-now", title: "a loan is possible now", criteria: ["working product"], run: loanPossibleNow },
  { id: "code-live", title: "deployed code equals the files", criteria: ["code quality"], run: codeOnNetwork },
  { id: "claims-live", title: "network claims hold now", criteria: ["working product", "code quality"], run: claimsOnNetwork },
  { id: "readme-live", title: "README links exist on testnet", criteria: ["working product"], run: () => linkedOnNetwork(LINKING.map(read).join("\n")) },
  { id: "accounts-live", title: "accounts agree with the network", criteria: ["working product"], run: accountsOnNetwork },
  { id: "proof-page", title: "live proof page links exist", criteria: ["working product"], run: proofPage },
  ...ownerRunsLive(),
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

export async function runChecks({ live = false, tests = false }: { live?: boolean; tests?: boolean }, print: (line: string) => void): Promise<Report> {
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
  if (tests) await runOne(TESTS);
  if (live) {
    const silent = await outage();
    for (const check of LIVE) {
      await runOne(silent === null ? check : { ...check, run: () => Promise.reject(new NoAnswer(silent)) });
    }
  }
  const seconds = Math.round((performance.now() - started) / 100) / 10;
  return { passed: checks.every(({ result }) => result === "PASS"), live, tests, seconds, ...(network === undefined ? {} : { network }), checks };
}
