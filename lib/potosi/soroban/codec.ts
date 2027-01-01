/**
 * Pure translation between the contracts and the app: arguments, structs,
 * errors and events. No network here. Amounts are i128 with 7 decimals on
 * chain and bigint here, with no floating point in between.
 */
import { Address, StrKey, nativeToScVal, scValToNative, type SorobanEvent, type xdr } from "@stellar/stellar-sdk";
import type { AgentLimits, Balances, CloseClock, Effects, Health, Operation, Position, PositionState } from "../client";
import { ErrorCode, PotosiError, isPotosiError, type ErrorName } from "../errors";
import { DEFAULT_PARAMS, type Params } from "../params";
import type { Reserves } from "../pool";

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

const U64_MAX = 2n ** 64n - 1n;

/** The vault's `AgentLimits` struct: a map with its field names as symbols. */
export function encodeAgentLimits({ maxPerOp, maxPerDay, expiresAt }: AgentLimits): xdr.ScVal {
  for (const amount of [maxPerOp, maxPerDay]) {
    if (amount > I128_MAX || amount < I128_MIN) throw new PotosiError("MathOverflow");
  }
  if (!Number.isSafeInteger(expiresAt) || expiresAt < 0 || BigInt(expiresAt) > U64_MAX) {
    throw new PotosiError("InvalidAmount");
  }
  return nativeToScVal(
    { max_per_op: maxPerOp, max_per_day: maxPerDay, expires_at: BigInt(expiresAt) },
    { type: { max_per_op: ["symbol", "i128"], max_per_day: ["symbol", "i128"], expires_at: ["symbol", "u64"] } },
  );
}

export interface ContractCall {
  /** Which contract is called: the allowance goes to the bond, and dollars that are sent to their token. */
  contract: "vault" | "bond" | "ptsi";
  method: string;
  args: xdr.ScVal[];
  /** Whose signature the contract asks for. null when anyone may call it. */
  authorizer: string | null;
  /** Name of the event that contract emits when it succeeds. */
  event: string;
}

/** What a bond `approve` needs that the operation does not say. */
export interface Approval {
  /** The vault: it is the one that moves the bonds. */
  spender: string;
  /** Last ledger in which the allowance holds. */
  liveUntilLedger: number;
}

