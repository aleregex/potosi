// @vitest-environment node
import { Address, StrKey } from "@stellar/stellar-sdk";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { countAccounts, parseTesters, type AccountsRecord, type Tester, type VaultEvent } from "@/lib/potosi/accounts";
import { COPY } from "@/lib/i18n/load";
import { ISSUE } from "@/lib/i18n/issue";
import { accountsNamed, issueBody, newIssueUrl } from "@/lib/tester-issue";
import { repository } from "@/package.json";
import { NoAnswer } from "../../scripts/lib/claims";
import { readIssue } from "../../scripts/lib/github-issue";
import { namedTesters, NOT_STATED, readCandidate, testerProblems, withTester, written } from "../../scripts/lib/testers";
import { add, candidateOfIssue, recheck, type Files } from "../../scripts/lib/testers-main";
import { shownBy } from "../../scripts/lib/account-owners";
import { decode, type LoanFile } from "../../scripts/lib/judge-loan";
import { sponsor, wrapped } from "./fee-bump-fixtures";

const OURS = "GCHRG75FPZY4U7SJABNFAY5G2GHD3ECH7MIN7BZJXKLNPMR3BOES7GZA";
const VISITOR = "GA6ZN5UFMQZLETN7DF5PUBMVGGRYC2CQ5LITP4RQCCOXU7DE4CZ6UBTK";
const ANOTHER = "GC6FJ2F6WKP3E4AWU5EEJYIJ5VOSMAEDBOUJFKXPQCLJVQA2NW4VAZOG";
const LOAN = "GDLMS5NWUP5JM25MMZ7EQ2EDX7V6V5PXVUTXYQQACL7MCXCOPS7FG5FJ";
const PASSKEY = "CAHKIPKKND3FAHTXVU7YII23ASGWAK5TXG53B35UO4ZMEJT3N2GZFMIT";
const VAULT = "CCKHGRVGSRCVIDKZ4GKOGLFJCTH32WXMXMUC5HSJVZTQZ7NBYZYLHWC2";
const LEDGER = 6_535_840;
const NOW = 1_800_000_000;

afterEach(() => vi.unstubAllGlobals());

/** The first `steps` steps of a loan of `account`. */
function loan(account: string, steps = 4, from = 0): VaultEvent[] {
  return (["deposited", "minted", "repaid", "withdrawn"] as const).slice(0, steps).map((name, at) => ({
    id: `${String((BigInt(LEDGER + from + at) << 32n) + 4096n).padStart(19, "0")}-0000000001`,
    name,
    account,
    debt: name === "repaid" ? "0" : null,
    time: NOW - 100 + at,
    hash: (from + at + 1).toString(16).padStart(64, "0"),
  }));
}

function recordWith(events: VaultEvent[], named: string[] = [], decided: AccountsRecord["decided"] = []): AccountsRecord {
  const ours = new Set([OURS, ...decided.map(({ account }) => account)]);
  return { network: "testnet", vault: VAULT, deployed: { ledger: 1, time: 1, hash: "f".repeat(64) }, recordedAt: NOW, gaps: [], decided, totals: countAccounts(events, ours, new Set(named), NOW), events };
}

const files = (testers: Tester[] = []): Files => ({ testers, listed: new Set([OURS]), loanAccount: LOAN, repository });
const extending = (events: VaultEvent[], decided: AccountsRecord["decided"] = []) => vi.fn(async ({ named }: { named: ReadonlySet<string> }) => ({ record: recordWith(events, [...named], decided) }));

