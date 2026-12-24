/**
 * Pure translation between the contracts and the app: arguments, structs,
 * errors and events. No network here. Amounts are i128 with 7 decimals on
 * chain and bigint here, with no floating point in between.
 */
import { Address, StrKey, nativeToScVal, scValToNative, type SorobanEvent, type xdr } from "@stellar/stellar-sdk";
import type { Balances, Effects, Health, Operation, Position, PositionState } from "../client";
import { ErrorCode, PotosiError, type ErrorName } from "../errors";
import { DEFAULT_PARAMS, type Params } from "../params";

// ---------------------------------------------------------------- arguments

const I128_MAX = 2n ** 127n - 1n;
const I128_MIN = -(2n ** 127n);

export function encodeAmount(value: bigint): xdr.ScVal {
  if (value > I128_MAX || value < I128_MIN) throw new PotosiError("MathOverflow");
  return nativeToScVal(value, { type: "i128" });
}

export function decodeAmount(value: xdr.ScVal): bigint {
  return asBigint(scValToNative(value), "amount");
}

export function isStellarAddress(text: string): boolean {
  return StrKey.isValidEd25519PublicKey(text) || StrKey.isValidContract(text);
}

export function encodeAddress(address: string): xdr.ScVal {
  if (!isStellarAddress(address)) throw new PotosiError("InvalidRecipient");
  return new Address(address).toScVal();
}

/** A SEP-40 asset as the price contract returns it: `["Other", "TBOND"]` or `["Stellar", "C…"]`. */
export function encodeAsset(asset: unknown): xdr.ScVal {
  const [kind] = readStrings(asset);
  return nativeToScVal(asset, { type: ["symbol", kind === "Stellar" ? "address" : "symbol"] });
}

export interface VaultCall {
  method: string;
  args: xdr.ScVal[];
  /** Whose signature the contract asks for. */
  authorizer: string;
  /** Name of the event the vault emits when it succeeds. */
  event: string;
}

/** The vault call behind an operation. Throws NotAvailable for the ones the deployed vault does not have. */
export function encodeOperation(operation: Operation): VaultCall {
  switch (operation.kind) {
    case "deposit":
    case "mint":
    case "repay":
    case "withdraw": {
      const event = { deposit: "deposited", mint: "minted", repay: "repaid", withdraw: "withdrawn" }[operation.kind];
      const args = [encodeAddress(operation.user), encodeAmount(operation.amount)];
      return { method: operation.kind, args, authorizer: operation.user, event };
    }
    case "pay":
      return {
        method: "pay",
        args: [encodeAddress(operation.user), encodeAddress(operation.to), encodeAmount(operation.amount)],
        authorizer: operation.user,
        event: "paid",
      };
    case "sell":
      return {
        method: "sell",
        args: [encodeAddress(operation.user), encodeAmount(operation.bondAmount)],
        authorizer: operation.user,
        event: "sold",
      };
    case "redeem":
      return {
        method: "redeem",
        args: [encodeAddress(operation.caller), encodeAmount(operation.ptsiAmount)],
        authorizer: operation.caller,
        event: "redeemed",
      };
    case "redeem_from":
      return {
        method: "redeem_from",
        args: [encodeAddress(operation.caller), encodeAmount(operation.ptsiAmount), encodeAddress(operation.target)],
        authorizer: operation.caller,
        event: "redeemed_from",
      };
    case "sync_freeze":
    case "set_agent":
    case "revoke_agent":
    case "approve_topups":
    case "agent_topup":
    case "agent_repay":
      throw new PotosiError("NotAvailable");
  }
}

// ------------------------------------------------------------------ structs

type Fields = Record<string, unknown>;

function unexpected(what: string): Error {
  return new TypeError(`unexpected contract reply: ${what}`);
}

function asBigint(value: unknown, what: string): bigint {
  if (typeof value !== "bigint") throw unexpected(what);
  return value;
}

function asNumber(value: unknown, what: string): number {
  const number = typeof value === "bigint" ? Number(value) : value;
  if (typeof number !== "number" || !Number.isSafeInteger(number)) throw unexpected(what);
  return number;
}

function asFields(value: unknown, what: string): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw unexpected(what);
  return value as Fields;
}

/** Reads the fields of one struct, naming the field that is wrong when one is. */
function reader(value: unknown, struct: string) {
  const fields = asFields(value, struct);
  return {
    big: (name: string) => asBigint(fields[name], `${struct}.${name}`),
    int: (name: string) => asNumber(fields[name], `${struct}.${name}`),
    flag: (name: string) => {
      if (typeof fields[name] !== "boolean") throw unexpected(`${struct}.${name}`);
      return fields[name];
    },
  };
}

