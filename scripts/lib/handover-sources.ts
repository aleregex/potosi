/**
 * The rules of scripts/handover-sources.ts: whether the stand-in price sources
 * can get a new admin, and what the repository records afterwards. No network.
 */
import { StrKey } from "@stellar/stellar-sdk";
import type { Source } from "./report-nav.ts";

/** What was found before anything is sent. null stands for "not there". */
export interface Facts {
  /** The address given for the new admin. */
  newAdmin: string;
  /** Whether that account exists on testnet, so that it can pay its fees. */
  funded: boolean;
  /** The admin of each product contract, and the bond's issuer. */
  productAdmins: Record<string, string>;
  reporter: string;
  /** The addresses the CLI's identities stand for. */
  issuerIdentity: string | null;
  sourcesIdentity: string | null;
  /** The sources the price contract reads, and the recorded ones. */
  reads: string[];
  recorded: string[];
  /** Age of the oldest reading, which the new sources start with. */
  oldestReadingSecs: number;
  maxAgeSecs: number;
}

/** Every reason not to go on, in words. Empty when there is none. */
export function problems(facts: Facts): string[] {
  const { newAdmin, productAdmins, issuerIdentity, sourcesIdentity } = facts;
  if (!StrKey.isValidEd25519PublicKey(newAdmin)) {
    // Not repeated: somebody may have pasted the wrong one of the two keys.
    return ["--new-admin is not a public address (G...). Never pass a secret key"];
  }
  const found: string[] = [];
  const administers = Object.keys(productAdmins).filter((name) => productAdmins[name] === newAdmin);
  if (administers.length > 0) found.push(`the new admin already controls: ${administers.join(", ")}. It must be able to do nothing else`);
  if (newAdmin === facts.reporter) found.push("the new admin is the reporter of the price contract. The two keys must differ");
  if (!facts.funded) found.push("the new admin's account does not exist on testnet: fund it with Friendbot");
  if (issuerIdentity === null || issuerIdentity !== productAdmins.price) {
    found.push("the CLI's identity potosi-issuer is not the admin of the price contract");
  }
  if (sourcesIdentity !== newAdmin) {
    found.push("the CLI's identity potosi-sources is not the new admin. It signs the first reading of each new source");
  }
  if (facts.reads.join() !== facts.recorded.join()) found.push("the price contract does not read the sources that deployments/testnet.json records");
  // Fifteen minutes are more than the handover takes.
  if (facts.oldestReadingSecs > facts.maxAgeSecs - 900) found.push("the readings are about to expire: run node scripts/report-nav.ts --once first");
  return found;
}

export interface Handover {
  newAdmin: string;
  /** The new contracts, in the order of the recorded ones. */
  contractIds: string[];
  /** The transaction that pointed the price contract at them. */
  setOracles: string;
}

interface Deployment {
  accounts: Record<string, string>;
  price: { transactions?: Record<string, string> };
  testOracles: Source[];
  superseded: { contracts: unknown[] };
}

/** deployments/testnet.json after the handover. The old sources are kept under `superseded`. */
export function recordHandover(text: string, { newAdmin, contractIds, setOracles }: Handover): string {
  const found = JSON.parse(text) as Deployment;
  if (contractIds.length !== found.testOracles.length) throw new Error("one new contract is needed for each source");
  const after = {
    ...found,
    accounts: { ...found.accounts, sources: newAdmin },
    price: { ...found.price, transactions: { ...found.price.transactions, setOracles } },
    testOracles: found.testOracles.map((source, index) => ({ ...source, contractId: contractIds[index] })),
    superseded: { ...found.superseded, contracts: [{ testOracles: found.testOracles }, ...found.superseded.contracts] },
  };
  return `${JSON.stringify(after, null, 2)}\n`;
}

/** Puts the new addresses where a document names the old ones. */
export function renameSources(text: string, before: string[], after: string[]): string {
  return before.reduce((changed, id, index) => changed.replaceAll(id, after[index]), text);
}
