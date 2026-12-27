/**
 * Which accounts of the vault are ours although nobody wrote their address
 * down, by what the network keeps of their transactions. Pure: no network.
 */
import { PRIVATE_UNTIL, type Decision, type VaultEvent } from "../../lib/potosi/accounts.ts";

/** What Horizon says about a transaction. */
export interface SentTransaction {
  source_account: string;
  fee_account: string;
  envelope_xdr: string;
}

/** Events that need the account's own permission. Anyone may cause the others. */
const OWN: readonly string[] = ["deposited", "minted", "paid", "repaid", "withdrawn", "sold", "agent_set", "agent_revoked"];

const LOOPBACK = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
export const isLocalSite = (origin: string) => LOOPBACK.test(origin);

/** The sites that the passkeys of a transaction signed for. The browser writes it in what is signed, and the page cannot change it. */
export function signedOrigins(envelopeXdr: string): string[] {
  const text = Buffer.from(envelopeXdr, "base64").toString("latin1");
  return [...text.matchAll(/"origin":"([^"]+)"/g)].map(([, origin]) => origin);
}

const isPasskey = (account: string) => account.startsWith("C");

/** What one transaction of an account shows, or null. */
export function shownBy(event: VaultEvent, transaction: SentTransaction, listed: ReadonlySet<string>): Decision | null {
  const { account, name, hash, time } = event;
  if (!OWN.includes(name)) return null;
  if (isPasskey(account)) {
    const origins = signedOrigins(transaction.envelope_xdr);
    const local = time < PRIVATE_UNTIL && origins.length > 0 && origins.every(isLocalSite);
    return local ? { account, by: "local", who: origins[0], hash } : null;
  }
  const who = [transaction.source_account, transaction.fee_account].find((address) => listed.has(address));
  return who === undefined ? null : { account, by: "sent", who, hash };
}

/** What is wrong with the recorded decisions, without asking the network. */
export function decisionProblems(decided: readonly Decision[], events: readonly VaultEvent[], listed: ReadonlySet<string>): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const { account, by, who, hash } of decided) {
    const own = events.filter((event) => event.account === account);
    const event = own.find((candidate) => candidate.hash === hash && OWN.includes(candidate.name));
    const sound =
      by === "local"
        ? isPasskey(account) && isLocalSite(who) && event !== undefined && event.time < PRIVATE_UNTIL
        : by === "sent"
          ? !isPasskey(account) && listed.has(who) && event !== undefined
          : by === "created" && listed.has(who) && own.length > 0 && /^[0-9a-f]{64}$/.test(hash);
    if (!sound) problems.push(`nothing recorded shows that ${account} is ours`);
    if (seen.has(account) || listed.has(account)) problems.push(`${account} is counted as ours twice`);
    seen.add(account);
  }
  return problems;
}

/** Whether the network's copy of the transaction still shows it. `created` is the operation's own creator and account. */
export function stillShown(decision: Decision, events: readonly VaultEvent[], transaction: SentTransaction, listed: ReadonlySet<string>): boolean {
  if (decision.by === "created") return transaction.source_account === decision.who && listed.has(decision.who);
  const event = events.find(({ account, hash, name }) => account === decision.account && hash === decision.hash && OWN.includes(name));
  const found = event && shownBy(event, transaction, listed);
  return found?.by === decision.by && found.who === decision.who;
}
