// @vitest-environment node
import { Keypair } from "@stellar/stellar-sdk";
import { namedTesters } from "../../scripts/lib/testers";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { answerProblems, answerTo, parseClaims, type Answers, type Claim, type Result } from "../../scripts/lib/claims";
import { HELPER_FILE } from "../../scripts/lib/helper-record";
import { ownerRunsLive } from "../../scripts/lib/judge-owner-runs";
import { countAccounts, oursOf, type AccountsRecord } from "../../lib/potosi/accounts";
import { loanOf, madeACompleteLoan } from "../../scripts/lib/judge-accounts";
import { checkLoan, comparableMeta, digestOf, type LoanFile } from "../../scripts/lib/judge-loan";
import { appTestFiles, appTests, measuredFiles, writtenRustTests, writtenTests } from "../../scripts/lib/app-tests";
import { NOT_RUN, ONLY_APP_TESTS, render, type Report } from "../../scripts/lib/judge-report";
import { COVERAGE_FILE, type CoverageRecord } from "../../scripts/lib/coverage";
import { hashesOf } from "../../scripts/lib/mutation";
import { linkFolder } from "../../scripts/lib/paths";
import { recordedHashes, wasmFile } from "../../scripts/lib/wasm-hashes";
import { countStates, recordedReviews, type Review } from "../../scripts/lib/reviews";

const ROOT = resolve(import.meta.dirname, "../..");
const SLOW = 90_000;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const json = (path: string) => JSON.parse(read(path));

const loan = json("docs/evidence/judge-loan.json") as LoanFile;
const deployment = json("deployments/testnet.json");
const contracts = {
  bond: deployment.bond.contractId,
  price: deployment.price.contractId,
  ptsi: deployment.ptsi.contractId,
  vault: deployment.vault.contractId,
};

// ---- A copy of the repository that a test may damage ----

const copies = mkdtempSync(join(tmpdir(), "potosi-judge-"));
afterAll(() => rmSync(copies, { recursive: true, force: true }));
/** What the checks read, and what the pages link to. The template of README.md is in docs. */
const PARTS = ["README.md", "CHANGELOG.md", "LICENSE", "JUDGE.md", "AGENTS.md", "package.json", ".env.example", ".github", "app", "contracts", "deployments", "docs", "examples", "lib", "scripts", "services", "tests", "vitest.config.mts"];
const BUILT = new Set(["node_modules", "target"]);

function copy(): string {
  const to = mkdtempSync(join(copies, "copy-"));
  for (const part of PARTS) cpSync(join(ROOT, part), join(to, part), { recursive: true, filter: (from) => !BUILT.has(basename(from)) });
  linkFolder(join(ROOT, "node_modules"), join(to, "node_modules"));
  return to;
}

/** Ends the program the moment anything tries to use a network. */
const GUARD = `data:text/javascript,${encodeURIComponent(`
  import net from "node:net";
  import dns from "node:dns";
  import dgram from "node:dgram";
  import { syncBuiltinESMExports } from "node:module";
  const stop = () => { process.stderr.write("NETWORK USED"); process.exit(99); };
  net.Socket.prototype.connect = stop;
  dns.lookup = stop;
  dns.promises.lookup = stop;
  dgram.createSocket = stop;
  globalThis.fetch = stop;
  syncBuiltinESMExports();
`)}`;

interface Run {
  code: number | null;
  report: Report;
  stdout: string;
  stderr: string;
}

function judge(root: string, args: string[] = [], { env = {}, guard = false } = {}): Promise<Run> {
  return new Promise((done, fail) => {
    const flags = ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", ...(guard ? ["--import", GUARD] : [])];
    const child = spawn(process.execPath, [...flags, "scripts/judge.ts", ...args], { cwd: root, env: { ...process.env, ...env } });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", fail);
    child.on("close", (code) => done({ code, stdout, stderr, report: args.includes("--json") && stdout ? JSON.parse(stdout) : (null as never) }));
  });
}

const resultOf = ({ report }: Run, id: string) => report.checks.find((check) => check.id === id)!;

let whole: Run;
beforeAll(async () => {
  whole = await judge(copy(), ["--json"], { guard: true });
}, SLOW);

