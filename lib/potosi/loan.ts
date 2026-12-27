/**
 * One whole loan, from the bonds set aside to the bonds free again, found in
 * the vault's events or in the record kept in docs/evidence. Pure: no network.
 */
import type { Activity } from "./activity";
import type { Address } from "./client";

/** What happens in a loan, in order. */
export const LOAN_STEPS = ["deposit", "mint", "repay", "withdraw"] as const;
export type LoanStepKind = (typeof LOAN_STEPS)[number];

export interface LoanStep {
  kind: LoanStepKind;
  /** Bonds for `deposit` and `withdraw`, dollars for the other two. */
  amount: bigint;
  /** Unix seconds of the ledger that applied it. */
  time: number;
  hash: string;
}

export interface Loan {
  account: Address;
  /** The four steps, in the order of `LOAN_STEPS`. */
  steps: LoanStep[];
}

/**
 * The loan that ended last among `items`, which come newest first. A loan is
 * four operations of one account in a row: bonds in, dollars out, the same
 * dollars back and the same bonds out. null when there is none.
 */
export function lastLoan(items: readonly Activity[]): Loan | null {
  const byAccount = new Map<Address, Activity[]>();
  for (const item of items) {
    if (item.account === null) continue;
    const own = byAccount.get(item.account);
    if (own) own.push(item);
    else byAccount.set(item.account, [item]);
  }
  for (const item of items) {
    if (item.kind !== "withdraw" || item.account === null) continue;
    const own = byAccount.get(item.account)!;
    const end = own.indexOf(item);
    const steps = own.slice(end, end + LOAN_STEPS.length).reverse();
    if (steps.length !== LOAN_STEPS.length || steps.some(({ kind }, index) => kind !== LOAN_STEPS[index])) continue;
    const [bondsIn, taken, returned, bondsOut] = steps.map(({ amount }) => amount);
    if (bondsIn !== bondsOut || taken !== returned) continue;
    return {
      account: item.account,
      steps: steps.map(({ amount, time, hash }, index) => ({ kind: LOAN_STEPS[index], amount: amount ?? 0n, time, hash })),
    };
  }
  return null;
}

/** A loan as `pnpm record:loan` keeps it. Amounts are integers with 7 decimals, written as strings. */
export interface LoanRecord {
  recordedAt: string;
  network: "testnet";
  vault: string;
  account: Address;
  steps: Array<{ kind: LoanStepKind; amount: string; time: number; hash: string }>;
}

export function recordOf({ account, steps }: Loan, vault: string, recordedAt: string): LoanRecord {
  return { recordedAt, network: "testnet", vault, account, steps: steps.map((step) => ({ ...step, amount: step.amount.toString() })) };
}

/** The loan in a record. Throws when it is not a whole one, made at this vault. */
export function loanFrom(record: unknown, vault: string): Loan {
  const { network, vault: madeAt, account, steps } = record as Partial<LoanRecord>;
  if (network !== "testnet" || madeAt !== vault) throw new Error("The recorded loan is of another vault.");
  const whole =
    typeof account === "string" &&
    steps?.length === LOAN_STEPS.length &&
    steps.every(({ kind, amount, time, hash }, index) => kind === LOAN_STEPS[index] && /^\d+$/.test(amount) && Number.isInteger(time) && /^[0-9a-f]{64}$/.test(hash));
  if (!whole) throw new Error("The recorded loan is not complete.");
  return { account, steps: steps.map((step) => ({ ...step, amount: BigInt(step.amount) })) };
}
