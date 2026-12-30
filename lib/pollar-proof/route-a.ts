/**
 * Development only: can a wallet signed in through Pollar sign this app's calls?
 *
 * Route A: the wallet is the source of the transaction. The app's own testnet
 * client builds, simulates and assembles it. Pollar signs it when it manages the
 * wallet, or the visitor's own wallet does, and Pollar sends it. What came back is kept as it came, for the table of app/[lang]/dev/pollar.
 */
import { FeeBumpTransaction, Networks, TransactionBuilder, type SorobanEvent, type Transaction } from "@stellar/stellar-sdk";
import type { PollarClient, WalletInfo } from "@pollar/core";
import type { Address } from "@/lib/potosi/client";
import type { Confirmed, Invocation, SorobanNetwork } from "@/lib/potosi/soroban/network";
import type { Signers } from "@/lib/potosi/soroban/signer";
import type { LedgerFee } from "./testnet";

/** The part of the Pollar client that is used here. */
export type PollarSigner = Pick<PollarClient, "signTx" | "submitTx">;

/** What one press of a button showed. */
export interface Attempt {
  route: "A";
  /** How the person signed in, and so who holds the key. */
  signIn: string;
  address: Address;
  call: string;
  signed: boolean;
  /** Seconds `signTx` took, with the time the person took to confirm, or to use the passkey, when Pollar asked. */
  signingSecs: number | null;
  /** What `signTx` said of the fee. null when it said nothing: with an own wallet Pollar decides at `submitTx`. */
  saidSponsored: boolean | null;
  /** The most the transaction offered to pay, in stroops. A fee cap has to be above it. */
  maxFee: string | null;
  hash: string | null;
  /** What the ledger says of the fee. null while it has not been read. */
  fee: LedgerFee | null;
  /** The error object as it came, as JSON. */
  error: string | null;
}

/**
 * How the person signed in and whose wallet it is, in the words of the table.
 * A passkey sign-in gets a wallet managed by Pollar, like Google's. What differs is
 * that by default the passkey also approves each signature (`passkeySigns`).
 */
export function signInOf({ custody, provider }: Pick<WalletInfo, "custody" | "provider">, passkeySigns = false): string {
  if (custody === "internal") return `${provider ?? "unknown"} (wallet managed by Pollar${passkeySigns ? ", each signature approved with the passkey" : ""})`;
  if (custody === "external") return `own wallet (${provider ?? "unknown"})`;
  return `${custody} (${provider ?? "unknown"})`;
}

/** Long enough for a person to read a confirmation. */
const VALID_SECS = 300;

/** An outcome of Pollar's that is not the one hoped for. It comes as a value, not as an exception. */
export class PollarRefusal extends Error {
  constructor(
    readonly step: "signTx" | "submitTx",
    readonly outcome: unknown,
  ) {
    super(`${step} did not succeed`);
  }
}