const URL_7 = `${repository}/issues/7`;
const agreement = COPY.en.free.tell.issue.agreement;
interface Reply {
  status?: number;
  body?: string | null;
  login?: string;
  headers?: Record<string, string>;
  extra?: object;
}
/** GitHub's reply to issue 7, and Horizon's to the transactions of `events`. */
function network({ status = 200, body = issueBody(VISITOR, agreement), login = "a-visitor", headers = {}, extra = {} }: Reply = {}, events: VaultEvent[] = [], change: object = {}) {
  const fetched = vi.fn(async (url: string) => {
    if (url.startsWith("https://api.github.com/")) {
      const reply = { html_url: URL_7, user: { login }, created_at: "2027-01-02T03:04:05Z", body, ...extra };
      return new Response(JSON.stringify(status === 200 ? reply : { message: "no" }), { status, headers });
    }
    const event = events.find(({ hash }) => url.endsWith(`/transactions/${hash}`));
    if (event === undefined) return new Response("{}", { status: 404 });
    const envelope_xdr = Buffer.concat([event.account, VAULT].map((address) => Buffer.from(new Address(address).toScAddress().toXdr("base64"), "base64"))).toString("base64");
    return new Response(JSON.stringify({ successful: true, ledger: Number(BigInt(event.id.split("-")[0]) >> 32n), envelope_xdr, ...change }));
  });
  vi.stubGlobal("fetch", fetched);
  return fetched;
}

const byName = (account: string) => ({ name: "A fixture", account, date: "2027-01-01", agreedIn: NOT_STATED, relation: NOT_STATED });