export const readAmount = (value: unknown) => asBigint(value, "amount");
export const readInteger = (value: unknown) => asNumber(value, "integer");

const POSITION_STATES: readonly PositionState[] = ["active", "frozen", "closed"];

export function readPosition(value: unknown): Position {
  const { big, int } = reader(value, "Position");
  const state = POSITION_STATES[int("state")];
  if (state === undefined) throw unexpected("Position.state");
  return { collateral: big("collateral"), debt: big("debt"), state };
}

export function readHealth(value: unknown): Health {
  const { big, flag } = reader(value, "Health");
  const bondsExpected = big("bonds_expected");
  const bondsHeld = big("bonds_held");
  const shortfall = big("shortfall");
  const missing = bondsExpected - bondsHeld - shortfall;
  return { bondsExpected, bondsHeld, shortfall, unbooked: missing > 0n ? missing : 0n, frozen: flag("frozen") };
}

export interface Totals {
  collateral: bigint;
  debt: bigint;
  reserve: bigint;
  sold: bigint;
  surplus: bigint;
}

export function readTotals(value: unknown): Totals {
  const { big } = reader(value, "Totals");
  return {
    collateral: big("collateral"),
    debt: big("debt"),
    reserve: big("reserve"),
    sold: big("sold"),
    surplus: big("surplus"),
  };
}

/** The price contract's parameters, as the rules in pricing.ts take them. Fees belong to the vault. */
export function readPriceParams(value: unknown): Params {
  const { big, int } = reader(value, "Params");
  return {
    ...DEFAULT_PARAMS,
    ltvFreshBps: int("ltv_fresh_bps"),
    ltvAgedBps: int("ltv_aged_bps"),
    freshSecs: int("fresh_secs"),
    agedSecs: int("aged_secs"),
    pauseSecs: int("pause_secs"),
    maxDeviationBps: int("max_deviation_bps"),
    accrualRatePerDay: big("accrual_rate_per_day"),
    accrualCapSecs: int("accrual_cap_secs"),
    oracleMaxAgeSecs: int("oracle_max_age_secs"),
    oracleRangeBps: int("oracle_range_bps"),
    minOracles: int("min_oracles"),
    maxNavJumpBps: int("max_nav_jump_bps"),
  };
}

export function readReport(value: unknown): { nav: bigint; timestamp: number } {
  const { big, int } = reader(value, "NavPoint");
  return { nav: big("nav"), timestamp: int("timestamp") };
}

export function readStrings(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) throw unexpected("list of names");
  return value;
}

/** A price with `decimals` decimals as one with 7, rounded down like the price contract does. */
export function rescalePrice(price: bigint, decimals: number): bigint {
  if (decimals <= 7) return price * 10n ** BigInt(7 - decimals);
  return price / 10n ** BigInt(decimals - 7);
}

/** An oracle's `lastprice`, or null when it has nothing usable to say. */
export function readOraclePrice(value: unknown, decimals: number): { price: bigint; timestamp: number } | null {
  if (value === null || value === undefined) return null;
  try {
    const { big, int } = reader(value, "PriceData");
    return { price: rescalePrice(big("price"), decimals), timestamp: int("timestamp") };
  } catch {
    // The price contract drops a malformed reading too.
    return null;
  }
}

// ------------------------------------------------------------------- errors

/** Code 0 marks the client-side names, which no contract returns. */
const NAME_BY_CODE = new Map<number, ErrorName>(
  (Object.entries(ErrorCode) as Array<[ErrorName, number]>).filter(([, code]) => code !== 0).map(([name, code]) => [code, name]),
);

export function contractError(code: number): PotosiError {
  const name = NAME_BY_CODE.get(code);
  return name === undefined ? new PotosiError("TransactionRejected", `Contract error ${code}.`) : new PotosiError(name);
}

