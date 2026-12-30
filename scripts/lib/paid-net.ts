/** Finds on testnet what `paid.ts` judges. It only reads: no key. */
import { fetchRecorded, hashesNaming } from "./ledger-record.ts";
import { findChain, paidProblems, peopleProblems, type PaidContracts, type PaidRecord, type Person } from "./paid.ts";

/** The record of the run between the two, read from the public ledger. Throws with the step that is missing. */
export async function recordPaid(payer: Person, payee: Person, contracts: PaidContracts): Promise<PaidRecord> {
  const wrong = peopleProblems(payer, payee);
  if (wrong.length > 0) throw new Error(wrong.join("; "));
  const hashes = await hashesNaming([contracts.vault, contracts.ptsi], [payer.account, payee.account]);
  const transactions = [];
  for (const hash of hashes) transactions.push(await fetchRecorded(hash));
  const found = findChain(transactions, payer.account, payee.account, contracts);
  if ("missing" in found) throw new Error(`${found.missing}. Looked at ${hashes.length} transactions of the last week or so`);
  const record: PaidRecord = {
    about:
      "PTSI used as a dollar on Stellar testnet: taken out of the vault, paid to a second account and swapped there for test USDC in the Soroswap pool. " +
      "Made by pnpm paid:record from the public ledger. Who the two are is as stated by whoever ran it: the ledger names accounts, not people.",
    network: "testnet",
    recordedAt: new Date().toISOString(),
    payer,
    payee,
    ...found,
  };
  const problems = paidProblems(record, contracts);
  if (problems.length > 0) throw new Error(problems.join("; "));
  return record;
}