/** Replaces the character at `at` of a file, the same length, one byte. */
function flip(root: string, path: string, at: (text: Buffer) => number): void {
  const bytes = readFileSync(join(root, path));
  const index = at(bytes);
  if (index < 0) throw new Error(`nothing to change in ${path}`);
  const digit = bytes[index] >= 0x30 && bytes[index] <= 0x39;
  bytes[index] = digit ? 0x30 + ((bytes[index] - 0x30 + 1) % 10) : bytes[index] ^ 1;
  writeFileSync(join(root, path), bytes);
}

/** The byte right after `text`, plus `skip`. */
const after = (text: string, skip = 0) => (bytes: Buffer) => {
  const found = bytes.indexOf(text);
  return found < 0 ? -1 : found + text.length + skip;
};

describe("without a network", () => {
  it("makes no request, and every check that rests on fixed evidence passes", () => {
    expect(whole.stderr).not.toContain("NETWORK USED");
    expect([0, 1]).toContain(whole.code);
    for (const id of ["loan", "price-rule", "freshness", "february", "fingerprints", "market", "round-trips", "readme-links", "accounts", "mutants", "reviews"]) {
      expect(resultOf(whole, id)).toMatchObject({ result: "PASS" });
    }
    // Two checks also say when something has to be refreshed: tests to count or to run again, a claim to look at again.
    for (const [id, stale] of [
      ["readme-figures", /when they were counted|changed after (they|the tests) last ran|Run pnpm (coverage --only app|readme:figures --update)/],
      ["claims", /did not hold when it was last checked|no recorded answer|changed after it was recorded/],
    ] as const) {
      const { result, detail } = resultOf(whole, id);
      if (result === "FAIL") expect(detail).toMatch(stale);
    }
    expect(whole.code).toBe(whole.report.checks.every(({ result }) => result === "PASS") ? 0 : 1);
  });

  it("has no record of the hosted helper to check until there is one, and then checks it", async () => {
    if (!existsSync(join(ROOT, HELPER_FILE))) expect(resultOf(whole, "hosted-helper")).toMatchObject({ result: "PASS", detail: expect.stringContaining("not recorded yet"), criteria: [] });
    // Real transactions of throwaway accounts, with an invented run around them.
    const { vault, helper, users, transactions } = json("tests/unit/helper.fixture.json");
    const root = copy();
    const write = (path: string, value: unknown) => writeFileSync(join(root, path), JSON.stringify(value));
    write("deployments/testnet.json", { ...deployment, helper: { address: helper }, vault: { ...deployment.vault, contractId: vault } });
    const time = (seconds: number) => new Date((transactions.topup.closedAt + seconds) * 1000).toISOString();
    const url = `${json("package.json").repository}/actions/runs/123`;
    const run = { url, path: ".github/workflows/helper.yml", event: "schedule", attempt: 1, status: "completed", startedAt: time(-60), updatedAt: time(5) };
    const did = { kind: "topup", amount: "141176366", left: "1141176366" };
    const record = { about: "a test", network: "testnet", recordedAt: time(60), helper, user: users.topup, whose: "the project's owner", did, run, transaction: transactions.topup };
    write(HELPER_FILE, record);
    expect(resultOf(await judge(root, ["--json"]), "hosted-helper")).toMatchObject({ result: "PASS", detail: expect.stringContaining("14.1176366 bonds added"), criteria: ["working product"] });
    write(HELPER_FILE, { ...record, run: { ...run, event: "workflow_dispatch" } });
    expect(resultOf(await judge(root, ["--json"]), "hosted-helper")).toMatchObject({ result: "FAIL", detail: expect.stringContaining("not by the schedule") });
  }, SLOW);

  it("catches a recorded total that its events do not give", async () => {
    const root = copy();
    flip(root, "docs/evidence/accounts.json", after('"cannotTell": '));
    expect(resultOf(await judge(root, ["--json"]), "accounts")).toMatchObject({ result: "FAIL", detail: expect.stringContaining("cannotTell is") });
  }, SLOW);

  it("accepts a named tester whose account made a loan by the record, and no other", async () => {
    const root = copy();
    const record = JSON.parse(readFileSync(join(root, "docs/evidence/accounts.json"), "utf8")) as AccountsRecord;
    // The copy gets two strangers, so that the test does not wait for one on the network: a loan like the recorded one, and its first half.
    const steps = record.events.filter(({ account }) => account === loan.account);
    const like = (account: string, digit: string) => (event: (typeof steps)[number], at: number) => ({ ...event, account, id: `${event.id.slice(0, -1)}${digit}`, hash: `${digit}${at}${event.hash.slice(2)}` });
    record.events.push(...steps.map(like(Keypair.random().publicKey(), "8")), ...steps.slice(0, 2).map(like(Keypair.random().publicKey(), "9")));
    record.events.sort((one, other) => (one.id < other.id ? -1 : 1));
    const ours = new Set([loan.account, ...oursOf(json("docs/evidence/our-accounts.json"), record.decided)]);
    const strangers = [...new Set(record.events.map(({ account }) => account))].filter((account) => !ours.has(account));
    const of = (account: string) => record.events.filter((event) => event.account === account);
    const whole = strangers.find((account) => madeACompleteLoan(of(account)))!;
    const part = strangers.find((account) => !madeACompleteLoan(of(account)))!;
    const [setAside, gotDollars, gaveBack] = loanOf(of(whole)).map(({ hash }) => hash);
    // Whoever is named already stays named: the fixture is one more.
    const already = json("docs/evidence/testers.json") as { account: string; date: string }[];
    // The file is kept in order of date, and of account within a day.
    const inOrder = <T extends { account: string; date: string }>(list: T[]) => list.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.account < b.account ? -1 : 1));
    const named = async (account: string) => {
      const totals = countAccounts(record.events, oursOf(json("docs/evidence/our-accounts.json"), record.decided), new Set([...already.map((one) => one.account), account]), record.recordedAt);
      writeFileSync(join(root, "docs/evidence/accounts.json"), JSON.stringify({ ...record, totals }));
      const fixture = { name: "A fixture", date: "2027-01-01", account, agreedToBeNamed: true, agreedIn: "a test", relation: "not stated", transactions: { setAside, gotDollars, gaveBack } };
      writeFileSync(join(root, "docs/evidence/testers.json"), JSON.stringify(inOrder([...already, fixture])));
      return judge(root, ["--json"], { guard: true });
    };
    const good = await named(whole);
    expect(resultOf(good, "accounts")).toMatchObject({ result: "PASS", detail: expect.stringContaining(`${already.length + 1} confirmed not ours; ${namedTesters(already.length + 1)}`) });
    // The README still says how many there were before.
    expect(resultOf(good, "readme-figures").detail).toContain(`testers-named is ${namedTesters(already.length)}, and its source gives ${namedTesters(already.length + 1)}`);
    expect(resultOf(await named(part), "accounts")).toMatchObject({ result: "FAIL", detail: expect.stringContaining("made no complete loan by the record") });
  }, SLOW);

  it("accepts a review whose fixed finding names a test that is there, once the pages say it, and no other", async () => {
    const root = copy();
    const finding = { id: "R1-1", title: "A | fixture", severity: "Low. Nobody.", where: "`README.md`", state: "fixed", commit: "a".repeat(40), test: "tests/unit/judge.test.ts::refuses an unknown option", command: "pnpm test" };
    const review = { source: "https://github.com/aleregex/potosi/issues/999999", account: "a-visitor", name: "A fixture", relation: "none", relationAsWritten: "none", paid: false, paidAsWritten: "no", date: "2027-01-01", commits: ["b".repeat(40)], commitAsWritten: "b", read: "a file", ran: "", notCovered: "the rest", time: "an hour", tools: "none" };
    const record = async (test: string) => {
      writeFileSync(join(root, "docs/evidence/reviews.json"), JSON.stringify([{ ...review, findings: [{ ...finding, test }] }]));
      return resultOf(await judge(root, ["--json"], { guard: true }), "reviews");
    };
    expect(await record(finding.test)).toMatchObject({ result: "FAIL", detail: expect.stringMatching(/README\.md: reviews-limit is .*docs\/security\.md: reviews-tables is .*docs\/review-status\.md: reviews-status is/s) });
    const write = spawnSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/readme-figures.ts"], { cwd: root, encoding: "utf8" });
    // Tests may have been added since they were counted; no link of the pages may be broken.
    expect(write.stderr).not.toContain("does not exist");
    expect(write.stderr).not.toContain("no such heading");
    const good = await record(finding.test);
    expect(good).toMatchObject({ result: "PASS", criteria: ["code quality"], detail: expect.stringContaining("1 finding: 1 fixed, 0 confirmed by the reviewer, 0 accepted, 0 open") });
    expect(readFileSync(join(root, "README.md"), "utf8")).toContain("- **No audit.** [A fixture](");
    expect(await record("tests/unit/gone.test.ts::x")).toMatchObject({ result: "FAIL", detail: expect.stringContaining("R1-1: there is no file tests/unit/gone.test.ts") });
  }, SLOW);

  it("would be caught if it made one", async () => {
    const { code, stderr } = await judge(ROOT, ["--live"], { guard: true });
    expect(code).toBe(99);
    expect(stderr).toContain("NETWORK USED");
  }, SLOW);

  it("refuses an unknown option", async () => {
    expect((await judge(ROOT, ["--score"])).code).toBe(2);
  }, SLOW);
});