/** An error as text with nothing lost: an `Error` alone turns into `{}` as JSON. */
export function asItCame(error: unknown): string {
  const plain = (value: unknown): unknown => {
    if (typeof value === "bigint") return value.toString();
    if (value instanceof PollarRefusal) return { step: value.step, outcome: value.outcome };
    if (value instanceof Error) return { ...value, name: value.name, message: value.message, cause: value.cause };
    return value;
  };
  return JSON.stringify(error, (_, value: unknown) => plain(value)) ?? String(error);
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

/** Thrown where the app would sign, to take the transaction out before it is sent. */
class Assembled extends Error {
  constructor(readonly transaction: Transaction) {
    super("assembled");
  }
}

/** The transaction the app would hand to a wallet: built, simulated and assembled by its own client. */
export async function assemble(
  network: SorobanNetwork,
  address: Address,
  invocation: Invocation,
  beforeSending?: (events: SorobanEvent[]) => void,
): Promise<Transaction> {
  const stop = async (transaction: Transaction) => {
    throw new Assembled(transaction);
  };
  try {
    await network.invoke({ address, validSecs: VALID_SECS, sign: stop }, invocation, beforeSending);
  } catch (error) {
    if (error instanceof Assembled) return error.transaction;
    throw error;
  }
  throw new Error("The transaction was sent before Pollar signed it.");
}

/** Whether the signed envelope holds the transaction that was asked for, inside a fee bump or not. */
export function signsTheSame(asked: Transaction, signedXdr: string): boolean {
  const signed = TransactionBuilder.fromXdr(signedXdr, Networks.TESTNET);
  const inner = signed instanceof FeeBumpTransaction ? signed.innerTransaction : signed;
  return hex(inner.hash()) === hex(asked.hash());
}

export interface RouteAOptions {
  network: SorobanNetwork;
  pollar: PollarSigner;
  address: Address;
  signIn: string;
  readFee: (hash: string) => Promise<LedgerFee | null>;
  now?: () => number;
}

/** Runs one call of the app with Pollar as its signer. Never throws: a failure is part of the answer. */
export async function tryRouteA(call: string, options: RouteAOptions, work: (signers: Signers) => Promise<unknown>): Promise<Attempt> {
  const { network, pollar, address, signIn, readFee, now = () => performance.now() } = options;
  const attempt: Attempt = { route: "A", signIn, address, call, signed: false, signingSecs: null, saidSponsored: null, maxFee: null, hash: null, fee: null, error: null };

  async function send(invocation: Invocation, beforeSending?: (events: SorobanEvent[]) => void): Promise<Confirmed> {
    const transaction = await assemble(network, address, invocation, beforeSending);
    attempt.maxFee = transaction.fee;

    const start = now();
    const signed = await pollar.signTx(transaction.toXdr()).finally(() => {
      attempt.signingSecs = (now() - start) / 1000;
    });
    if (signed.status !== "signed") throw new PollarRefusal("signTx", signed);
    attempt.signed = true;
    attempt.saidSponsored = signed.sponsored ?? null;
    if (!signsTheSame(transaction, signed.signedXdr)) throw new Error("Another transaction came back signed. It was not sent.");

    const sent = await pollar.submitTx(signed.signedXdr, signed.submissionToken === undefined ? undefined : { submissionToken: signed.submissionToken });
    if ("hash" in sent && sent.hash) attempt.hash = sent.hash;
    if (sent.status !== "success" && sent.status !== "pending") throw new PollarRefusal("submitTx", sent);
    return network.confirm(sent.hash, Number(transaction.timeBounds?.maxTime));
  }

  try {
    await work((asked) => (asked === address ? { address, dryRun: (invocation) => network.dryRun(address, invocation), send } : null));
  } catch (error) {
    attempt.error = asItCame(error);
  }
  // A transaction that failed on the ledger was paid for too.
  if (attempt.hash !== null) attempt.fee = await readFee(attempt.hash).catch(() => null);
  return attempt;
}

const yesNo = (value: boolean) => (value ? "yes" : "no");

export const COLUMNS = ["Sign-in used", "Route", "Call", "Signed", "Sponsored", "Transaction", "Signing", "Fee offered", "Error"] as const;

/** One row of the table, in the order of `COLUMNS`. */
export function rowOf({ route, signIn, address, call, signed, signingSecs, saidSponsored, maxFee, hash, fee, error }: Attempt): string[] {
  const paid = fee === null ? null : `${yesNo(fee.payer !== address)} (ledger: ${fee.feeBump ? "fee bump, " : ""}${fee.charged} stroops paid by ${fee.payer})`;
  const said = saidSponsored === null ? "unknown" : `${yesNo(saidSponsored)} (signTx said so; not read from the ledger)`;
  return [
    signIn,
    route,
    call,
    yesNo(signed),
    paid ?? (signed ? said : "-"),
    hash ?? "-",
    signingSecs === null ? "-" : `${signingSecs.toFixed(1)} s`,
    maxFee === null ? "-" : `${maxFee} stroops`,
    error ?? "-",
  ];
}

/** The table as Markdown, to paste somewhere else. */
export function tableText(attempts: Attempt[]): string {
  const line = (cells: readonly string[]) => `| ${cells.map((cell) => cell.replaceAll("|", "\\|").replaceAll("\n", " ")).join(" | ")} |`;
  return [line(COLUMNS), line(COLUMNS.map(() => "---")), ...attempts.map((attempt) => line(rowOf(attempt)))].join("\n");
}