/** The contract call behind an operation. */
export function encodeOperation(operation: Operation, approval?: Approval): ContractCall {
  const call = (method: string, authorizer: string | null, event: string, args: xdr.ScVal[]): ContractCall => ({
    contract: "vault",
    method,
    args,
    authorizer,
    event,
  });
  switch (operation.kind) {
    case "deposit":
    case "mint":
    case "repay":
    case "withdraw": {
      const event = { deposit: "deposited", mint: "minted", repay: "repaid", withdraw: "withdrawn" }[operation.kind];
      const args = [encodeAddress(operation.user), encodeAmount(operation.amount)];
      return call(operation.kind, operation.user, event, args);
    }
    case "pay":
      return call("pay", operation.user, "paid", [
        encodeAddress(operation.user),
        encodeAddress(operation.to),
        encodeAmount(operation.amount),
      ]);
    case "send": {
      // SEP-41's `transfer(from, to, amount)`, which PTSI implements.
      const args = [encodeAddress(operation.user), encodeAddress(operation.to), encodeAmount(operation.amount)];
      return { contract: "ptsi", method: "transfer", args, authorizer: operation.user, event: "transfer" };
    }
    case "sell":
      return call("sell", operation.user, "sold", [encodeAddress(operation.user), encodeAmount(operation.bondAmount)]);
    case "redeem":
      return call("redeem", operation.caller, "redeemed", [
        encodeAddress(operation.caller),
        encodeAmount(operation.ptsiAmount),
      ]);
    case "redeem_from":
      return call("redeem_from", operation.caller, "redeemed_from", [
        encodeAddress(operation.caller),
        encodeAmount(operation.ptsiAmount),
        encodeAddress(operation.target),
      ]);
    case "exit":
      return call("exit", operation.caller, operation.target === null ? "redeemed" : "redeemed_from", [
        encodeAddress(operation.caller),
        encodeAmount(operation.ptsiAmount),
        // An `Option<Address>`: nothing is void.
        operation.target === null ? nativeToScVal(null) : encodeAddress(operation.target),
      ]);
    case "sync_freeze":
      // The one event that moves the user's money. Without a loss to book there is none.
      return call("sync_freeze", null, "loss_booked", [encodeAddress(operation.user)]);
    case "set_agent":
      return call("set_agent", operation.user, "agent_set", [
        encodeAddress(operation.user),
        encodeAddress(operation.agent),
        encodeAgentLimits(operation.limits),
      ]);
    case "revoke_agent":
      return call("revoke_agent", operation.user, "agent_revoked", [encodeAddress(operation.user)]);
    case "approve_topups": {
      if (approval === undefined) throw new TypeError("an allowance needs its spender and last ledger");
      const args = [
        encodeAddress(operation.user),
        encodeAddress(approval.spender),
        encodeAmount(operation.amount),
        nativeToScVal(approval.liveUntilLedger, { type: "u32" }),
      ];
      return { contract: "bond", method: "approve", args, authorizer: operation.user, event: "approve" };
    }
    case "agent_topup":
    case "agent_repay": {
      const event = operation.kind === "agent_topup" ? "agent_topped_up" : "agent_repaid";
      const args = [encodeAddress(operation.agent), encodeAddress(operation.user), encodeAmount(operation.amount)];
      return call(operation.kind, operation.agent, event, args);
    }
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

/** The vault's `over_limit_since`, which is nothing for a loan nobody reported, and the wait in its `config`. */
export function readCloseClock(since: unknown, config: unknown): CloseClock {
  return {
    since: since === null || since === undefined ? null : asNumber(since, "over_limit_since"),
    delaySecs: reader(config, "Config").int("close_delay_secs"),
  };
}

/** The most PTSI that one account may owe and that the vault may issue in all. */
export function readCaps(config: unknown): { account: bigint; total: bigint } {
  const { big } = reader(config, "Config");
  return { account: big("account_cap"), total: big("total_cap") };
}

export function readHealth(value: unknown): Health {
  const { big, flag } = reader(value, "Health");
  const bondsExpected = big("bonds_expected");
  const bondsHeld = big("bonds_held");
  const shortfall = big("shortfall");
  const missing = bondsExpected - bondsHeld - shortfall;
  return { bondsExpected, bondsHeld, shortfall, unbooked: missing > 0n ? missing : 0n, frozen: flag("frozen") };
}

/**
 * The reserves of the PTSI/USDC pair, named by what they hold. `get_reserves`
 * answers in the order of `token_0` and `token_1`, which the pair sorts by
 * address: PTSI can be either.
 */
export function readReserves(
  reply: { reserves: unknown; token0: unknown; token1: unknown },
  tokens: { ptsi: string; usdc: string },
): Reserves {
  const { reserves, token0, token1 } = reply;
  if (!Array.isArray(reserves) || reserves.length !== 2) throw unexpected("reserves");
  const first = asBigint(reserves[0], "reserve 0");
  const second = asBigint(reserves[1], "reserve 1");
  if (token0 === tokens.ptsi && token1 === tokens.usdc) return { ptsi: first, usdc: second };
  if (token0 === tokens.usdc && token1 === tokens.ptsi) return { ptsi: second, usdc: first };
  throw unexpected("tokens of the pair");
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
  // The first price contract has no such rule: an hour between reports came later.
  const hasGap = typeof value === "object" && value !== null && "min_report_gap_secs" in value;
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
    minReportGapSecs: hasGap ? int("min_report_gap_secs") : 0,
  };
}

/** The amount of a token's `transfer` event: the number alone, or beside the id of a muxed address. */
export function readTransferred(value: unknown): bigint {
  return typeof value === "bigint" ? value : reader(value, "transfer").big("amount");
}

/** The data of the desk's `bought` event. */
export function readBought(value: unknown): { usdc: bigint; bonds: bigint } {
  const { big } = reader(value, "Bought");
  return { usdc: big("usdc"), bonds: big("bonds") };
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

/** A daily counter as the vault stores it: it counts only on its own UTC day. */
interface DailyUse {
  day: number;
  used: bigint;
}

function readDailyUse(value: unknown): DailyUse {
  const { big, int } = reader(value, "DailyUse");
  return { day: int("day"), used: big("used") };
}

/** `agent_of`: the vault's `AgentGrant`, or null when the user named nobody. */
export function readAgentGrant(
  value: unknown,
): { agent: string; limits: AgentLimits; topups: DailyUse; repayments: DailyUse } | null {
  if (value === null || value === undefined) return null;
  const { agent, limits, topups, repayments } = asFields(value, "AgentGrant");
  if (typeof agent !== "string") throw unexpected("AgentGrant.agent");
  const { big, int } = reader(limits, "AgentLimits");
  return {
    agent,
    limits: { maxPerOp: big("max_per_op"), maxPerDay: big("max_per_day"), expiresAt: int("expires_at") },
    topups: readDailyUse(topups),
    repayments: readDailyUse(repayments),
  };
}

// ------------------------------------------------------------- lending pool

/** What Blend's `get_reserve` answers, as far as the app reads it. */
export interface PoolReserve {
  index: number;
  cFactor: bigint;
  lFactor: bigint;
  maxUtil: bigint;
  bRate: bigint;
  dRate: bigint;
  bSupply: bigint;
  dSupply: bigint;
}

export function readPoolReserve(value: unknown): PoolReserve {
  const { config, data } = asFields(value, "Reserve");
  const set = reader(config, "ReserveConfig");
  const now = reader(data, "ReserveData");
  return {
    index: set.int("index"),
    cFactor: BigInt(set.int("c_factor")),
    lFactor: BigInt(set.int("l_factor")),
    maxUtil: BigInt(set.int("max_util")),
    bRate: now.big("b_rate"),
    dRate: now.big("d_rate"),
    bSupply: now.big("b_supply"),
    dSupply: now.big("d_supply"),
  };
}

export function readPoolConfig(value: unknown): { oracle: string; status: number; minCollateral: bigint } {
  const { oracle, status, min_collateral } = asFields(value, "PoolConfig");
  if (typeof oracle !== "string") throw unexpected("PoolConfig.oracle");
  return { oracle, status: asNumber(status, "PoolConfig.status"), minCollateral: asBigint(min_collateral, "PoolConfig.min_collateral") };
}

/** Blend's `get_positions`: tokens of each reserve, keyed by the reserve's index. */
export function readPoolPositions(value: unknown) {
  const { collateral, liabilities } = asFields(value, "Positions");
  const amounts = (map: unknown, what: string) => {
    const fields = asFields(map, what);
    return (index: number) => (fields[index] === undefined ? 0n : asBigint(fields[index], what));
  };
  return { collateral: amounts(collateral, "Positions.collateral"), liabilities: amounts(liabilities, "Positions.liabilities") };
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

/** The token answers 100 when whoever sends has too little. From the vault the same number means that the vault is short of bonds. */
export function tokenError(error: unknown): unknown {
  return isPotosiError(error) && error.errorName === "VaultShort" ? new PotosiError("InsufficientBalance") : error;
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

/** Why a payment through Stellar's exchange failed, by the name its result has. */
const PATH_PAYMENT: Record<string, ErrorName> = {
  under_destmin: "BelowMinimum",
  too_few_offers: "NoOffers",
  offer_cross_self: "NoOffers",
  underfunded: "InsufficientBalance",
  not_authorized: "AccountFrozen",
  src_not_authorized: "AccountFrozen",
};

/** The reason in the result of a failed classic transaction, inside a fee bump or not. null when it is not one of those, and then the events say. */
export function classicFailure(result: xdr.TransactionResult | undefined): PotosiError | null {
  const [, why] = (JSON.stringify(result) ?? "").match(/"path_payment_strict_send":"(\w+)"/) ?? [];
  return why !== undefined && Object.hasOwn(PATH_PAYMENT, why) ? new PotosiError(PATH_PAYMENT[why]) : null;
}

/** The network's own authorization error in the diagnostics of a failed transaction, as it is usually written. */
export function authErrorOf(events: SorobanEvent[]): string | null {
  for (const { topics } of events) {
    const error = topics[1] as { type?: string; errorType?: string; value?: string } | undefined;
    if (topics[0] !== "error" || error?.type !== "system" || error.errorType !== "sceAuth") continue;
    return `Error(Auth, ${error.value?.replace(/^scec/, "") ?? "unknown"})`;
  }
  return null;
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

/** The data of one contract's event for a call, or null when it is not there. */
export function findEvent(events: SorobanEvent[], contractId: string, name: string): unknown {
  const event = events.find((item) => item.type === "contract" && item.contractId === contractId && item.topics[0] === name);
  return event === undefined ? null : event.data;
}

/**
 * The account after an operation: what it had before, moved by the amounts
 * the vault itself reports in its event. `withdrawPrice` is the mint price at
 * that moment, the one number a withdrawal uses and does not report.
 */
export function applyEvent(
  operation: Operation,
  before: AccountState,
  event: unknown,
  withdrawPrice: bigint | null,
): Outcome {
  const after: AccountState = { balances: { ...before.balances }, position: { ...before.position } };
  const { balances, position } = after;
  const plain = (priceUsed: bigint | null): Outcome => ({ after, fee: 0n, feeAsset: null, priceUsed });
  // Neither call says anything when there was nothing to do.
  if (event === null && (operation.kind === "sync_freeze" || operation.kind === "revoke_agent")) return plain(null);
  if (operation.kind === "send") {
    balances.ptsi -= readTransferred(event);
    return plain(null);
  }
  const { big } = reader(event, "event");
  // A grant or an allowance moves no money.
  if (operation.kind === "set_agent" || operation.kind === "revoke_agent" || operation.kind === "approve_topups") {
    return plain(null);
  }
  const amount = big("amount");

  switch (operation.kind) {
    case "deposit":
    case "agent_topup":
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
    case "agent_repay":
      balances.ptsi -= amount;
      position.debt -= amount;
      return plain(null);
    case "sync_freeze":
      // Missing bonds charged to the frozen user.
      position.collateral -= amount;
      return plain(null);
    case "sell":
      balances.bond -= amount;
      balances.ptsi += big("paid");
      return { after, fee: big("fee"), feeAsset: "PTSI", priceUsed: big("price") };
    case "redeem":
    case "redeem_from":
    case "exit":
      balances.ptsi -= amount;
      balances.bond += big("bonds");
      if (operation.kind !== "redeem" && operation.target === operation.caller) {
        position.collateral -= big("collateral_taken");
        position.debt -= big("debt_lowered");
      }
      return { after, fee: big("fee"), feeAsset: "BOND", priceUsed: big("price") };
  }
}

/** The account an operation is about, whoever signs it. */
export function subjectOf(operation: Operation): string {
  return "caller" in operation ? operation.caller : operation.user;
}

/** The change between two readings of the account an operation is about. */
export function buildEffects(operation: Operation, before: AccountState, outcome: Outcome): Effects {
  const { after } = outcome;
  const paid = operation.kind === "pay" || operation.kind === "send";
  return {
    subject: subjectOf(operation),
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
