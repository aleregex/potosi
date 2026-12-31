/**
 * docs/evidence/admin-signers.json: who holds the three keys of the testnet
 * admin account, and the transaction that added them. Pure: no network.
 */
import { Keypair, Networks, StrKey, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { notTwoOfThree, type AccountSigners } from "./admin-two-of-three.ts";

export const ADMIN_FILE = "docs/evidence/admin-signers.json";

export interface Holder {
  key: string;
  /** A name, a handle or a neutral label such as "signer 2", as stated on the command line. */
  who: string;
  /** Their relation to the author, as stated on the command line. */
  relation: string;
}

export interface AdminRecord {
  about: string;
  network: "testnet";
  account: string;
  signers: Holder[];
  recordedAt: string;
  /** The `set-options` transaction that added the two keys and set the thresholds. */
  transaction: { hash: string; createdAt: string; envelopeXdr: string };
}

/** `G...:name:relation`. The relation may hold colons. */
export function parseHolder(text: string): Holder {
  const [key = "", who = "", ...rest] = text.split(":");
  const holder = { key: key.trim(), who: who.trim(), relation: rest.join(":").trim() };
  if (!StrKey.isValidEd25519PublicKey(holder.key) || !holder.who || !holder.relation) throw new Error(`--holder takes "<public key>:<name, handle or label>:<relation to the author>", not "${text}"`);
  return holder;
}

/** Why the holders are not the three that sign for the account now. */
export function holderProblems(holders: readonly Holder[], account: AccountSigners): string[] {
  const active = account.signers.filter(({ weight }) => weight > 0).map(({ key }) => key);
  const named = holders.map(({ key }) => key);
  const problems = named.length === 3 && new Set(named).size === 3 ? [] : ["three different keys need a holder each"];
  problems.push(...active.filter((key) => !named.includes(key)).map((key) => `the signer ${key} has no holder named`));
  problems.push(...named.filter((key) => !active.includes(key)).map((key) => `${key} does not sign for the account`));
  return problems;
}

/** What the envelope of the transaction itself says, against the record. */
function transactionProblems({ account, signers, transaction }: AdminRecord): string[] {
  const found = TransactionBuilder.fromXdr(transaction.envelopeXdr, Networks.TESTNET);
  if (!(found instanceof Transaction)) return ["the transaction is a fee bump"];
  const problems: string[] = [];
  const hash = found.hash();
  if (Buffer.from(hash).toString("hex") !== transaction.hash) problems.push("the envelope's hash is not the recorded one");
  if (!found.signatures.some(({ signature }) => Keypair.fromPublicKey(account).verify(hash, signature.value))) problems.push("the admin's key did not sign it");
  const added: string[] = [];
  const thresholds: Record<string, number> = {};
  for (const operation of found.operations) {
    if (operation.type !== "setOptions" || (operation.source ?? found.source) !== account) return [...problems, "it does something other than set the admin's options"];
    const { signer, lowThreshold, medThreshold, highThreshold, masterWeight } = operation;
    if (masterWeight !== undefined) problems.push("it changes the weight of the admin's own key");
    if (signer && "ed25519PublicKey" in signer && signer.ed25519PublicKey && signer.weight === 1) added.push(signer.ed25519PublicKey);
    for (const [name, value] of Object.entries({ low: lowThreshold, medium: medThreshold, high: highThreshold })) if (value !== undefined) thresholds[name] = Number(value);
  }
  const others = signers.map(({ key }) => key).filter((key) => key !== account);
  if (added.sort().join() !== others.sort().join()) problems.push("it does not add the two other recorded keys with weight 1");
  if (!(thresholds.low === 2 && thresholds.medium === 2 && thresholds.high === 2)) problems.push("it does not set the three thresholds to 2");
  return problems;
}

export function adminProblems(record: AdminRecord, admin: string): string[] {
  if (record.network !== "testnet") return ["it is not of testnet"];
  const problems: string[] = [];
  if (record.account !== admin) problems.push(`it is about ${record.account}, not the deployed admin ${admin}`);
  const keys = record.signers.map(({ key }) => key);
  if (keys.length !== 3 || new Set(keys).size !== 3) problems.push("it does not name three different keys");
  if (!keys.includes(record.account)) problems.push("the admin's own key has no holder");
  for (const { key, who, relation } of record.signers) {
    if (!StrKey.isValidEd25519PublicKey(key)) problems.push(`${key} is not a public key`);
    if (!who?.trim() || !relation?.trim()) problems.push(`${key} has no holder or no stated relation`);
  }
  if (Number.isNaN(Date.parse(record.transaction?.createdAt))) problems.push("the transaction has no date");
  if (problems.length > 0) return problems;
  return transactionProblems(record);
}

/** The signers testnet shows now, against the record. */
export function liveSignerProblems(record: AdminRecord, account: AccountSigners): string[] {
  return [...notTwoOfThree(account), ...holderProblems(record.signers, account)];
}
