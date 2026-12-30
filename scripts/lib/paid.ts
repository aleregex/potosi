/**
 * PTSI used as a dollar by two people: one takes it out of the vault and pays
 * the other, who swaps it for test USDC in the testnet pool. Pure: it reads
 * recorded transactions and says whether they show that. No network.
 */
import { StrKey } from "@stellar/stellar-sdk";
import { eventAmount, eventData, soundCall, type Call, type RecordedTx } from "./ledger-record.ts";

export const PAID_FILE = "docs/evidence/paid-as-a-dollar.json";

export interface PaidContracts {
  vault: string;
  ptsi: string;
  router: string;
  usdc: string;
}

export function paidContracts(deployment: {
  vault: { contractId: string };
  ptsi: { contractId: string };
  markets?: { soroswap?: { router: string; usdc: string } };
}): PaidContracts {
  const market = deployment.markets?.soroswap;
  if (!market) throw new Error("deployments/testnet.json records no Soroswap pool");
  return { vault: deployment.vault.contractId, ptsi: deployment.ptsi.contractId, router: market.router, usdc: market.usdc };
}

/** A person, as stated on the command line. The ledger knows only the account. */
export interface Person {
  account: string;
  name: string;
  relation: string;
}

/** Amounts in units of 10^-7, as decimal strings. */
export interface PaidAmounts {
  /** PTSI the vault issued in the first step. */
  issued: string;
  /** PTSI that reached the payee. */
  sent: string;
  /** PTSI the payee put into the swap. */
  swapped: string;
  /** Test USDC the payee got for it. */
  usdc: string;
}

export interface PaidRecord {
  about: string;
  network: "testnet";
  recordedAt: string;
  payer: Person;
  payee: Person;
  /** `pay`: the vault's `pay` issued the dollars straight to the payee, so the first two steps are one transaction. */
  how: "pay" | "mint-then-transfer";
  amounts: PaidAmounts;
  transactions: { mint: RecordedTx; transfer: RecordedTx; swap: RecordedTx };
}

export type Step =
  | { kind: "mint"; from: string; amount: bigint }
  | { kind: "pay"; from: string; to: string; amount: bigint }
  | { kind: "transfer"; from: string; to: string; amount: bigint }
  | { kind: "swap"; from: string; amount: bigint; usdc: bigint };

/** Which of the steps a call is, by what it called and by the events the ledger hashed. null for any other call. */
export function stepOf(call: Call, { vault, ptsi, router, usdc }: PaidContracts): Step | null {
  const { contract, method, args } = call;
  const text = (at: number) => (typeof args[at] === "string" ? (args[at] as string) : "");
  if (contract === vault && (method === "mint" || method === "pay")) {
    const from = text(0);
    const to = method === "pay" ? text(1) : from;
    const amount = eventAmount(eventData(call, ptsi, ["mint", to]));
    if (amount === null || amount !== args[method === "pay" ? 2 : 1]) return null;
    return method === "pay" ? { kind: "pay", from, to, amount } : { kind: "mint", from, amount };
  }
  if (contract === ptsi && method === "transfer") {
    const [from, to] = [text(0), text(1)];
    const amount = eventAmount(eventData(call, ptsi, ["transfer", from, to]));
    return amount === null ? null : { kind: "transfer", from, to, amount };
  }
  if (contract === router && method === "swap_exact_tokens_for_tokens") {
    const path = args[2];
    const to = text(3);
    if (!Array.isArray(path) || path.join() !== [ptsi, usdc].join() || to !== call.source) return null;
    const amount = eventAmount(call.events.find((e) => e.contractId === ptsi && e.topics[0] === "transfer" && e.topics[1] === to)?.data);
    const got = eventAmount(call.events.find((e) => e.contractId === usdc && e.topics[0] === "transfer" && e.topics[2] === to)?.data);
    return amount === null || got === null ? null : { kind: "swap", from: to, amount, usdc: got };
  }
  return null;
}

export interface Chain {
  how: PaidRecord["how"];
  amounts: PaidAmounts;
  transactions: PaidRecord["transactions"];
}

/** PTSI that reached the payee from what the payer had taken out. */
interface Given {
  how: PaidRecord["how"];
  mint: RecordedTx;
  transfer: RecordedTx;
  issued: bigint;
  sent: bigint;
}

export interface Taken {
  tx: RecordedTx;
  step: Step;
}

