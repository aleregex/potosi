// @vitest-environment node
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { againstHorizon, soundCall, type Call, type RecordedTx } from "../../scripts/lib/ledger-record";
import { checkLoan, digestOf, type LoanFile } from "../../scripts/lib/judge-loan";
import { realRunsLine } from "../../scripts/lib/judge-owner-runs";
import { feesLine, fileProblems, findRun, kindProblem, LOCAL_CALLS, POLLAR_KINDS, pollarRun, publishedSite, runProblems, withRun, type OwnRun } from "../../scripts/lib/real-run";
import { CHARGED, sponsor, wrapped } from "./fee-bump-fixtures";

/** The recorded loan of `pnpm judge`: real transactions, sent by a script. It stands in for the steps, not for a wallet. */
const loan = JSON.parse(readFileSync("docs/evidence/judge-loan.json", "utf8")) as LoanFile;
const contracts = { vault: (JSON.parse(readFileSync("deployments/testnet.json", "utf8")) as { vault: { contractId: string } }).vault.contractId };
const SITE = publishedSite(readFileSync("docs/claims.json", "utf8"));
const byName = Object.fromEntries(loan.transactions.map((tx) => [tx.name, tx]));
const run: OwnRun = {
  ...{ kind: "wallet", account: loan.account, by: "a test", device: "none", recordedAt: loan.recordedAt, site: null, sponsor: null },
  transactions: { deposit: byName.deposit, dollarsOut: byName.mint, repay: byName.repay, withdraw: byName.withdraw },
};

describe("a whole loan", () => {
  it("is found among the account's transactions, the refused one and the faucet's aside", () => {
    expect(findRun("wallet", loan.account, loan.transactions, contracts, SITE)).toEqual({ transactions: run.transactions });
    expect(runProblems(run, contracts, SITE)).toEqual([]);
  });

  it("ends when its bonds came back, not when bonds set aside afterwards did", () => {
    const again = [byName.deposit, byName.withdraw].map((tx, at) => ({ ...tx, ledger: byName.withdraw.ledger + 10 * (at + 1) }));
    expect(findRun("wallet", loan.account, [...loan.transactions, ...again], contracts, SITE)).toEqual({ transactions: run.transactions });
  });

  it.each([
    ["deposit", /bonds set aside/],
    ["mint", /dollars taken out/],
    ["repay", /everything given back/],
    ["withdraw", /every bond taken back/],
  ])("says that the %s is missing", (name, why) => {
    const rest = loan.transactions.filter((tx) => tx.name !== name);
    expect(findRun("wallet", loan.account, rest, contracts, SITE)).toMatchObject({ missing: expect.stringMatching(why) });
  });

  it("is refused without a person, a device, a step, or with another's transaction", () => {
    expect(runProblems({ ...run, by: " " }, contracts, SITE).join()).toContain("nobody is named");
    expect(runProblems({ ...run, device: "" }, contracts, SITE).join()).toContain("no device");
    expect(runProblems({ ...run, account: Keypair.random().publicKey() }, contracts, SITE)).not.toEqual([]);
    expect(runProblems({ ...run, transactions: { ...run.transactions, repay: byName.mint } }, contracts, SITE)).not.toEqual([]);
    expect(runProblems({ ...run, kind: "passkey" }, contracts, SITE).join()).toContain("not a C address");
  });

  it("replaces an earlier run of the same kind and account only", () => {
    const other = { ...run, account: Keypair.random().publicKey() };
    const file = withRun(withRun(withRun(null, run), other), { ...run, by: "again" });
    expect(file.runs.map((one) => "by" in one && one.by)).toEqual(["a test", "again"]);
  });
});

describe("what tells the kinds apart", () => {
  const account = StrKey.encodeContract(Buffer.alloc(32, 1));
  const sponsor = Keypair.random().publicKey();
  const signedOn = (origin: string) => Buffer.from(`..{"type":"webauthn.get","origin":"${origin}"}..`).toString("base64");
  const call = (source: string, seconds: number) => ({ source, closedAt: 1_000, maxTime: 1_000 + seconds }) as Call;

  it("wants a wallet's own five minutes, not the test account's one", () => {
    const own = Keypair.random().publicKey();
    expect(kindProblem("wallet", own, call(own, 290), "", SITE)).toBeNull();
    expect(kindProblem("wallet", own, call(own, 60), "", SITE)).toContain("test account");
    expect(kindProblem("wallet", own, call(sponsor, 290), "", SITE)).toContain("not sent by the account");
  });

  it("wants a passkey signature made on the published site, paid by somebody else", () => {
    expect(kindProblem("passkey", account, call(sponsor, 55), signedOn(SITE), SITE)).toBeNull();
    expect(kindProblem("passkey", account, call(sponsor, 55), signedOn("http://localhost:3111"), SITE)).toContain("own computer");
    expect(kindProblem("passkey", account, call(sponsor, 55), signedOn("https://example.org"), SITE)).toContain("not on");
    expect(kindProblem("passkey", account, call(sponsor, 55), "", SITE)).toContain("no passkey signature");
    expect(kindProblem("passkey", account, call(account, 55), signedOn(SITE), SITE)).toContain("no sponsor");
  });
});