describe.concurrent("one byte changed in a recorded file", () => {
  const cases: [file: string, at: (bytes: Buffer) => number, check: string, says: RegExp][] = [
    ["docs/evidence/judge-loan.json", after('"envelopeXdr": "', 200), "loan", /changed after it was recorded/],
    ["docs/evidence/accrual-history.json", after('"value":"', 5), "price-rule", /does not match the history/],
    ["docs/evidence/february-2026.json", after('"naiveLent": "', 3), "february", /naiveLent is/],
    // A number that no other file repeats: only the comparison with its source can tell.
    ["docs/evidence/february-2026.json", after('"value": "'), "february", /changed after \d{4}-\d\d-\d\d, when it was compared with its sources/],
    ["deployments/wasm/bond.wasm", () => 5_000, "fingerprints", /bond\.wasm has SHA-256/],
    ["deployments/wasm/price.wasm", () => 5_000, "fingerprints", /price\.wasm has SHA-256/],
    ["deployments/wasm/ptsi.wasm", () => 5_000, "fingerprints", /ptsi\.wasm has SHA-256/],
    ["deployments/wasm/test-oracle.wasm", () => 1_000, "fingerprints", /test-oracle\.wasm has SHA-256/],
    ["deployments/wasm/vault.wasm", () => 5_000, "fingerprints", /vault\.wasm has SHA-256/],
    ["docs/evidence/market-figure.json", after('"total": '), "market", /market-total is/],
    ["docs/evidence/market-round-trips.json", after('"largestAccount": '), "round-trips", /its results are not what its orders give/],
    ["docs/evidence/test-counts.json", after('"app": '), "readme-figures", /tests-app is/],
    ["README.md", after("](docs/market"), "readme-links", /does not exist/],
    ["README.md", after("**A pushed price lends nothing.** On "), "readme-figures", /README\.md: february-date is .*, and its source gives/],
    ["README.md", after("## Who it is fo"), "readme-figures", /README\.md: line \d+ has .*Change docs\/templates\/README\.template\.md/],
    ["docs/templates/README.template.md", after("## Who it is fo"), "readme-figures", /README\.md: line \d+ has /],
    ["docs/evidence/claims-observed.json", after('"hash": "'), "claims", /bond-upload: the claim changed/],
    ["docs/evidence/mutation.json", after('"caught": '), "mutants", /price: the outcomes do not add up/],
    ["docs/evidence/coverage.json", after('"covered": '), "mutants", /do not add up to the total|the count of/],
    ["contracts/vault/src/math.rs", after("Checked arithmeti"), "mutants", /vault: the source changed after the run/],
    ["lib/potosi/mock/world.ts", after("MockWorld is an in-memory stand-i"), "mutants", /world: the source changed after the run/],
    ["docs/claims.json", after('"kind": "'), "claims", /"kind" must be/],
  ];

  it.each(cases)("%s (%#)", async (file, at, check, says) => {
    const root = copy();
    flip(root, file, at);
    const run = await judge(root, ["--json"]);
    expect(run.code).toBe(1);
    expect(resultOf(run, check)).toMatchObject({ result: "FAIL", detail: expect.stringMatching(says) });
  }, SLOW);
});

