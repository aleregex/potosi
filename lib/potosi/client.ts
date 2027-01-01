/**
 * PotosiClient is the single door between the app and the protocol.
 * `MockClient` implements it in memory. `SorobanClient` will implement it
 * against the deployed contracts. Screens only ever talk to this interface.
 *
 * Amounts and prices are bigint with 7 decimals. Times are unix seconds.
 */
import type { ActivityFeed, Usage } from "./activity";
import type { Bridge } from "./bridge";
import type { Desk, Purchase } from "./desk";
import type { Lending, LendingAction, LendingChange, LendingReceipt } from "./lending";
import { PotosiError, type ErrorName } from "./errors";
import type { ExchangeKind, ExchangeQuote, ExchangeReceipt } from "./exchange";
import type { ExitTerms } from "./exiting";
import type { OracleReading } from "./pricing";

export type Address = string;
export type Mode = "mock" | "testnet" | "mainnet";
export type PositionState = "active" | "frozen" | "closed";

export interface Position {
  /** Bonds deposited. */
  collateral: bigint;
  /** PTSI owed. */
  debt: bigint;
  state: PositionState;
}

/** The wait before a loan over the close line can be closed. `closeTerms` says what it means at a moment. */
export interface CloseClock {
  /** When the loan was reported over the line, or null. It can be on for a loan that is under the line again. */
  since: number | null;
  delaySecs: number;
}

export interface Balances {
  bond: bigint;
  ptsi: bigint;
}

export interface PriceInfo {
  /** Ledger time of this reading. */
  now: number;
  /** Last official value and when it was reported. */
  nav: bigint;
  navTimestamp: number;
  navAccrued: bigint;
  oracles: OracleReading[];
  /** null when too few oracles are valid. */
  oracleMedian: bigint | null;
  /** null when minting cannot be priced; `mintPriceError` says why. */
  mintPrice: bigint | null;
  mintPriceError: ErrorName | null;
  /** Dollars the vault pays for one bond, before its fee. null when it does not buy: `mintPriceError`, or `maxLtvBps` 0. */
  sellPrice: bigint | null;
  /** Dollars one bond costs in PTSI, before the fee. null when nothing can be swapped; `redeemPriceError` says why. */
  redeemPrice: bigint | null;
  redeemPriceError: ErrorName | null;
  stalenessSecs: number;
  /** 0 means new minting is paused. */
  maxLtvBps: number;
  /** The rule the official value grows by between two reports, as the price contract has it. */
  accrual: Accrual;
}

export interface Accrual {
  /** Growth per day, per unit of official value, with 7 decimals. */
  ratePerDay: bigint;
  /** Growth stops after this long without a report. */
  capSecs: number;
}

/** One official value of the bond. */
export interface OfficialValue {
  nav: bigint;
  /** The report's own time, which accrual is counted from. */
  timestamp: number;
  /** When it came into force. */
  since: number;
}

/** The official values the network can still tell, oldest first and never empty. */
export interface ValueHistory {
  values: OfficialValue[];
  now: number;
}

export interface Limit {
  /** Largest debt this position may hold right now. */
  maxDebt: bigint;
  /** How much more can be minted or paid. */
  available: bigint;
  /** Value of the collateral in dollars at the mint price (0 when unpriced). */
  collateralValue: bigint;
  /** True when the debt is above the limit because the data aged. */
  overLimit: boolean;
}

export interface Health {
  bondsExpected: bigint;
  bondsHeld: bigint;
  /** Losses that were written off and that nothing has paid for. */
  shortfall: bigint;
  /**
   * Bonds missing that nobody has paid for yet. While it is above zero no bonds
   * leave the vault and no PTSI is issued.
   */
  unbooked: bigint;
  /** True when the issuer froze the vault itself. */
  frozen: boolean;
}

/**
 * What a user allows their agent. The amounts apply to top-ups, in bonds, and
 * separately to repayments, in PTSI: each has its own daily counter.
 */
export interface AgentLimits {
  /** Largest amount of one operation. */
  maxPerOp: bigint;
  /** Largest sum in one UTC day. At least `maxPerOp`. */
  maxPerDay: bigint;
  /** Unix seconds of the last second the agent can act. */
  expiresAt: number;
}

/** The helper a user has named, as the vault and the bond have it now. */
export interface AgentStatus {
  agent: Address;
  limits: AgentLimits;
  /** Bonds added today (UTC). */
  addedToday: bigint;
  /** PTSI paid back today (UTC). */
  repaidToday: bigint;
  /** Bonds the vault may still take from the wallet. 0 once the allowance has expired. */
  allowance: bigint;
}

