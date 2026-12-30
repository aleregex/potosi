/** What the proof page states, put together on the server so that it is in the HTML itself. */
import { cacheLife } from "next/cache";
import breakIt from "@/docs/evidence/break-it.json";
import judgeLoan from "@/docs/evidence/judge-loan.json";
import lastLoanRecord from "@/docs/evidence/last-loan.json";
import { parseBreakItRecord } from "@/lib/potosi/break-it-record";
import { resolveMode } from "@/lib/potosi/config";
import { loanFrom, type Loan } from "@/lib/potosi/loan";
import { TESTNET_DEPLOYMENT } from "@/lib/potosi/soroban/deployment";
import { readLastLoan } from "@/lib/potosi/soroban/last-loan";
import { notTooOld, readingLife } from "./reading";

/** The step of the recorded attacks that the page tells: its words in lib/i18n describe this one. */
const REFUSED = { attack: "thieving-agent", step: "the agent withdraws 1 bond of the owner" };

/** The page is worth more with a recorded loan than with a long wait for a live one. */
const PATIENCE_MS = 20_000;

export interface Shown {
  loan: Loan;
  /** Why the loan is a recorded one. null when it was read from the network. */
  recorded: "simulated" | "unread" | "none" | null;
  /** When it was read or recorded, in unix seconds. */
  time: number;
}

const kept = (recorded: Shown["recorded"]): Shown => ({
  loan: loanFrom(lastLoanRecord, TESTNET_DEPLOYMENT.vault),
  recorded,
  time: Math.floor(Date.parse(lastLoanRecord.recordedAt) / 1000),
});

/** The last loan on the network, or the recorded one and why. Never throws. */
export async function loanToShow(read = readLastLoan): Promise<Shown> {
  if (resolveMode() !== "testnet") return kept("simulated");
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLong = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("too long")), PATIENCE_MS);
  });
  try {
    const { loan, readAt } = await Promise.race([read({ timeoutMs: 8_000 }), tooLong]);
    return loan === null ? kept("none") : { loan, recorded: null, time: readAt };
  } catch {
    return kept("unread");
  } finally {
    clearTimeout(timer);
  }
}

/** Shared by the visitors: in the cache of the host, which every server instance reads. */
async function keptLoan(): Promise<Shown> {
  "use cache: remote";
  const shown = await loanToShow();
  cacheLife(readingLife(shown.recorded));
  return shown;
}

/**
 * The same, read at most every two minutes however many visitors there are, and never older than ten.
 * For a page that is made when it is asked for: one made ahead would keep what it read.
 */
export async function cachedLoan(): Promise<Shown> {
  return notTooOld(await keptLoan(), loanToShow);
}

/** The refused attempt that left a transaction. null when the record is of other contracts. */
export function refusedAttempt(): { hash: string; time: number } | null {
  const record = parseBreakItRecord(breakIt);
  if (record?.vault !== TESTNET_DEPLOYMENT.vault) return null;
  const step = record.attacks.find(({ id }) => id === REFUSED.attack)?.steps.find(({ label }) => label === REFUSED.step);
  return step?.kind === "failed-tx" ? { hash: step.hash, time: Math.floor(Date.parse(record.recordedAt) / 1000) } : null;
}

/** The request over the limit that `pnpm record:judge-loan` sent all the same, and the network stored as failed. */
export function overLimitAttempt(): { hash: string; time: number } | null {
  const sent = judgeLoan.transactions.find(({ name }) => name === "refused");
  return sent === undefined || sent.successful ? null : { hash: sent.hash, time: sent.closedAt };
}
