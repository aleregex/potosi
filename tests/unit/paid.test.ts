// @vitest-environment node
import { Keypair } from "@stellar/stellar-sdk";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chainOf, findChain, paidContracts, paidProblems, stepOf, type PaidRecord, type Step, type Taken } from "../../scripts/lib/paid";
import { soundCall, type RecordedTx } from "../../scripts/lib/ledger-record";
import { identityName } from "../../scripts/lib/paid-swap";
import { wrapped } from "./fee-bump-fixtures";

/** Real testnet transactions, from a run of `pnpm paid:rehearse`: two throwaway keys, no person. */
const fixture = JSON.parse(readFileSync("tests/unit/paid.fixture.json", "utf8")) as PaidRecord;
/** The contracts of that run, which are those of testnet-09, and the router and test USDC of Soroswap. */
const contractOf = (name: string) => {
  const sets = JSON.parse(readFileSync("tests/unit/testnet-deployments.fixture.json", "utf8")) as { name: string; contracts: { name: string; id: string }[] }[];
  return { contractId: sets.find((set) => set.name === "testnet-09")!.contracts.find((one) => one.name === name)!.id };
};
const contracts = paidContracts({ ...JSON.parse(readFileSync("deployments/testnet.json", "utf8")), vault: contractOf("Vault"), ptsi: contractOf("PTSI") });
const { payer, payee, transactions } = fixture;
/** The record with one thing changed. */
const changed = (change: (record: PaidRecord) => void) => {
  const copy = structuredClone(fixture);
  change(copy);
  return paidProblems(copy, contracts).join("; ");
};

describe("the recorded transactions of a rehearsal", () => {
  it("show a payment with the vault's pay and a swap after it", () => {
    expect(paidProblems(fixture, contracts)).toEqual([]);
    expect(stepOf(soundCall(transactions.mint), contracts)).toMatchObject({ kind: "pay", from: payer.account, to: payee.account, amount: 20_000_000n });
    expect(stepOf(soundCall(transactions.swap), contracts)).toMatchObject({ kind: "swap", from: payee.account, amount: 20_000_000n, usdc: BigInt(fixture.amounts.usdc) });
  });

  it("refuse the two the other way round, and a missing step", () => {
    expect(findChain([transactions.mint, transactions.swap], payee.account, payer.account, contracts)).toMatchObject({ missing: expect.stringContaining("took PTSI out") });
    expect(findChain([transactions.mint], payer.account, payee.account, contracts)).toMatchObject({ missing: expect.stringContaining("no swap") });
    expect(findChain([transactions.swap], payer.account, payee.account, contracts)).toMatchObject({ missing: expect.stringContaining("took PTSI out") });
  });

  it("are refused with anything changed", () => {
    expect(changed((r) => (r.amounts.usdc = "1"))).toContain("amounts.usdc is 1");
    expect(changed((r) => (r.how = "mint-then-transfer"))).toContain("show pay");
    expect(changed((r) => (r.payee.name = ""))).toContain("no name");
    expect(changed((r) => (r.payer.relation = " "))).toContain("relation");
    expect(changed((r) => (r.payee.name = r.payer.name))).toContain("one name");
    expect(changed((r) => (r.payee.account = r.payer.account))).toContain("one account");
    expect(changed((r) => (r.transactions.swap.hash = "0".repeat(64)))).toContain("hash is");
    expect(changed((r) => (r.transactions.swap.resultMetaXdr = r.transactions.mint.resultMetaXdr))).toContain("hashed from");
    expect(changed((r) => (r.transactions.swap.ledger = 1))).toContain("no swap");
  });
});

it("reads a payment and a swap that somebody else paid the fees of, as Pollar does", () => {
  const [mint, swap] = [wrapped(transactions.mint), wrapped(transactions.swap)];
  const found = findChain([mint, swap], payer.account, payee.account, contracts);
  expect(found).toMatchObject({ how: "pay", amounts: fixture.amounts, transactions: { mint: { hash: mint.hash }, swap: { hash: swap.hash } } });
  expect(changed((r) => (r.transactions = { mint, transfer: mint, swap }))).toBe("");
});

describe("the order and the amounts", () => {
  const [A, B] = [Keypair.random().publicKey(), Keypair.random().publicKey()];
  let ledger = 0;
  const taken = (step: Step): Taken => ({ step, tx: { hash: `${(ledger += 1)}`, ledger } as RecordedTx });
  const mint = (amount: bigint) => taken({ kind: "mint", from: A, amount });
  const transfer = (amount: bigint) => taken({ kind: "transfer", from: A, to: B, amount });
  const swap = (amount: bigint) => taken({ kind: "swap", from: B, amount, usdc: amount - 1n });

  it("takes a mint, then a transfer, then a swap", () => {
    expect(chainOf([mint(5n), transfer(4n), swap(3n)], A, B)).toMatchObject({ how: "mint-then-transfer", amounts: { issued: "5", sent: "4", swapped: "3", usdc: "2" } });
  });

  it.each<[string, () => Taken[], RegExp]>([
    ["a transfer before anything was taken out", () => [transfer(4n), mint(5n), swap(3n)], /had taken out before/],
    ["more sent than was taken out", () => [mint(3n), transfer(4n), swap(3n)], /had taken out before/],
    ["a swap before the payment", () => [mint(5n), swap(3n), transfer(4n)], /no swap/],
    ["more swapped than was received", () => [mint(5n), transfer(4n), swap(5n)], /no swap/],
  ])("refuses %s", (_, steps, why) => {
    expect(chainOf(steps(), A, B)).toMatchObject({ missing: expect.stringMatching(why) });
  });
});

it("takes the name of an identity and never a key or a phrase", () => {
  expect(identityName("maria_1")).toBe("maria_1");
  for (const given of [Keypair.random().secret(), "one two three four five six seven eight nine ten eleven twelve", "a; rm -rf ."]) {
    expect(() => identityName(given)).toThrow(/never a key/);
  }
});