/** The PTSI/USDC pool on Soroswap, or why there is none to read. */
export type MarketPrice =
  | {
      available: true;
      /** What the pool holds. */
      ptsiReserve: bigint;
      usdcReserve: bigint;
      /** USDC for one PTSI at the middle of the pool, with no fee. */
      price: bigint;
      /** Distance of the price from 1 in basis points, negative when PTSI is cheap. */
      deviationBps: number;
      /** False when the price is more than 100 basis points from 1. */
      ok: boolean;
      /** Address of the pool's contract. */
      pool: string;
    }
  | { available: false };

export type Operation =
  | { kind: "deposit"; user: Address; amount: bigint }
  | { kind: "mint"; user: Address; amount: bigint }
  | { kind: "repay"; user: Address; amount: bigint }
  | { kind: "withdraw"; user: Address; amount: bigint }
  | { kind: "pay"; user: Address; to: Address; amount: bigint }
  | { kind: "send"; user: Address; to: Address; amount: bigint }
  | { kind: "sell"; user: Address; bondAmount: bigint }
  | { kind: "redeem"; caller: Address; ptsiAmount: bigint }
  | { kind: "redeem_from"; caller: Address; ptsiAmount: bigint; target: Address }
  /** `redeem`, or `redeem_from` with a target, without asking the price sources. */
  | { kind: "exit"; caller: Address; ptsiAmount: bigint; target: Address | null }
  | { kind: "sync_freeze"; user: Address }
  | { kind: "set_agent"; user: Address; agent: Address; limits: AgentLimits }
  | { kind: "revoke_agent"; user: Address }
  /** The bond allowance the vault spends in `agent_topup`. It is a call on the bond, not on the vault. */
  | { kind: "approve_topups"; user: Address; amount: bigint; expiresAt: number }
  | { kind: "agent_topup"; agent: Address; user: Address; amount: bigint }
  | { kind: "agent_repay"; agent: Address; user: Address; amount: bigint };

export type OperationKind = Operation["kind"];

/** What an operation changes for the account it is about. Deltas are signed. */
export interface Effects {
  /** The account the deltas refer to (the user, or the caller of a redemption). */
  subject: Address;
  bondDelta: bigint;
  ptsiDelta: bigint;
  collateralDelta: bigint;
  debtDelta: bigint;
  /** Fee charged, in `feeAsset` units. 0 when there is none. */
  fee: bigint;
  feeAsset: "PTSI" | "BOND" | null;
  /** Price the operation was computed at, when it used one. */
  priceUsed: bigint | null;
  /** PTSI delivered to a third party by `pay`. */
  paidTo: Address | null;
  paidAmount: bigint;
}

export interface Receipt {
  operation: Operation;
  signer: Address;
  effects: Effects;
  /** Transaction hash. In mock mode it starts with "sim-" and is not on any network. */
  hash: string;
  /** Bonds that a swap took from the loan it named. Only the simulation says it here: on the network it is in the event. */
  takenFromTarget?: bigint;
  simulated: boolean;
  /** Ledger time at which it was applied. */
  time: number;
  /** Explorer link when the transaction is real. */
  explorerUrl: string | null;
}

/** PTSI against a cap. */
export interface Used {
  cap: bigint;
  used: bigint;
}

export interface Standing {
  account: Used;
  /** Every debt, and the PTSI that the vault paid for bonds. */
  total: Used;
  /** The most PTSI that both caps still leave to this account, whatever its bonds allow. */
  room: bigint;
  /** Whether the account can hold the bond, which is a classic asset there. */
  trustsBond: boolean;
  /** The same for Circle's USDC. */
  trustsUsdc: boolean;
  /** Circle's USDC in the wallet. */
  usdc: bigint;
}

export interface PotosiClient {
  readonly mode: Mode;
  /** The key that signs. A call only passes authorization for this address. */
  readonly signer: Address;
  /** A client for the same network signing with another key. */
  as(signer: Address): PotosiClient;

  /** Dry run: what `submit` would do, or the PotosiError it would be rejected with. Changes nothing. */
  simulate(operation: Operation): Promise<Effects>;
  /** Applies the operation atomically. Rejects with a PotosiError and no state change. */
  submit(operation: Operation): Promise<Receipt>;