describe.concurrent("a test whose body was emptied", () => {
  const RUST = /(#\[test\]\nfn \w+\(\) \{\n)[\s\S]*?\n\}/;
  const TYPESCRIPT = /(\n {2}it\("[^"]+", (?:async )?\(\) => \{\n)[\s\S]*?\n {2}\}\);/;
  it.each([
    ["contracts/price/src/test/report.rs", RUST, "$1}", "price"],
    ["contracts/vault/src/test/auth.rs", RUST, "$1}", "vault"],
    ["lib/potosi/__tests__/pricing.test.ts", TYPESCRIPT, "$1  });", "pricing"],
  ])("fails the check until the mutants run again: %s", async (file, body, empty, suite) => {
    const root = copy();
    const before = readFileSync(join(root, file), "utf8");
    const gutted = before.replace(body, empty);
    expect(gutted.length).toBeLessThan(before.length);
    writeFileSync(join(root, file), gutted);
    const { result, detail } = resultOf(await judge(root, ["--json"]), "mutants");
    expect(result).toBe("FAIL");
    expect(detail).toContain(`${suite}: tests changed after the run`);
    expect(detail).toContain(`pnpm mutants --only ${suite}`);
  }, SLOW);
});

describe.concurrent("a test or a source that changed after the app's tests last passed", () => {
  /** A copy whose record is of the files in it, so that what is damaged after is the only difference. */
  function current(): string {
    const root = copy();
    const file = join(root, COVERAGE_FILE);
    const record = JSON.parse(readFileSync(file, "utf8")) as CoverageRecord;
    const app = { ...record.app, sources: hashesOf(root, measuredFiles(root)), tests: appTests(root), passed: record.app.passed ?? {} };
    writeFileSync(file, JSON.stringify({ ...record, app }, null, 2));
    return root;
  }

  it.each<[file: string, at: (bytes: Buffer) => number, says: RegExp]>([
    ["docs/evidence/coverage.json", after('"app/break-it/break-it-screen.test.tsx": "'), /app tests: .*break-it-screen\.test\.tsx.* changed after they last ran/],
    ["app/break-it/break-it-screen.test.tsx", after("works with no accoun"), /app tests: .*break-it-screen\.test\.tsx.* changed after they last ran/],
    ["lib/potosi/mock/persist.ts", after("JSON for values that JSON does not hav"), /lib\/potosi: .*mock\/persist\.ts.* changed after the tests last ran/],
  ])("%s", async (file, at, says) => {
    const root = current();
    expect(resultOf(await judge(root, ["--json"]), "readme-figures").detail).not.toMatch(says);
    flip(root, file, at);
    expect(resultOf(await judge(root, ["--json"]), "readme-figures")).toMatchObject({ result: "FAIL", detail: expect.stringMatching(says) });
  }, SLOW);
});

describe("a count of tests that is not the count written", () => {
  /** The count of the app's tests in the record and in the page that shows it, as somebody who edits both would leave them. */
  it("fails although the record and the README agree", async () => {
    const root = copy();
    const file = join(root, "docs/evidence/test-counts.json");
    const counts = JSON.parse(readFileSync(file, "utf8")) as { passed: { app: number; contracts: number } };
    const shown = counts.passed.app.toLocaleString("en-US");
    writeFileSync(file, JSON.stringify({ ...counts, passed: { ...counts.passed, app: 9_999 } }));
    const readme = join(root, "README.md");
    writeFileSync(readme, readFileSync(readme, "utf8").replaceAll(shown, "9,999"));
    // The other page that shows it.
    const verification = join(root, "docs/verification.md");
    writeFileSync(verification, readFileSync(verification, "utf8").replaceAll(`-->${shown}<`, "-->9,999<"));
    const run = await judge(root, ["--json"]);
    expect(run.code).toBe(1);
    expect(resultOf(run, "readme-figures")).toMatchObject({ result: "FAIL", detail: expect.stringContaining("docs/evidence/test-counts.json says 9999") });
  }, SLOW);

  it("reads how many tests a file of Vitest has, and whether each runs once", () => {
    const once = `describe("a", () => { it("b", () => {}); test("c", async () => { [1].map((x) => x); }); it.skip("d", () => {}); });`;
    expect(writtenTests("a.test.ts", once)).toEqual({ tests: 3, once: true });
    expect(writtenTests("a.test.ts", `it.each([1, 2])("%s", () => {}); it("b", () => {});`)).toEqual({ tests: 2, once: false });
    expect(writtenTests("a.test.ts", `describe.each([1, 2])("%s", () => { it("b", () => {}); });`)).toEqual({ tests: 1, once: false });
    expect(writtenTests("a.test.ts", `for (const x of [1, 2]) test("b", () => {});`)).toEqual({ tests: 1, once: false });
    expect(writtenTests("a.test.ts", `// it("not one", () => {});`)).toEqual({ tests: 0, once: true });
    expect(appTestFiles(ROOT)).toContain("tests/unit/judge.test.ts");
  });

  it("reads how many tests a file of a contract has, with those its macros write", () => {
    const source = `
macro_rules! each { ($($name:ident: $case:expr => $want:expr;)*) => { $(
    #[test]
    fn $name() {}
)* }; }
#[test]
fn a() {}
#[test]
#[ignore = "long"]
fn b() {}
// #[test]
each! {
    c: 1 => 2;
    d: 3 => 4;
}
`;
    expect(writtenRustTests(source)).toBe(3);
  });
});

describe("the recorded loan", () => {
  /** The file with one transaction changed and its own checksum made right again, as a forger would. */
  function forged(name: string, change: (transaction: LoanFile["transactions"][number]) => object): LoanFile {
    const { transactions, ...rest } = loan;
    const body = { ...rest, transactions: transactions.map((entry) => (entry.name === name ? { ...entry, ...change(entry) } : entry)) };
    return { ...body, sha256: digestOf(body) };
  }
  const replaceBytes = (base64: string, from: Buffer, to: Buffer) => {
    const bytes = Buffer.from(base64, "base64");
    let times = 0;
    for (let at = bytes.indexOf(from); at !== -1; at = bytes.indexOf(from, at + to.length)) {
      to.copy(bytes, at);
      times += 1;
    }
    expect(times).toBeGreaterThan(0);
    return bytes.toString("base64");
  };
  const amount = (value: bigint) => {
    const bytes = Buffer.alloc(8);
    bytes.writeBigUInt64BE(value * 10_000_000n);
    return bytes;
  };

  it("shows what the README says", () => {
    const { problems, seen } = checkLoan(loan, contracts);
    expect(problems).toEqual([]);
    expect(seen).toContain("1,000.00 bonds set aside, $500.00 out, $500.00 back, 1,000.00 bonds free");
    expect(seen).toContain("AboveLimit (4)");
    expect(loan.transactions.map(({ successful }) => successful)).toEqual([true, true, true, false, true, true]);
  });

  it("notices another amount in a signed envelope", () => {
    const file = forged("mint", ({ envelopeXdr }) => ({ envelopeXdr: replaceBytes(envelopeXdr, amount(500n), amount(900n)) }));
    expect(checkLoan(file, contracts).problems.join()).toMatch(/mint: the envelope's hash is .*mint: not signed by/);
  });

  it("notices another amount in the events", () => {
    const file = forged("withdraw", ({ resultMetaXdr }) => ({ resultMetaXdr: replaceBytes(resultMetaXdr, amount(1_000n), amount(999n)) }));
    expect(checkLoan(file, contracts).problems).toEqual(["withdraw: the events are not the ones the result was hashed from"]);
  });

  it("notices another error code", () => {
    // An ScError of a contract: type 2 of ScVal, type 0 of ScError, then the code.
    const error = (code: number) => Buffer.from([0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, code]);
    const file = forged("refused", ({ resultMetaXdr }) => ({ resultMetaXdr: replaceBytes(resultMetaXdr, error(4), error(5)) }));
    expect(checkLoan(file, contracts).problems).toEqual(["refused: the vault's error is 5, not AboveLimit (4)"]);
  });

  it("notices a refusal presented as a success, and a loan of another vault", () => {
    expect(checkLoan(forged("refused", () => ({ successful: true })), contracts).problems.join()).toContain("refused: the result does not say");
    expect(checkLoan(loan, { ...contracts, vault: contracts.ptsi }).problems.join()).toContain("deposit: called deposit of");
  });

  it("needs all six transactions", () => {
    const body = { ...loan, transactions: loan.transactions.slice(0, 5) };
    expect(checkLoan({ ...body, sha256: digestOf(body) }, contracts).problems.join()).toContain("not faucet, deposit");
  });

  it("compares metadata without what each node measures for itself, and nothing else", () => {
    const { resultMetaXdr } = loan.transactions[2];
    const other = replaceBytes(resultMetaXdr, amount(500n), amount(501n));
    expect(comparableMeta(resultMetaXdr)).toBe(comparableMeta(resultMetaXdr));
    expect(comparableMeta(other)).not.toBe(comparableMeta(resultMetaXdr));
  });
});

it("keeps the code of every contract under the recorded hash", () => {
  for (const { crate, sha256 } of recordedHashes(deployment, json("docs/claims.json"))) {
    expect(createHash("sha256").update(readFileSync(join(ROOT, wasmFile(crate)))).digest("hex")).toBe(sha256);
  }
});

describe("recorded answers", () => {
  const claim = parseClaims(read("docs/claims.json")).claims.find(({ kind }) => kind === "tx") as Extract<Claim, { kind: "tx" }>;
  const result = (pass: boolean): Result => ({ id: claim.id, statement: "", result: pass ? "PASS" : "FAIL", detail: "seen", link: "" });
  const good = answerTo(claim, result(true), { kind: "tx", found: true, successful: claim.successful }, "2026-12-27T00:00:00Z");
  const problems = (answers: Answers) => answerProblems([claim], answers).join();

  it("accepts one that supports the claim", () => {
    expect(problems({ [claim.id]: good })).toBe("");
  });

  it("refuses a missing one, one without a date, one to another question and one to no claim", () => {
    expect(problems({})).toContain("no recorded answer");
    expect(problems({ [claim.id]: { ...good, at: "" } })).toContain("no date");
    expect(problems({ [claim.id]: { ...good, asked: {} } })).toContain("changed after it was recorded");
    expect(problems({ [claim.id]: good, other: good })).toContain("other: an answer to no claim");
  });

  it("works the verdict out again, whatever the record says it was", () => {
    const seen = { kind: "tx", found: true, successful: !claim.successful } as const;
    expect(problems({ [claim.id]: { ...good, seen } })).toContain("did not hold when it was last checked, on 2026-12-27");
    expect(problems({ [claim.id]: answerTo(claim, result(false), undefined, good.at) })).toContain("did not hold");
  });
});

describe("--live", () => {
  const reviews = json("docs/evidence/reviews.json") as Review[];

  /**
   * GitHub's answer for the recorded review: the issue as its author wrote it, and the comments that the
   * record says confirm its findings. A review recorded later needs its issue here too, or it is not found.
   */
  function github(path: string, edit: (body: string) => string): object | undefined {
    const [review] = reviews;
    const issue = `/repos${new URL(review.source).pathname}`;
    if (path === issue) {
      const body = edit(read("tests/unit/outside-review.fixture.md"));
      return { html_url: review.source, user: { login: review.account }, created_at: `${review.date}T00:00:00Z`, author_association: "NONE", body };
    }
    if (path !== `${issue}/comments?per_page=100&page=1`) return undefined;
    const confirmed = review.findings.flatMap(({ id, confirmed }) => (confirmed ? [{ id, ...confirmed }] : []));
    return [...new Set(confirmed.map(({ comment }) => comment))].map((comment) => {
      const its = confirmed.filter((one) => one.comment === comment);
      return { html_url: comment, user: { login: review.account }, created_at: its[0].at, body: `${its.map(({ id }) => id).join(", ")} confirmed.` };
    });
  }

  /** A Horizon and an RPC that only know the recorded loan, and a GitHub that only knows the recorded review. */
  async function withNetwork<T>(change: (reply: Record<string, unknown>) => object, work: (env: Record<string, string>) => Promise<T>, edit = (body: string) => body): Promise<T> {
    const server = createServer((incoming, reply) => {
      let body = "";
      incoming.on("data", (chunk) => (body += chunk));
      incoming.on("end", () => {
        const asked = body ? (JSON.parse(body) as { method: string; params?: { hash?: string } }) : null;
        const hash = asked?.params?.hash ?? incoming.url!.split("/").at(-1);
        const found = loan.transactions.find((entry) => entry.hash === hash);
        const send = (status: number, value: unknown) => reply.writeHead(status).end(JSON.stringify(value));
        if (asked) {
          const result = asked.method === "getHealth" ? { status: "healthy" } : asked.method === "getTransaction" ? { status: "NOT_FOUND" } : undefined;
          return send(200, result === undefined ? { error: { message: "not here" } } : { result });
        }
        if (incoming.url === "/") return send(200, {});
        const said = github(incoming.url!, edit);
        if (said) return send(200, said);
        if (!found) return send(404, {});
        const { successful, ledger, envelopeXdr, resultXdr } = found;
        return send(200, change({ hash, successful, ledger, envelope_xdr: envelopeXdr, result_xdr: resultXdr }));
      });
    });
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      return await work({ POTOSI_HORIZON_URL: url, POTOSI_RPC_URL: url, POTOSI_SITE_URL: url, POTOSI_GITHUB_API_URL: url });
    } finally {
      server.close();
      server.closeAllConnections();
    }
  }

  it("says that the network is the problem when it is cut", async () => {
    const cut = "http://127.0.0.1:1";
    const env = { POTOSI_HORIZON_URL: cut, POTOSI_RPC_URL: cut, POTOSI_SITE_URL: cut, POTOSI_GITHUB_API_URL: cut };
    const { code, stdout } = await judge(ROOT, ["--live"], { env });
    expect(code).toBe(1);
    expect(stdout).toContain("The problem is the network, not Potosí: ");
    expect(stdout).toMatch(/^PASS {2}recorded loan /m);
    expect(stdout.match(/^FAIL .*not compared, the network did not answer/gm)).toHaveLength(7 + ownerRunsLive().length);
  }, SLOW);

  it("accepts a network that returns the recorded loan, and does not blame it for a missing page", async () => {
    const run = await withNetwork((reply) => reply, (env) => judge(ROOT, ["--live", "--json"], { env }));
    expect(resultOf(run, "loan-live")).toMatchObject({ result: "PASS", detail: expect.stringContaining("metadata compared for 0") });
    expect(resultOf(run, "proof-page")).toMatchObject({ result: "FAIL", detail: expect.stringContaining("/proof answered 404") });
    const findings = countStates(reviews.flatMap((review) => review.findings));
    expect(resultOf(run, "reviews-live")).toMatchObject({ result: "PASS", detail: `${recordedReviews(reviews.length)}, and each issue on GitHub still says what the record says; ${findings}` });
    expect(run.report.network).toBeUndefined();
  }, SLOW);

  it("fails when the network returns something else", async () => {
    const run = await withNetwork(
      (reply) => ({ ...reply, result_xdr: loan.transactions[0].resultXdr, ledger: 1 }),
      (env) => judge(ROOT, ["--live", "--json"], { env }),
      (body) => body.replace("Informational. Nobody.", "High. Nobody."),
    );
    expect(resultOf(run, "reviews-live")).toMatchObject({ result: "FAIL", detail: expect.stringContaining('the severity of R1-9 was "Informational. Nobody."') });
    const { result, detail } = resultOf(run, "loan-live");
    expect(result).toBe("FAIL");
    expect(detail).toContain("mint: the network has another result");
    expect(detail).toContain("mint: the network has another ledger or outcome");
    expect(detail).not.toContain("another envelope");
  }, SLOW);
});

it("ends with the four criteria, what was checked for each, and that this is no verdict", () => {
  const check = { id: "a", title: "first", detail: "", ms: 1, criteria: ["innovation"] } as const;
  const text = render({ passed: false, live: false, seconds: 1, checks: [{ ...check, result: "PASS" }, { ...check, title: "second", result: "FAIL" }] });
  expect(text).toContain("1 of 2 checks passed in 1.0 s. Failed: second");
  expect(text.split("\n").slice(-7)).toEqual([
    "working product  none",
    "innovation       first",
    "market fit       none",
    "code quality     none",
    "",
    NOT_RUN,
    "These are checks of recorded evidence. None of them is a verdict on a criterion.",
  ]);
});

it("says which tests it did not run, whether or not it ran the app's", () => {
  const report = { passed: true, live: false, seconds: 1, checks: [] };
  expect(NOT_RUN).toContain("Not run: any test");
  expect(render({ ...report, tests: true })).toContain(ONLY_APP_TESTS);
  expect(render({ ...report, tests: true })).not.toContain(NOT_RUN);
  expect(ONLY_APP_TESTS).toContain("the contracts' tests");
});