/** Maps the text a rejected simulation comes with, such as `HostError: Error(Contract, #4)`. */
export function hostError(text: string): PotosiError {
  // The first error is the one the call ended in; the event log below repeats inner ones.
  const [, type, code] = text.match(/Error\((\w+), #?(\w+)\)/) ?? [];
  if (type === "Contract") return contractError(Number(code));
  if (type === "Auth") return new PotosiError("NotAuthorized");
  if (type === "Context" && /require_auth|[Uu]nauthorized|authorization/.test(text)) return new PotosiError("NotAuthorized");
  return new PotosiError("TransactionRejected", type ? `The network said: ${type}, ${code}.` : undefined);
}

/** Finds why a transaction failed on chain in its diagnostic events. The last error is the outermost. */
export function failureFromEvents(events: SorobanEvent[]): PotosiError {
  let found: PotosiError | null = null;
  for (const { topics } of events) {
    if (topics[0] !== "error" && topics[0] !== "host_fn_failed") continue;
    const error = topics[1] as { type?: string; code?: number; errorType?: string } | undefined;
    if (error?.type === "contract" && typeof error.code === "number") found = contractError(error.code);
    else if (error?.type === "system" && error.errorType === "sceAuth") found = new PotosiError("NotAuthorized");
  }
  return found ?? new PotosiError("TransactionRejected");
}

// ------------------------------------------------------------------ effects

export interface AccountState {
  balances: Balances;
  position: Pick<Position, "collateral" | "debt">;
}

export interface Outcome {
  after: AccountState;
  fee: bigint;
  feeAsset: "PTSI" | "BOND" | null;
  priceUsed: bigint | null;
}

/** The data of the vault's own event for a call, or null when it is not there. */
export function findVaultEvent(events: SorobanEvent[], vault: string, name: string): unknown {
  const event = events.find((item) => item.type === "contract" && item.contractId === vault && item.topics[0] === name);
  return event === undefined ? null : event.data;
}

/**
 * The account after an operation: what it had before, moved by the amounts
 * the vault itself reports in its event. `withdrawPrice` is the mint price at
 * that moment, the one number a withdrawal uses and does not report.
 */
export function applyVaultEvent(
  operation: Operation,
  before: AccountState,
  event: unknown,
  withdrawPrice: bigint | null,
): Outcome {
  const { big } = reader(event, "event");
  const after: AccountState = { balances: { ...before.balances }, position: { ...before.position } };
  const { balances, position } = after;
  const plain = (priceUsed: bigint | null): Outcome => ({ after, fee: 0n, feeAsset: null, priceUsed });
  const amount = big("amount");

  switch (operation.kind) {
    case "deposit":
      balances.bond -= amount;
      position.collateral += amount;
      return plain(null);
    case "withdraw":
      balances.bond += amount;
      position.collateral -= amount;
      // Without debt the vault asks for no price.
      return plain(before.position.debt > 0n ? withdrawPrice : null);
    case "mint":
      balances.ptsi += amount;
      position.debt += amount;
      return plain(big("price"));
    case "pay":
      if (operation.to === operation.user) balances.ptsi += amount;
      position.debt += amount;
      return plain(big("price"));
    case "repay":
      balances.ptsi -= amount;
      position.debt -= amount;
      return plain(null);
    case "sell":
      balances.bond -= amount;
      balances.ptsi += big("paid");
      return { after, fee: big("fee"), feeAsset: "PTSI", priceUsed: big("price") };
    case "redeem":
    case "redeem_from":
      balances.ptsi -= amount;
      balances.bond += big("bonds");
      if (operation.kind === "redeem_from" && operation.target === operation.caller) {
        position.collateral -= big("collateral_taken");
        position.debt -= big("debt_lowered");
      }
      return { after, fee: big("fee"), feeAsset: "BOND", priceUsed: big("price") };
    default:
      throw new PotosiError("NotAvailable");
  }
}

/** The change between two readings of the account an operation is about. */
export function buildEffects(operation: Operation, before: AccountState, outcome: Outcome): Effects {
  const { after } = outcome;
  const paid = operation.kind === "pay";
  return {
    subject: "caller" in operation ? operation.caller : operation.user,
    bondDelta: after.balances.bond - before.balances.bond,
    ptsiDelta: after.balances.ptsi - before.balances.ptsi,
    collateralDelta: after.position.collateral - before.position.collateral,
    debtDelta: after.position.debt - before.position.debt,
    fee: outcome.fee,
    feeAsset: outcome.feeAsset,
    priceUsed: outcome.priceUsed,
    paidTo: paid ? operation.to : null,
    paidAmount: paid ? operation.amount : 0n,
  };
}

// -------------------------------------------------------------- persistence

/** JSON with bigints, for receipts kept in sessionStorage. */
export function toJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => (typeof item === "bigint" ? { $bigint: item.toString() } : item));
}

export function fromJson(text: string): unknown {
  return JSON.parse(text, (_key, item: unknown) => {
    if (typeof item !== "object" || item === null || !("$bigint" in item)) return item;
    return BigInt(item.$bigint as string);
  });
}