  deposit(user: Address, amount: bigint): Promise<Receipt>;
  mint(user: Address, amount: bigint): Promise<Receipt>;
  repay(user: Address, amount: bigint): Promise<Receipt>;
  withdraw(user: Address, amount: bigint): Promise<Receipt>;
  /** Borrows `amount` and delivers it to somebody else: it is owed, and the dollars held stay. */
  pay(user: Address, to: Address, amount: bigint): Promise<Receipt>;
  /** Moves dollars that the account holds to somebody else. The token's own transfer: no debt, no bond and no price take part. */
  send(user: Address, to: Address, amount: bigint): Promise<Receipt>;
  sell(user: Address, bondAmount: bigint): Promise<Receipt>;
  /** Redeems against the reserve only. */
  redeem(caller: Address, ptsiAmount: bigint): Promise<Receipt>;
  /** Redeems what the reserve cannot cover against `target`, a position with debt above 80% of its collateral value. */
  redeemFrom(caller: Address, ptsiAmount: bigint, target: Address): Promise<Receipt>;
  /** The way out that no price source, reporter or price admin can stop. Without a `target` it is paid from the reserve alone. */
  exit(caller: Address, ptsiAmount: bigint, target?: Address | null): Promise<Receipt>;
  syncFreeze(user: Address): Promise<Receipt>;
  /** Replaces any earlier agent and starts its counters from zero. */
  setAgent(user: Address, agent: Address, limits: AgentLimits): Promise<Receipt>;
  revokeAgent(user: Address): Promise<Receipt>;
  /**
   * Lets the vault take up to `amount` bonds from the wallet until `expiresAt`,
   * for the agent's top-ups. Signed once by the user. Zero takes it back.
   */
  approveTopups(user: Address, amount: bigint, expiresAt: number): Promise<Receipt>;
  agentTopup(agent: Address, user: Address, amount: bigint): Promise<Receipt>;
  agentRepay(agent: Address, user: Address, amount: bigint): Promise<Receipt>;

  position(user: Address): Promise<Position>;
  /** Whether somebody reported the loan of `user` over the close line, and the wait that the vault has. */
  closeClock(user: Address): Promise<CloseClock>;
  balances(address: Address): Promise<Balances>;
  /** The vault's caps and how much of them is used, where they are small enough to meet: on mainnet. null anywhere else. */
  standing(user: Address): Promise<Standing | null>;
  /** Lets this client's account hold the bond, where that needs a trustline: on mainnet. */
  trustBond(): Promise<void>;
  /** What the network gives now for `amount`, on mainnet. Changes nothing. */
  quoteExchange(user: Address, kind: ExchangeKind, amount: bigint): Promise<ExchangeQuote>;
  /**
   * Gives exactly what was quoted and never gets less than `quote.least`. An
   * asset that the account does not accept yet is accepted first, with a
   * signature of its own: `onStep` is told when each of the two starts.
   */
  exchange(user: Address, quote: ExchangeQuote, onStep?: (step: "trust" | "exchange") => void): Promise<ExchangeReceipt>;
  price(): Promise<PriceInfo>;
  limit(user: Address): Promise<Limit>;
  /** The most bonds `user` can take back to the wallet right now: all of them without a debt, else those the debt does not need. */
  withdrawable(user: Address): Promise<bigint>;
  health(): Promise<Health>;
  /** What `exit` charges now, beside what `redeem` does, and the bonds there are to pay with. */
  exitTerms(): Promise<ExitTerms>;
  /** Read from the pool. It moves no money and needs no signature. */
  marketPrice(): Promise<MarketPrice>;
  /** null when the user has no helper. An expired one is still returned. */
  agentOf(user: Address): Promise<AgentStatus | null>;
  /** Operations applied through this network, oldest first. */
  history(): Promise<Receipt[]>;
  /** The last `limit` things the vault did, for everybody. */
  recentActivity(limit: number): Promise<ActivityFeed>;
  /** What the vault holds now, and what was counted in the history the network still has. */
  usage(): Promise<Usage>;
  /** What the vault did for one account, newest first, as far back as the network remembers. */
  activityOf(user: Address): Promise<ActivityFeed>;
  /** The official values of the bond, as far back as the network remembers. */
  officialValues(): Promise<ValueHistory>;

  /** The lending pool, and what `user` has in it. */
  lending(user: Address | null): Promise<Lending>;
  /** What `lend` would change, or why the pool refuses it. Changes nothing. */
  simulateLending(action: LendingAction): Promise<LendingChange[]>;
  /** Supplies, borrows, repays or withdraws. Only `action.user` can sign it. */
  lend(action: LendingAction): Promise<LendingReceipt>;
  /** Whether there is a desk that sells test bonds. Known without asking the network: without one, no screen speaks of it. */
  readonly sellsBonds: boolean;
  /** The desk that sells test bonds for test USDC, and what `user` can pay with. */
  desk(user: Address): Promise<Desk>;
  /** Pays exactly `usdc` for bonds at the official value of that moment. Refused when they are fewer than `minBonds`. */
  buyBonds(user: Address, usdc: bigint, minBonds: bigint): Promise<Purchase>;
  /** The faucet of the test USDC, signed by `user`: brings what its wallet has up to `amount`. */
  takeTestUsdc(user: Address, amount: bigint): Promise<void>;
  /** Balances of the test USDCs, for the screen on dollars from another chain. */
  bridge(user: Address | null): Promise<Bridge>;
}