describe("an issue", () => {
  it("as the app writes it names a tester only with the box ticked", () => {
    const issue = (sentence: string) => ({ url: URL_7, login: "a-visitor", createdAt: "2027-01-02T03:04:05Z", body: issueBody(VISITOR, sentence), association: "NONE" });
    expect(() => readCandidate(issue(ISSUE.tried), repository)).toThrow("does not hold the sentence that agrees to be named");
    expect(readCandidate(issue(ISSUE.agreement), repository).account).toBe(VISITOR);
  });

  it.each(["en", "es"] as const)("as the app writes it in %s gives the name, the account, the place and the day", async (locale) => {
    const fetched = network({ body: issueBody(VISITOR, COPY[locale].free.tell.issue.agreement).replaceAll("\n", "\r\n") });
    expect(await candidateOfIssue(7, repository)).toEqual({ name: "a-visitor", account: VISITOR, date: "2027-01-02", agreedIn: URL_7, relation: "not stated" });
    expect(fetched.mock.calls.map(([url]) => url)).toEqual(["https://api.github.com/repos/aleregex/potosi/issues/7"]);
  });

  it("is taken when the sentence is the writer's own and still agrees to be named by their GitHub user", async () => {
    network({ body: issueBody(VISITOR, "I tried Potosí on testnet with this account, I am not its author, and I agree to be named by my GitHub username.") });
    expect(await candidateOfIssue(7, repository)).toMatchObject({ name: "a-visitor", account: VISITOR, agreedIn: URL_7 });
  });

  it("keeps the relation as it was stated", async () => {
    network();
    expect((await candidateOfIssue(7, repository, "a classmate")).relation).toBe("a classmate");
  });

  it.each<[string, Reply, string]>([
    ["has no account line", { body: agreement }, 'no line "Account: G…"'],
    ["has no text", { body: null }, 'no line "Account: G…"'],
    ["names two accounts", { body: `Account: ${VISITOR}\nAccount: ${ANOTHER}\n\n${agreement}` }, "names 2 accounts"],
    ["names a mistyped account", { body: issueBody(`${VISITOR.slice(0, -1)}A`, agreement) }, "is not a Stellar address"],
    ["does not agree to be named", { body: `Account: ${VISITOR}` }, "agrees to be named"],
    ["says that it does not agree", { body: issueBody(VISITOR, "I do not agree to be named by my GitHub username.") }, "agrees to be named"],
    ["is by the owner of the repository", { login: "Aleregex" }, "owns the repository"],
    ["is a pull request", { extra: { pull_request: {} } }, "has no issue 7"],
    ["was moved to another repository", { extra: { html_url: "https://github.com/a/b/issues/1" } }, "has no issue 7"],
    ["does not exist", { status: 404 }, "has no issue 7"],
  ])("is refused when it %s", async (_, reply, says) => {
    network(reply);
    await expect(candidateOfIssue(7, repository)).rejects.toThrow(says);
  });

  it("names an account once however often the line is there", () => {
    expect(accountsNamed(`Account: ${VISITOR}\nAccount: ${VISITOR}`)).toEqual([VISITOR]);
    expect(accountsNamed(`My Account: ${VISITOR}`)).toEqual([]);
  });

  it("is not judged when GitHub refuses to answer or is not there", async () => {
    network({ status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1800000000" } });
    await expect(readIssue(repository, 7)).rejects.toThrow(new NoAnswer("api.github.com answered 403: its hourly limit is used up until 2027-01-15T08:00:00.000Z"));
    network({ status: 429, headers: { "retry-after": "60" } });
    await expect(readIssue(repository, 7)).rejects.toThrow("it asks to wait 60 seconds");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
    await expect(readIssue(repository, 7)).rejects.toBeInstanceOf(NoAnswer);
  });
});

describe("adding somebody", () => {
  it("records the three transactions of a complete loan, and counts the account as not ours", async () => {
    const events = [...loan(VISITOR), ...loan(ANOTHER, 2, 10)];
    const { tester, testers, record } = await add(byName(VISITOR), files(), extending(events));
    expect(tester).toEqual({ ...byName(VISITOR), agreedToBeNamed: true, transactions: { setAside: events[0].hash, gotDollars: events[1].hash, gaveBack: events[2].hash } });
    expect(record.totals).toMatchObject({ accounts: 2, notOurs: 1, cannotTell: 1 });
    expect(parseTesters(JSON.parse(written(testers)))).toEqual([tester]);
    expect(testerProblems(testers, record, new Set([OURS]), LOAN, repository)).toEqual([]);
  });

  it("takes a passkey account, which is a contract, only when it made the loan", async () => {
    expect((await add(byName(PASSKEY), files(), extending(loan(PASSKEY)))).tester.account).toBe(PASSKEY);
    await expect(add(byName(VAULT), files(), extending(loan(PASSKEY)))).rejects.toThrow("it never set bonds aside");
  });

  it.each([
    [0, "it never set bonds aside"],
    [1, "it set bonds aside, and after that never got dollars"],
    [2, "it set bonds aside, got dollars, and after that never gave back all the dollars"],
    [3, "never took its bonds back"],
  ])("says which step is missing after %s", async (steps, says) => {
    await expect(add(byName(VISITOR), files(), extending([...loan(VISITOR, steps), ...loan(ANOTHER, 4, 10)]))).rejects.toThrow(says);
  });

  it("does not take a repayment that leaves a debt", async () => {
    const events = loan(VISITOR).map((event) => (event.name === "repaid" ? { ...event, debt: "1" } : event));
    await expect(add(byName(VISITOR), files(), extending(events))).rejects.toThrow("never gave back all the dollars");
  });

  it("refuses our own accounts without asking the network, and a mistyped one", async () => {
    const extend = extending(loan(OURS));
    await expect(add(byName(OURS), files(), extend)).rejects.toThrow("on the project's own list");
    await expect(add(byName(LOAN), files(), extend)).rejects.toThrow("our script made the recorded loan");
    await expect(add(byName(`${VISITOR.slice(0, -1)}A`), files(), extend)).rejects.toThrow("is not a Stellar address");
    expect(extend).not.toHaveBeenCalled();
  });

  it("refuses an account that a transaction turns out to tie to us", async () => {
    const events = loan(VISITOR);
    await expect(add(byName(VISITOR), files(), extending(events, [{ account: VISITOR, by: "created", who: OURS, hash: events[0].hash }]))).rejects.toThrow("tied to the project");
  });

  it("names a person and an account once, in order of date", async () => {
    const events = [...loan(VISITOR), ...loan(ANOTHER, 4, 10)];
    const { testers } = await add(byName(VISITOR), files(), extending(events));
    await expect(add({ ...byName(VISITOR), name: "Another" }, files(testers), extending(events))).rejects.toThrow("already named");
    await expect(add({ ...byName(ANOTHER), name: "a FIXTURE" }, files(testers), extending(events))).rejects.toThrow("already named");
    const both = await add({ ...byName(ANOTHER), name: "Another", date: "2026-12-31" }, files(testers), extending(events));
    expect(both.testers.map(({ name }) => name)).toEqual(["Another", "A fixture"]);
    expect(both.record.totals.notOurs).toBe(2);
  });
});

describe("an account that signed in through Pollar, whose fees another account pays", () => {
  /** The recorded loan of `pnpm judge` stands in for the visitor's, each transaction wrapped by a stand-in that pays. */
  const recorded = JSON.parse(readFileSync("docs/evidence/judge-loan.json", "utf8")) as LoanFile;
  const { account } = recorded;
  const sent = recorded.transactions.filter(({ successful, name }) => successful && name !== "faucet").map((tx) => wrapped(tx));
  const events = sent.map((tx): VaultEvent => {
    const seen = decode(tx).events.find(({ contractId, topics }) => contractId === VAULT && topics[1] === account)!;
    const name = seen.topics[0] as string;
    return { id: `${String((BigInt(tx.ledger) << 32n) + 4096n).padStart(19, "0")}-0000000001`, name, account, debt: name === "repaid" ? String((seen.data as { debt: bigint }).debt) : null, time: tx.closedAt, hash: tx.hash };
  });
  const onHorizon = (hash: string) => {
    const { ledger, envelopeXdr } = sent.find((tx) => tx.hash === hash)!;
    return { successful: true, ledger, source_account: account, fee_account: sponsor.publicKey(), envelope_xdr: envelopeXdr };
  };
  // The loan is our script's: here another account stands for the one that made it.
  const theirs = { ...files(), loanAccount: ANOTHER };

  it("goes from the issue of Say it on GitHub to an entry that holds", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const { searchParams } = new URL(newIssueUrl(repository, { title: "x", account, agreement }));
        const issue = { html_url: URL_7, user: { login: "a-visitor" }, created_at: "2027-01-02T03:04:05Z", body: searchParams.get("body") };
        return new Response(JSON.stringify(url.startsWith("https://api.github.com/") ? issue : onHorizon(url.split("/").at(-1)!)));
      }),
    );
    const { tester, testers, record } = await add(await candidateOfIssue(7, repository, "a classmate"), theirs, extending(events));
    expect(tester).toMatchObject({ name: "a-visitor", account, relation: "a classmate", transactions: { setAside: sent[0].hash, gotDollars: sent[1].hash, gaveBack: sent[2].hash } });
    expect(await recheck({ ...theirs, testers }, record)).toEqual({ problems: [], unread: [] });
  });

  it("is not tied to us by whoever paid", () => {
    for (const event of events) expect(shownBy(event, onHorizon(event.hash), new Set([OURS]))).toBeNull();
    const list = JSON.parse(readFileSync("docs/evidence/our-accounts.json", "utf8")) as Array<{ address: string }>;
    // The accounts of Pollar's that paid for the calls of docs/entry.md and opened the wallets. On our list, they would make every visitor ours.
    for (const pollars of ["GB7C7V4XSSIRI4CZGY4JNKMEMZSCXNRW3TRK36CN5DLJQ5X4IXLOXI4W", "GAHXEFGRRJ2DUC2R53QUKGSVTOARZXSOV4MYGO2IWJQLS44HUYWEGBVA"]) {
      expect(list.map(({ address }) => address)).not.toContain(pollars);
    }
  });
});