/** The most recent complete run among `transactions`, or the first step that is missing. */
export function findChain(transactions: readonly RecordedTx[], payer: string, payee: string, contracts: PaidContracts): Chain | { missing: string } {
  const steps: Taken[] = [];
  for (const tx of [...transactions].sort((a, b) => a.ledger - b.ledger)) {
    // A failed or unrelated transaction is no step. A record is judged by `paidProblems`, which says why.
    try {
      const step = stepOf(soundCall(tx), contracts);
      if (step) steps.push({ tx, step });
    } catch {}
  }
  return chainOf(steps, payer, payee);
}

/** The same, of steps already read, oldest first. */
export function chainOf(steps: readonly Taken[], payer: string, payee: string): Chain | { missing: string } {
  const taken = steps.filter(({ step }) => step.from === payer && (step.kind === "mint" || step.kind === "pay"));
  if (taken.length === 0) return { missing: `no transaction in which the payer ${payer} took PTSI out of the vault` };

  const given = steps.flatMap(({ tx, step }): Given[] => {
    if (step.kind === "pay" && step.from === payer && step.to === payee) return [{ how: "pay", mint: tx, transfer: tx, issued: step.amount, sent: step.amount }];
    if (step.kind !== "transfer" || step.from !== payer || step.to !== payee) return [];
    const mint = taken.filter((one) => one.step.kind === "mint" && one.tx.ledger < tx.ledger && one.step.amount >= step.amount).at(-1);
    return mint ? [{ how: "mint-then-transfer", mint: mint.tx, transfer: tx, issued: mint.step.amount, sent: step.amount }] : [];
  });
  if (given.length === 0) return { missing: `no PTSI from the payer to the payee ${payee} that the payer had taken out before (the vault's pay, or a mint and then a transfer)` };

  for (const { tx, step } of steps.toReversed()) {
    if (step.kind !== "swap" || step.from !== payee) continue;
    const found = given.filter(({ transfer, sent }) => transfer.ledger < tx.ledger && step.amount <= sent).at(-1);
    if (!found) continue;
    const { how, mint, transfer, issued, sent } = found;
    return {
      how,
      amounts: { issued: `${issued}`, sent: `${sent}`, swapped: `${step.amount}`, usdc: `${step.usdc}` },
      transactions: { mint, transfer, swap: tx },
    };
  }
  return { missing: `no swap by the payee ${payee} of the PTSI received, or of less, for the pool's test USDC after the payment` };
}

/** What is wrong with the two people as stated. */
export function peopleProblems(payer: Person, payee: Person): string[] {
  const problems: string[] = [];
  for (const [role, person] of [["payer", payer], ["payee", payee]] as const) {
    if (!person?.name?.trim()) problems.push(`the ${role} has no name`);
    if (!person?.relation?.trim()) problems.push(`the ${role} has no stated relation to the author`);
  }
  if (!StrKey.isValidEd25519PublicKey(payer?.account ?? "") && !StrKey.isValidContract(payer?.account ?? "")) problems.push("the payer's account is not an address");
  if (!StrKey.isValidEd25519PublicKey(payee?.account ?? "")) problems.push("the payee's account is not a G address, which the swap needs");
  if (payer?.account === payee?.account) problems.push("the payer and the payee are one account");
  if (payer?.name?.trim().toLowerCase() === payee?.name?.trim().toLowerCase()) problems.push("the payer and the payee have one name");
  return problems;
}

export function paidProblems(record: PaidRecord, contracts: PaidContracts): string[] {
  if (record.network !== "testnet") return ["it is not of testnet"];
  const problems = peopleProblems(record.payer, record.payee);
  const { mint, transfer, swap } = record.transactions;
  for (const tx of [mint, transfer, swap]) {
    try {
      soundCall(tx);
    } catch (error) {
      problems.push((error as Error).message);
    }
  }
  if (problems.length > 0) return problems;
  const unique = [...new Map([mint, transfer, swap].map((tx) => [tx.hash, tx])).values()];
  const found = findChain(unique, record.payer.account, record.payee.account, contracts);
  if ("missing" in found) return [found.missing];
  if (found.how !== record.how) problems.push(`the transactions show ${found.how}, not ${record.how}`);
  for (const name of ["mint", "transfer", "swap"] as const) {
    if (found.transactions[name].hash !== record.transactions[name].hash) problems.push(`the ${name} recorded is not the one that fits`);
  }
  for (const [name, value] of Object.entries(found.amounts)) {
    if (record.amounts[name as keyof PaidAmounts] !== value) problems.push(`amounts.${name} is ${record.amounts[name as keyof PaidAmounts]}, and the transactions give ${value}`);
  }
  return problems;
}
