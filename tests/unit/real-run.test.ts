// @vitest-environment node
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Call } from "../../scripts/lib/ledger-record";
import type { LoanFile } from "../../scripts/lib/judge-loan";
import { findRun, kindProblem, publishedSite, runProblems, withRun, type RealRun } from "../../scripts/lib/real-run";

/** The recorded loan of `pnpm judge`: real transactions, sent by a script. It stands in for the steps, not for a wallet. */
const loan = JSON.parse(readFileSync("docs/evidence/judge-loan.json", "utf8")) as LoanFile;
const contracts = { vault: (JSON.parse(readFileSync("deployments/testnet.json", "utf8")) as { vault: { contractId: string } }).vault.contractId };
const SITE = publishedSite(readFileSync("docs/claims.json", "utf8"));
const byName = Object.fromEntries(loan.transactions.map((tx) => [tx.name, tx]));
const run: RealRun = {
  ...{ kind: "wallet", account: loan.account, by: "a test", device: "none", recordedAt: loan.recordedAt, site: null, sponsor: null },
  transactions: { deposit: byName.deposit, dollarsOut: byName.mint, repay: byName.repay, withdraw: byName.withdraw },
};

describe("a whole loan", () => {
  it("is found among the account's transactions, the refused one and the faucet's aside", () => {
    expect(findRun("wallet", loan.account, loan.transactions, contracts, SITE)).toEqual({ transactions: run.transactions });
    expect(runProblems(run, contracts, SITE)).toEqual([]);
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
    expect(file.runs.map(({ by }) => by)).toEqual(["a test", "again"]);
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