describe("checking the entries again", () => {
  const events = loan(VISITOR);
  const [setAside, gotDollars, gaveBack] = events.map(({ hash }) => hash);
  const tester: Tester = { name: "a-visitor", date: "2027-01-02", account: VISITOR, agreedToBeNamed: true, agreedIn: URL_7, relation: NOT_STATED, transactions: { setAside, gotDollars, gaveBack } };
  const record = recordWith(events, [VISITOR]);
  const again = (entries = [tester]) => recheck(files(entries), record);

  it("passes when testnet and GitHub still say so, and with nobody", async () => {
    network({}, events);
    expect(await again()).toEqual({ problems: [], unread: [] });
    expect(await again([])).toEqual({ problems: [], unread: [] });
  });

  it("does not ask GitHub for somebody who agreed elsewhere", async () => {
    const fetched = network({}, events);
    expect((await again([{ ...tester, agreedIn: "in person" }])).problems).toEqual([]);
    expect(fetched.mock.calls.every(([url]) => !url.includes("github"))).toBe(true);
  });

  it.each<[string, Reply, string]>([
    ["is gone", { status: 404 }, "has no issue 7"],
    ["is by somebody else", { login: "another" }, "issue 7 is by another"],
    ["names another account", { body: issueBody(ANOTHER, agreement) }, `issue 7 names ${ANOTHER}`],
    ["lost its account line", { body: agreement }, "no line"],
  ])("finds that the issue %s", async (_, reply, says) => {
    network(reply, events);
    expect((await again()).problems.join()).toContain(says);
  });

  it("says that GitHub could not be asked, and calls it neither right nor wrong", async () => {
    network({ status: 403 }, events);
    expect(await again()).toEqual({ problems: [], unread: ["a-visitor: api.github.com answered 403"] });
  });

  it.each<[string, object]>([
    ["failed", { successful: false }],
    ["is of another ledger", { ledger: 1 }],
    ["is of another account", { envelope_xdr: Buffer.from(StrKey.decodeContract(VAULT)).toString("base64") }],
  ])("finds a transaction that %s", async (_, change) => {
    network({}, events, change);
    expect((await again()).problems).toHaveLength(3);
  });

  it("finds a transaction that testnet does not have", async () => {
    network({}, events.slice(1));
    expect((await again()).problems).toEqual([`a-visitor: testnet has no transaction ${setAside}`]);
  });

  const problems = (entries: Tester[], from: AccountsRecord = record) => testerProblems(entries, from, new Set([OURS]), LOAN, repository).join();
  it("finds what is wrong by the files alone", () => {
    expect(problems([tester])).toBe("");
    expect(problems([{ ...tester, transactions: undefined }])).toContain("lacks where they agreed");
    expect(problems([{ ...tester, transactions: { setAside, gotDollars, gaveBack: setAside } }])).toContain("are not the steps of a loan");
    expect(problems([{ ...tester, account: OURS }])).toContain("own list");
    expect(problems([{ ...tester, name: "aleregex" }])).toContain("not the GitHub name of a visitor");
    expect(problems([tester], recordWith([]))).toContain("not in the recorded accounts");
    expect(problems([tester], recordWith(loan(VISITOR, 2)))).toContain("made no complete loan by the record");
    expect(problems([tester, { ...tester, name: "A-Visitor" }])).toMatch(/names an account twice.*names a person twice/);
    expect(problems([tester, { ...tester, account: ANOTHER, name: "b", date: "2026-01-01" }])).toContain("not in order");
  });

  it("refuses a hash that is not one when the file is read", () => {
    expect(() => parseTesters([{ ...tester, transactions: { setAside, gotDollars, gaveBack: "x" } }])).toThrow("lacks the hash");
    expect(() => withTester([tester], tester)).toThrow("already named");
  });
});

it("says how many are named, for none, one and many", () => {
  expect([0, 1, 2].map(namedTesters)).toEqual(["no tester is named yet", "one tester is named", "2 testers are named"]);
});