/** Shared plumbing: the named operations are thin wrappers over `submit`. */
export abstract class BaseClient implements PotosiClient {
  abstract readonly mode: Mode;
  abstract readonly signer: Address;
  abstract as(signer: Address): PotosiClient;
  abstract simulate(operation: Operation): Promise<Effects>;
  abstract submit(operation: Operation): Promise<Receipt>;
  abstract position(user: Address): Promise<Position>;
  abstract closeClock(user: Address): Promise<CloseClock>;
  abstract balances(address: Address): Promise<Balances>;
  abstract price(): Promise<PriceInfo>;
  abstract limit(user: Address): Promise<Limit>;
  abstract withdrawable(user: Address): Promise<bigint>;
  abstract health(): Promise<Health>;
  abstract exitTerms(): Promise<ExitTerms>;
  abstract marketPrice(): Promise<MarketPrice>;
  abstract agentOf(user: Address): Promise<AgentStatus | null>;
  abstract history(): Promise<Receipt[]>;
  abstract recentActivity(limit: number): Promise<ActivityFeed>;
  abstract usage(): Promise<Usage>;
  abstract activityOf(user: Address): Promise<ActivityFeed>;
  abstract officialValues(): Promise<ValueHistory>;
  abstract lending(user: Address | null): Promise<Lending>;
  abstract simulateLending(action: LendingAction): Promise<LendingChange[]>;
  abstract lend(action: LendingAction): Promise<LendingReceipt>;
  abstract readonly sellsBonds: boolean;
  abstract desk(user: Address): Promise<Desk>;
  abstract buyBonds(user: Address, usdc: bigint, minBonds: bigint): Promise<Purchase>;
  abstract takeTestUsdc(user: Address, amount: bigint): Promise<void>;
  abstract bridge(user: Address | null): Promise<Bridge>;

  async standing(user: Address): Promise<Standing | null> {
    void user;
    return null;
  }
  async trustBond(): Promise<void> {
    throw new PotosiError("NotAvailable");
  }

  async quoteExchange(user: Address, kind: ExchangeKind, amount: bigint): Promise<ExchangeQuote> {
    void [user, kind, amount];
    throw new PotosiError("NotAvailable");
  }
  async exchange(user: Address, quote: ExchangeQuote, onStep?: (step: "trust" | "exchange") => void): Promise<ExchangeReceipt> {
    void [user, quote, onStep];
    throw new PotosiError("NotAvailable");
  }

  deposit(user: Address, amount: bigint) {
    return this.submit({ kind: "deposit", user, amount });
  }
  mint(user: Address, amount: bigint) {
    return this.submit({ kind: "mint", user, amount });
  }
  repay(user: Address, amount: bigint) {
    return this.submit({ kind: "repay", user, amount });
  }
  withdraw(user: Address, amount: bigint) {
    return this.submit({ kind: "withdraw", user, amount });
  }
  pay(user: Address, to: Address, amount: bigint) {
    return this.submit({ kind: "pay", user, to, amount });
  }
  send(user: Address, to: Address, amount: bigint) {
    return this.submit({ kind: "send", user, to, amount });
  }
  sell(user: Address, bondAmount: bigint) {
    return this.submit({ kind: "sell", user, bondAmount });
  }
  redeem(caller: Address, ptsiAmount: bigint) {
    return this.submit({ kind: "redeem", caller, ptsiAmount });
  }
  redeemFrom(caller: Address, ptsiAmount: bigint, target: Address) {
    return this.submit({ kind: "redeem_from", caller, ptsiAmount, target });
  }
  exit(caller: Address, ptsiAmount: bigint, target: Address | null = null) {
    return this.submit({ kind: "exit", caller, ptsiAmount, target });
  }
  syncFreeze(user: Address) {
    return this.submit({ kind: "sync_freeze", user });
  }
  setAgent(user: Address, agent: Address, limits: AgentLimits) {
    return this.submit({ kind: "set_agent", user, agent, limits });
  }
  revokeAgent(user: Address) {
    return this.submit({ kind: "revoke_agent", user });
  }
  approveTopups(user: Address, amount: bigint, expiresAt: number) {
    return this.submit({ kind: "approve_topups", user, amount, expiresAt });
  }
  agentTopup(agent: Address, user: Address, amount: bigint) {
    return this.submit({ kind: "agent_topup", agent, user, amount });
  }
  agentRepay(agent: Address, user: Address, amount: bigint) {
    return this.submit({ kind: "agent_repay", agent, user, amount });
  }
}