describe("a loan by an account that signed in through Pollar", () => {
  const { deposit, dollarsOut, repay, withdraw } = run.transactions;
  /** The recorded loan as Pollar would have sent it: the account's own signature, and a stand-in that pays. */
  const paid = { deposit: wrapped(deposit), dollarsOut: wrapped(dollarsOut), repay: wrapped(repay), withdraw: wrapped(withdraw) };
  const given = { by: "a test", device: "none", site: SITE };
  const google = pollarRun("pollar-google", loan.account, paid, given);
  const problems = (change: (copy: typeof google) => void) => {
    const copy = structuredClone(google);
    change(copy);
    return runProblems(copy, contracts, SITE).join("; ");
  };
  const fee = { payer: sponsor.publicKey(), paidBy: "another account", stroops: `${CHARGED}` };

  afterEach(() => vi.unstubAllGlobals());

  it.each(POLLAR_KINDS)("is found and holds as %s when another account pays", (kind) => {
    expect(findRun(kind, loan.account, Object.values(paid), contracts, SITE)).toEqual({ transactions: paid });
    expect(runProblems(pollarRun(kind, loan.account, paid, given), contracts, SITE)).toEqual([]);
  });

  it("keeps who paid, by the ledger, apart from what is stated", () => {
    expect(google.ledger).toEqual({ fees: { deposit: fee, dollarsOut: fee, repay: fee, withdraw: fee } });
    expect(google.stated).toMatchObject({ ...given, enteredWith: expect.stringContaining("Google"), about: expect.stringContaining("not a fact of the ledger") });
    expect(Object.keys(google).sort()).toEqual(["account", "kind", "ledger", "recordedAt", "stated", "transactions"]);
    expect(feesLine(google)).toBe(`every fee paid by ${sponsor.publicKey()}, not by the account`);
  });

  it("says when a visitor's own wallet paid for itself, in all or in part", () => {
    const own = pollarRun("pollar-wallet", loan.account, run.transactions, given);
    expect(runProblems(own, contracts, SITE)).toEqual([]);
    expect(own.ledger.fees.deposit).toEqual({ payer: loan.account, paidBy: "the account itself", stroops: `${soundCall(deposit).feeCharged}` });
    expect(feesLine(own)).toBe("the account itself paid every fee");
    const mixed = pollarRun("pollar-wallet", loan.account, { ...paid, repay }, given);
    expect(runProblems(mixed, contracts, SITE)).toEqual([]);
    expect(feesLine(mixed)).toContain("3 of 4 fees paid by");
  });

  it("wants somebody else to have paid for a wallet that Pollar keeps", () => {
    for (const kind of ["pollar-google", "pollar-passkey"] as const) {
      expect(findRun(kind, loan.account, loan.transactions, contracts, SITE)).toMatchObject({ missing: expect.stringContaining("the account paid for it itself") });
    }
  });

  it("is no run of the app's own wallet", () => {
    expect(findRun("wallet", loan.account, Object.values(paid), contracts, SITE)).toMatchObject({ missing: expect.stringContaining("a run through Pollar") });
  });

  it.each(["deposit", "dollarsOut", "repay", "withdraw"] as const)("says that %s is missing", (step) => {
    const rest = Object.entries(paid).flatMap(([name, tx]) => (name === step ? [] : [tx]));
    expect(findRun("pollar-google", loan.account, rest, contracts, SITE)).toMatchObject({ missing: expect.stringContaining("no transaction with") });
  });

  it("is refused with a fee, a statement, a site or a signature that is not so", () => {
    expect(problems((copy) => (copy.ledger.fees.repay.payer = loan.account))).toContain("the fee of repay");
    expect(problems((copy) => (copy.ledger.fees.repay.stroops = "1"))).toContain("the fee of repay");
    expect(problems((copy) => (copy.stated.about = ""))).toContain("not marked as that");
    expect(problems((copy) => (copy.stated.enteredWith = "a key"))).toContain("another way in");
    expect(problems((copy) => (copy.stated.site = "http://localhost:3000"))).toContain("stated to be of http://localhost:3000");
    expect(problems((copy) => (copy.stated.by = ""))).toContain("nobody is named");
    expect(problems((copy) => (copy.stated.device = " "))).toContain("no device");
    expect(problems((copy) => (copy.transactions.repay.hash = repay.hash))).toContain("the envelope's hash is");
    expect(problems((copy) => (copy.transactions.repay.resultXdr = repay.resultXdr))).toContain("not that of a fee bump");
    expect(problems((copy) => (copy.transactions.repay.resultXdr = copy.transactions.deposit.resultXdr))).toContain("another transaction");
  });

  it("is refused when whoever pays did not sign", () => {
    // The last bytes of a fee bump's envelope are its signature.
    const bytes = Buffer.from(paid.repay.envelopeXdr, "base64");
    bytes[bytes.length - 1] ^= 1;
    expect(() => soundCall({ ...paid.repay, envelopeXdr: bytes.toString("base64") })).toThrow(`not signed by ${sponsor.publicKey()}`);
  });

  it("is recorded one way only", () => {
    const two = withRun(withRun(null, google), pollarRun("pollar-passkey", loan.account, paid, given));
    expect(fileProblems(two, contracts, SITE)).toEqual(["the pollar-passkey run has a transaction of the pollar-google run: one loan was made one way"]);
    expect(fileProblems(withRun(withRun(null, google), google), contracts, SITE)).toEqual([]);
    expect(fileProblems({ ...two, runs: [] }, contracts, SITE)).toEqual(["it holds no run on testnet"]);
  });

  it("is told by pnpm judge with what is stated called so, and the rest as not recorded", () => {
    expect(realRunsLine([google])).toBe(
      "wallet: not recorded yet; passkey: not recorded yet; " +
        `pollar-google: a whole loan by a test on none, as stated (on the ledger: every fee paid by ${sponsor.publicKey()}, not by the account); ` +
        "pollar-wallet: not recorded yet; pollar-passkey: not recorded yet",
    );
  });

  it("is compared with testnet by the hash of the fee bump", async () => {
    const fetched = vi.fn<(url: string) => Promise<Response>>(async () => new Response(JSON.stringify({ successful: true, ledger: repay.ledger, envelope_xdr: paid.repay.envelopeXdr, result_xdr: paid.repay.resultXdr })));
    vi.stubGlobal("fetch", fetched);
    expect(await againstHorizon([["repay", paid.repay]])).toEqual([]);
    expect(fetched.mock.calls[0][0]).toContain(paid.repay.hash);
  });

  it("does not pass for the loan that our script records, which nobody else paid for", () => {
    const bumped = { ...loan, transactions: loan.transactions.map((tx) => (tx.name === "repay" ? { ...tx, ...paid.repay } : tx)) };
    const all = JSON.parse(readFileSync("deployments/testnet.json", "utf8"));
    const ids = { bond: all.bond.contractId, price: all.price.contractId, ptsi: all.ptsi.contractId, vault: all.vault.contractId };
    expect(checkLoan({ ...bumped, sha256: digestOf(bumped) }, ids).problems.join()).toContain("a fee bump");
  });
});

describe("a real call that Pollar sent, made at localhost", () => {
  const real = JSON.parse(readFileSync("tests/unit/pollar-call.fixture.json", "utf8")) as RecordedTx;
  const VISITOR = "GBWONV22ZIFXRLSP36EWO4O3IS5QDZYXZUWDJ4XRQKR2SPCEBLDRLPPJ";

  it("is read as the visitor's, paid by another account", () => {
    expect(soundCall(real)).toMatchObject({
      ...{ source: VISITOR, method: "deposit", feeCharged: 312_681n, hash: real.hash },
      feeBump: { payer: "GB7C7V4XSSIRI4CZGY4JNKMEMZSCXNRW3TRK36CN5DLJQ5X4IXLOXI4W", signed: true },
    });
  });

  it("never counts for a run on the published site", () => {
    expect(LOCAL_CALLS).toContain(real.hash);
    expect(findRun("pollar-google", VISITOR, [real], contracts, SITE)).toMatchObject({ missing: expect.stringContaining("at localhost") });
  });
});
