/**
 * MockWorld is an in-memory stand-in for the bond, price and vault contracts.
 * It follows the real product rules and rejects exactly what the contracts
 * reject, with the same error codes. Everything here is simulated: no network,
 * no keys, no real value.
 *
 * Every operation is applied to a copy of the state and committed only if it
 * succeeds, so a rejected operation never leaves a partial change behind.
 */
import type {
  Address,
  AgentLimits,
  AgentStatus,
  Balances,
  CloseClock,
  Effects,
  Health,
  Limit,
  MarketPrice,
  OfficialValue,
  Operation,
  Position,
  PositionState,
  PriceInfo,
  Receipt,
  ValueHistory,
} from "../client";
import type { ClosedLoan } from "../activity";
import { closeLine, closeSeizes, closeTerms } from "../close-line";
import { TEST_USDC_CAP, deskQuote, type DeskTerms, type Purchase } from "../desk";
import { PotosiError, isPotosiError, type ErrorName } from "../errors";
import type { ExitTerms } from "../exiting";
import {
  INTEREST_XLM,
  borrowLimit,
  checkLending,
  lendingAccount,
  lendingChanges,
  poolRefusal,
  type Lending,
  type LendingAction,
  type LendingChange,
  type LendingHoldings,
  type LendingReceipt,
  type PoolTerms,
  type PoolTotals,
} from "../lending";
import { marketOf, type Reserves } from "../pool";
import { DAY, DEFAULT_PARAMS, HOUR, RATE_SCALE, type Params } from "../params";
import {
  classifyOracles,
  exitPrice,
  floorPrice,
  maxDebt,
  maxLtvBps,
  mintPrice,
  highestOfficial,
  navAccrued,
  oracleMiddle,
  requireNewestNear,
  recentValues,
  redeemPrice,
  redeemQuote,
  sellQuote,
  tooFarFrom,
  type OracleInput,
  type ValueInForce,
} from "../pricing";
import { BPS, SCALE, mulDivFloor } from "../units";
import { pack, unpack } from "./persist";

export const VAULT_ADDRESS: Address = "potosi-vault";

/** The demo opens on Friday 18 December 2026 at 22:00 UTC, one hour after the last official price. */
export const DEMO_EPOCH = Date.UTC(2026, 11, 18, 22, 0, 0) / 1000;
/** The simulated issuer publishes the official value on business days at this UTC hour. */
export const REPORT_HOUR_UTC = 21;
/** Simulated real yield of the bond per day (7 decimals). Higher than the accrual rate on purpose. */
export const REAL_RATE_PER_DAY = 1_150n;
export const INITIAL_NAV = 10_850_000n; // 1.0850000 dollars per bond
export const FAUCET_AMOUNT = 10_000n * SCALE;
/** Address of the simulated swap pool. It is not a contract. */
export const POOL_ADDRESS: Address = "sim-pool";
export const LENDING_POOL_ADDRESS: Address = "sim-lending-pool";
export const DESK_ADDRESS: Address = "sim-desk";
/** Bonds the simulated desk opens with. */
export const DESK_STOCK = 100_000n * SCALE;

/**
 * The simulated lending pool: the factors of the testnet pool, prices of 1,
 * no interest, and the liquidity that pool started with.
 */
export const LENDING_TERMS: PoolTerms = {
  cFactor: 7_500_000n,
  lFactor: 9_000_000n,
  maxUtil: 9_000_000n,
  minCollateral: SCALE,
  ptsiPrice: SCALE,
  usdcPrice: SCALE,
};

export const ORACLE_NAMES = ["Reflector", "RedStone", "Chainlink"] as const;

interface StoredPosition {
  collateral: bigint;
  debt: bigint;
  state: PositionState;
  /** Set once collateral was clawed back; such a position stays halted. */
  clawedBack: boolean;
}

interface OracleState {
  name: string;
  /** Spread against the official value, in basis points. */
  offsetBps: number;
  /** When set, the oracle reports this price instead. */
  overridePrice: bigint | null;
  /** When set, the oracle stopped publishing at this time. */
  stalledAt: number | null;
  failing: boolean;
}

/** How much was used on `day`. On any other day nothing has been used yet. */
interface DailyUse {
  day: number;
  used: bigint;
}

interface AgentGrant {
  agent: Address;
  limits: AgentLimits;
  topups: DailyUse;
  repayments: DailyUse;
}

/** The bond's SEP-41 allowance from a wallet to the vault. */
interface Allowance {
  amount: bigint;
  expiresAt: number;
}

interface State {
  now: number;
  nav: bigint;
  navTimestamp: number;
  /** Every official value in force during the 24 hours before the last report. */
  recentNavs: ValueInForce[];
  /** Every official value since the simulated past began. Charts read it, and the price of a redemption looks thirty days back. */
  reports: OfficialValue[];
  reporterHalted: boolean;
  oracles: OracleState[];
  bond: Map<Address, bigint>;
  ptsi: Map<Address, bigint>;
  ptsiSupply: bigint;
  bondFrozen: Set<Address>;
  positions: Map<Address, StoredPosition>;
  /** Bonds the vault bought through `sell`, plus redemption fees. */
  reserve: bigint;
  /** Bonds the vault really holds. Falls below the books after a clawback. */
  vaultBonds: bigint;
  shortfall: bigint;
  /** While on, value only leaves the vault. */
  exitOnly: boolean;
  /** The test bonds that came to wallets, oldest first: the faucet's, and those bought at the desk. */
  faucet: Grant[];
  /** Bonds the simulated desk has left. */
  deskStock: bigint;
  /** The test USDC the desk takes: what each account has, and what the faucet gave it in all. */
  testUsdc: Map<Address, { held: bigint; given: bigint }>;
  agents: Map<Address, AgentGrant>;
  allowances: Map<Address, Allowance>;
  /** When each position was reported over the close line. Only `close` writes it and clears it. */
  overLimitSince: Map<Address, number>;
  /** The simulated PTSI/USDC pool. Nothing but `movePool` changes it. */
  pool: Reserves;
  /** The simulated lending pool. */
  lending: PoolTotals;
  /** What accounts have in it, and their USDC of it. */
  lenders: Map<Address, { supplied: bigint; owed: bigint; usdc: bigint }>;
  sequence: number;
}

/** Test bonds an account asked the faucet for, or bought at the desk. */
export interface Grant {
  account: Address;
  amount: bigint;
  /** USDC paid at the desk. null for the bonds of the faucet. */
  paid: bigint | null;
  time: number;
  hash: string;
  /** How many operations the world had applied before it. */
  after: number;
}

interface Detail {
  subject: Address;
  fee: bigint;
  feeAsset: "PTSI" | "BOND" | null;
  priceUsed: bigint | null;
  paidTo: Address | null;
  paidAmount: bigint;
}

/** What a call to `close` did. */
export type Closing =
  /** At or under the line: a clock that was running stops. */
  | { result: "healthy" }
  /** Over it, and nobody had said so: the clock starts. */
  | { result: "reported"; since: number }
  /** The caller paid the whole debt and got bonds for it. */
  | { result: "closed"; paid: bigint; seized: bigint; price: bigint };

export interface OracleTamper {
  /** Report this multiple of the official value (20000 = double). null clears it. */
  multiplierBps?: number | null;
  /** Report exactly this price. null clears it. */
  price?: bigint | null;
  /** Stop or resume publishing. */
  stalled?: boolean;
  /** Make the call fail. */
  failing?: boolean;
}

export interface MockWorldOptions {
  params?: Partial<Params>;
  /** Create the other positions and the reserve that a live system would have. Default true. */
  seed?: boolean;
  startTime?: number;
  /** The first official value and its time. By default `INITIAL_NAV`, an hour before the start. */
  official?: { nav: bigint; timestamp: number };
  /** Bonds in wallets at the start, besides those of `seed`. */
  bonds?: Record<Address, bigint>;
}

function cloneState(state: State): State {
  return {
    ...state,
    oracles: state.oracles.map((oracle) => ({ ...oracle })),
    bond: new Map(state.bond),
    ptsi: new Map(state.ptsi),
    bondFrozen: new Set(state.bondFrozen),
    positions: new Map([...state.positions].map(([key, value]) => [key, { ...value }])),
    faucet: [...state.faucet],
    testUsdc: new Map([...state.testUsdc].map(([key, value]) => [key, { ...value }])),
    agents: new Map(
      [...state.agents].map(([key, value]) => [
        key,
        { ...value, limits: { ...value.limits }, topups: { ...value.topups }, repayments: { ...value.repayments } },
      ]),
    ),
    allowances: new Map([...state.allowances].map(([key, value]) => [key, { ...value }])),
    overLimitSince: new Map(state.overLimitSince),
    lending: { ...state.lending },
    lenders: new Map([...state.lenders].map(([key, value]) => [key, { ...value }])),
  };
}

/** Why the price contract would refuse a report arriving at `now`, in the order it checks. */
function reportProblem(state: State, nav: bigint, timestamp: number, now: number, params: Params): PotosiError | null {
  if (nav <= 0n) return new PotosiError("InvalidReport", "The value must be positive.");
  if (timestamp > now) return new PotosiError("InvalidReport", "The time is in the future.");
  if (timestamp <= state.navTimestamp) return new PotosiError("InvalidReport", "The time is not after the last report.");
  const { since } = state.recentNavs[state.recentNavs.length - 1];
  if (timestamp - state.navTimestamp < params.minReportGapSecs || now - since < params.minReportGapSecs) {
    return new PotosiError("ReportTooSoon");
  }
  if (tooFarFrom(nav, recentValues(state.recentNavs, now), params.maxNavJumpBps)) {
    return new PotosiError("InvalidReport", "The jump from a value of the last 24 hours is too large.");
  }
  return null;
}

function applyReport(state: State, nav: bigint, timestamp: number, now: number): void {
  state.recentNavs = [...recentValues(state.recentNavs, now), { nav, since: now }];
  state.nav = nav;
  state.navTimestamp = timestamp;
  state.reports = [...state.reports, { nav, timestamp, since: now }];
}

/** How far back the simulated issuer's reports go when the demo opens. */
const PAST_DAYS = 45;

/**
 * The reports of the weeks before the demo opens, worked back from its first
 * value with the simulated issuer's own calendar and rate.
 */
function pastReports(nav: bigint, timestamp: number): OfficialValue[] {
  const reports: OfficialValue[] = [{ nav, timestamp, since: timestamp }];
  const midnight = Math.floor(timestamp / DAY) * DAY;
  for (let day = 1; day <= PAST_DAYS; day += 1) {
    const time = midnight - day * DAY + REPORT_HOUR_UTC * HOUR;
    const weekday = new Date(time * 1000).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    const later = reports[0];
    const growth = RATE_SCALE * BigInt(DAY) + REAL_RATE_PER_DAY * BigInt(later.timestamp - time);
    reports.unshift({ nav: mulDivFloor(later.nav, RATE_SCALE * BigInt(DAY), growth), timestamp: time, since: time });
  }
  return reports;
}

function simulatedHash(sequence: number, operation: Operation | LendingAction, signer: Address): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  const text = `${sequence}|${operation.kind}|${signer}`;
  for (let i = 0; i < text.length; i += 1) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193) >>> 0;
    b = Math.imul(b ^ a, 0x85ebca6b) >>> 0;
  }
  const hex = (value: number) => value.toString(16).padStart(8, "0");
  return `sim-${sequence.toString().padStart(4, "0")}-${hex(a)}${hex(b)}`;
}

export class MockWorld {
  readonly params: Params;
  private state: State;
  private receipts: Receipt[] = [];
  private closed: ClosedLoan[] = [];
  private listeners = new Set<() => void>();

  constructor(options: MockWorldOptions = {}) {
    this.params = { ...DEFAULT_PARAMS, ...options.params };
    const now = options.startTime ?? DEMO_EPOCH;
    const { nav, timestamp } = options.official ?? { nav: INITIAL_NAV, timestamp: now - HOUR };
    this.state = {
      now,
      nav,
      navTimestamp: timestamp,
      recentNavs: [{ nav, since: timestamp }],
      reports: pastReports(nav, timestamp),
      reporterHalted: false,
      oracles: [
        { name: ORACLE_NAMES[0], offsetBps: -2, overridePrice: null, stalledAt: null, failing: false },
        { name: ORACLE_NAMES[1], offsetBps: 0, overridePrice: null, stalledAt: null, failing: false },
        { name: ORACLE_NAMES[2], offsetBps: 3, overridePrice: null, stalledAt: null, failing: false },
      ],
      bond: new Map(Object.entries(options.bonds ?? {})),
      ptsi: new Map(),
      ptsiSupply: 0n,
      bondFrozen: new Set(),
      positions: new Map(),
      reserve: 0n,
      vaultBonds: 0n,
      shortfall: 0n,
      exitOnly: false,
      faucet: [],
      deskStock: DESK_STOCK,
      testUsdc: new Map(),
      agents: new Map(),
      allowances: new Map(),
      overLimitSince: new Map(),
      pool: { ptsi: 500n * SCALE, usdc: 500n * SCALE },
      lending: { ptsiSupplied: 200n * SCALE, usdcSupplied: 500n * SCALE, usdcBorrowed: 0n },
      lenders: new Map(),
      sequence: 0,
    };
    if (options.seed ?? true) this.seed();
  }

  /** Other participants, created through the same rules as everyone else. */
  private seed(): void {
    const setup: Array<[Address, bigint, Operation[]]> = [
      [
        "desk-alpha",
        40_000n * SCALE,
        [
          { kind: "deposit", user: "desk-alpha", amount: 40_000n * SCALE },
          { kind: "mint", user: "desk-alpha", amount: 30_000n * SCALE },
        ],
      ],
      [
        "desk-beta",
        25_000n * SCALE,
        [
          { kind: "deposit", user: "desk-beta", amount: 25_000n * SCALE },
          { kind: "mint", user: "desk-beta", amount: 12_000n * SCALE },
        ],
      ],
      ["market-maker", 5_000n * SCALE, [{ kind: "sell", user: "market-maker", bondAmount: 5_000n * SCALE }]],
    ];
    for (const [address, bonds, operations] of setup) {
      this.state.bond.set(address, bonds);
      for (const operation of operations) applyOperation(this.state, address, operation, this.params);
    }
  }

  // ------------------------------------------------------------ after a reload

  /** The whole world as text. */
  save(): string {
    return pack({ state: this.state, receipts: this.receipts, closed: this.closed });
  }

  /** A world saved by `save`, or null when the text is not one. */
  static restore(text: string): MockWorld | null {
    const saved = unpack(text) as { state?: State; receipts?: Receipt[]; closed?: ClosedLoan[] } | null;
    // A world of an older version of the app lacks something this one needs.
    const fresh = new MockWorld();
    if (!saved?.state || !Array.isArray(saved.receipts)) return null;
    if (Object.keys(fresh.state).some((key) => !Object.hasOwn(saved.state!, key))) return null;
    fresh.state = saved.state;
    fresh.receipts = saved.receipts;
    fresh.closed = saved.closed ?? [];
    return fresh;
  }

  // ---------------------------------------------------------------- changes

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }

  /** Applies an operation signed by `signer`. Throws PotosiError and changes nothing when rejected. */
  execute(signer: Address, operation: Operation): Receipt {
    const before = this.state;
    const draft = cloneState(before);
    const detail = applyOperation(draft, signer, operation, this.params);
    draft.sequence += 1;
    const target = "target" in operation ? operation.target : null;
    const locked = (state: State) => (target === null ? 0n : (state.positions.get(target)?.collateral ?? 0n));
    const receipt: Receipt = {
      operation,
      signer,
      effects: diff(before, draft, detail),
      ...(target === null ? {} : { takenFromTarget: locked(before) - locked(draft) }),
      hash: simulatedHash(draft.sequence, operation, signer),
      simulated: true,
      time: draft.now,
      explorerUrl: null,
    };
    this.state = draft;
    this.receipts.push(receipt);
    this.changed();
    return receipt;
  }

  /** Dry run of `execute`. Never changes anything. */
  simulate(signer: Address, operation: Operation): Effects {
    const draft = cloneState(this.state);
    const detail = applyOperation(draft, signer, operation, this.params);
    return diff(this.state, draft, detail);
  }

  // ------------------------------------------------------------------ views

  now(): number {
    return this.state.now;
  }

  position(user: Address): Position {
    const stored = this.state.positions.get(user);
    if (!stored) {
      return { collateral: 0n, debt: 0n, state: this.state.bondFrozen.has(user) ? "frozen" : "active" };
    }
    return {
      collateral: stored.collateral,
      debt: stored.debt,
      state: isHalted(this.state, user) ? "frozen" : stored.state,
    };
  }

  balances(address: Address): Balances {
    return { bond: this.state.bond.get(address) ?? 0n, ptsi: this.state.ptsi.get(address) ?? 0n };
  }

  price(): PriceInfo {
    return readPrice(this.state, this.params);
  }

  closeClock(user: Address): CloseClock {
    return { since: this.state.overLimitSince.get(user) ?? null, delaySecs: this.params.closeDelaySecs };
  }

  limit(user: Address): Limit {
    const position = this.position(user);
    const info = this.price();
    const priced = info.mintPrice !== null && info.maxLtvBps > 0;
    const cap = priced ? maxDebt(position.collateral, info.mintPrice as bigint, info.maxLtvBps) : 0n;
    const valuePrice = info.mintPrice ?? info.navAccrued;
    const open =
      position.state === "active" && !this.state.bondFrozen.has(VAULT_ADDRESS) && unbookedLoss(this.state) === 0n;
    return {
      maxDebt: cap,
      available: open && cap > position.debt ? cap - position.debt : 0n,
      collateralValue: mulDivFloor(position.collateral, valuePrice, SCALE),
      overLimit: position.debt > cap,
    };
  }

  health(): Health {
    return {
      bondsExpected: booksTotal(this.state),
      bondsHeld: this.state.vaultBonds,
      shortfall: this.state.shortfall,
      unbooked: unbookedLoss(this.state),
      frozen: this.state.bondFrozen.has(VAULT_ADDRESS),
    };
  }

  exitTerms(): ExitTerms {
    return {
      price: exitPrice(this.state.reports, this.state.now, this.params),
      normalPrice: this.price().redeemPrice,
      maxExtraBps: this.params.maxDeviationBps,
      reserve: this.state.reserve,
    };
  }

  officialValues(): ValueHistory {
    return { values: [...this.state.reports], now: this.state.now };
  }

  marketPrice(): MarketPrice {
    return marketOf(POOL_ADDRESS, this.state.pool);
  }

  // ------------------------------------------------------------ lending pool

  private holdings(state: State, user: Address): LendingHoldings {
    const held = state.lenders.get(user);
    return {
      ptsiWallet: state.ptsi.get(user) ?? 0n,
      usdcWallet: held?.usdc ?? 0n,
      supplied: held?.supplied ?? 0n,
      owed: held?.owed ?? 0n,
    };
  }

  lending(user: Address | null): Lending {
    const totals = { ...this.state.lending };
    return {
      available: true,
      pool: LENDING_POOL_ADDRESS,
      simulated: true,
      lends: true,
      totals,
      priceAgeSecs: 0,
      account: user === null ? null : lendingAccount(this.holdings(this.state, user), LENDING_TERMS, totals),
    };
  }

  /** The state after a lending action, or why the simulated pool refuses it. */
  private lentState(signer: Address, action: LendingAction): { draft: State; changes: LendingChange[] } {
    const { kind, user, amount } = action;
    if (signer !== user) throw new PotosiError("NotAuthorized");
    const held = this.holdings(this.state, user);
    checkLending(action, held);
    const changes = lendingChanges(action, held, kind === "interest" ? amount / INTEREST_XLM : 0n);
    const draft = cloneState(this.state);
    const account = { supplied: held.supplied, owed: held.owed, usdc: held.usdcWallet ?? 0n };
    if (kind === "supply") {
      debit(draft.ptsi, user, amount);
      account.supplied += amount;
      draft.lending.ptsiSupplied += amount;
    } else if (kind === "borrow") {
      account.owed += amount;
      account.usdc += amount;
      draft.lending.usdcBorrowed += amount;
      if (draft.lending.usdcBorrowed * SCALE > draft.lending.usdcSupplied * LENDING_TERMS.maxUtil) throw poolRefusal(1207);
    } else if (kind === "repay") {
      const paid = amount < held.owed ? amount : held.owed;
      account.owed -= paid;
      account.usdc -= paid;
      draft.lending.usdcBorrowed -= paid;
    } else if (kind === "withdraw") {
      const taken = amount < held.supplied ? amount : held.supplied;
      account.supplied -= taken;
      draft.lending.ptsiSupplied -= taken;
      credit(draft.ptsi, user, taken);
    }
    if ((kind === "borrow" || kind === "withdraw") && account.owed > borrowLimit(account.supplied, LENDING_TERMS.cFactor, LENDING_TERMS.lFactor)) {
      throw poolRefusal(1205);
    }
    const effective = (account.supplied * LENDING_TERMS.cFactor) / SCALE;
    if (kind === "withdraw" && account.owed > 0n && effective < LENDING_TERMS.minCollateral) throw poolRefusal(1224);
    draft.lenders.set(user, account);
    return { draft, changes };
  }

  simulateLending(signer: Address, action: LendingAction): LendingChange[] {
    return this.lentState(signer, action).changes;
  }

  lend(signer: Address, action: LendingAction): LendingReceipt {
    const { draft, changes } = this.lentState(signer, action);
    draft.sequence += 1;
    const hash = simulatedHash(draft.sequence, action, signer);
    this.state = draft;
    this.changed();
    return { changes, hash, simulated: true, explorerUrl: null };
  }

  // ------------------------------------------- the desk that sells test bonds

  /** What the desk sells at, with the price contract's own rule for a value that is too old, and what `user` can pay with. */
  desk(user: Address): DeskTerms {
    const { maxLtvBps: limit, navAccrued: value } = this.price();
    return { price: limit === 0 ? null : value, stock: this.state.deskStock, usdc: this.state.testUsdc.get(user)?.held ?? 0n };
  }

  /** Hands out test USDC, at most `TEST_USDC_CAP` to one account in all, like the bond's faucet. */
  usdcFaucet(address: Address, amount: bigint): void {
    if (amount <= 0n) throw new PotosiError("InvalidAmount");
    const { held, given } = this.state.testUsdc.get(address) ?? { held: 0n, given: 0n };
    if (given + amount > TEST_USDC_CAP) throw new PotosiError("FaucetCapReached");
    const draft = cloneState(this.state);
    draft.testUsdc.set(address, { held: held + amount, given: given + amount });
    this.state = draft;
    this.changed();
  }

  buyBonds(signer: Address, buyer: Address, usdc: bigint, minBonds: bigint): Purchase {
    if (signer !== buyer) throw new PotosiError("NotAuthorized");
    const bonds = deskQuote(this.desk(buyer), usdc, minBonds);
    // The bond itself refuses a wallet its issuer froze.
    if (this.state.bondFrozen.has(buyer)) throw new PotosiError("AccountFrozen");
    const draft = cloneState(this.state);
    const account = draft.testUsdc.get(buyer)!;
    account.held -= usdc;
    draft.deskStock -= bonds;
    credit(draft.bond, buyer, bonds);
    const hash = `sim-buy-${draft.faucet.length + 1}`;
    draft.faucet.push({ account: buyer, amount: bonds, paid: usdc, time: draft.now, hash, after: this.receipts.length });
    this.state = draft;
    this.changed();
    return { buyer, usdc, bonds, time: draft.now, hash, simulated: true, explorerUrl: null };
  }

  agentOf(user: Address): AgentStatus | null {
    const grant = this.state.agents.get(user);
    if (!grant) return null;
    const today = Math.floor(this.state.now / DAY);
    const used = (counter: DailyUse) => (counter.day === today ? counter.used : 0n);
    const allowance = this.state.allowances.get(user);
    return {
      agent: grant.agent,
      limits: { ...grant.limits },
      addedToday: used(grant.topups),
      repaidToday: used(grant.repayments),
      allowance: allowance && this.state.now <= allowance.expiresAt ? allowance.amount : 0n,
    };
  }

  /** The test bonds that came to this account, oldest first. */
  grantsTo(address: Address): Grant[] {
    return this.state.faucet.filter(({ account }) => account === address);
  }

  history(): Receipt[] {
    return [...this.receipts];
  }

  /** The loans that somebody closed, oldest first. */
  closedLoans(): ClosedLoan[] {
    return [...this.closed];
  }

  ptsiSupply(): bigint {
    return this.state.ptsiSupply;
  }

  reserve(): bigint {
    return this.state.reserve;
  }

  /** Every address that has a position, for invariant checks. */
  positionOwners(): Address[] {
    return [...this.state.positions.keys()];
  }

  isReporterHalted(): boolean {
    return this.state.reporterHalted;
  }

  // ---------------------------------------------------------- demo controls
  // These stand in for things that live outside the vault: the passing of
  // time, the faucet, the bond issuer, the price reporter and the oracles.

  /** Hands out test bonds, at most `FAUCET_AMOUNT` to one account in all, like the bond contract. */
  faucet(address: Address, amount: bigint = FAUCET_AMOUNT): bigint {
    if (amount <= 0n) throw new PotosiError("InvalidAmount");
    const taken = this.grantsTo(address).reduce((sum, grant) => (grant.paid === null ? sum + grant.amount : sum), 0n);
    if (taken + amount > FAUCET_AMOUNT) throw new PotosiError("FaucetCapReached");
    const draft = cloneState(this.state);
    const order = draft.faucet.length + 1;
    draft.faucet.push({ account: address, amount, paid: null, time: draft.now, hash: `sim-faucet-${order}`, after: this.receipts.length });
    credit(draft.bond, address, amount);
    this.state = draft;
    this.changed();
    return amount;
  }

  /**
   * Sets what the simulated pool holds, as other people's swaps would. No
   * balance in this world moves with it.
   */
  movePool(reserves: Reserves): void {
    if (reserves.ptsi < 0n || reserves.usdc < 0n) throw new PotosiError("InvalidAmount");
    const draft = cloneState(this.state);
    draft.pool = { ...reserves };
    this.state = draft;
    this.changed();
  }

  /** Moves the clock forward. The issuer publishes on business days unless halted. */
  advance(seconds: number): void {
    if (!Number.isInteger(seconds) || seconds < 0) throw new RangeError("time only moves forward");
    const draft = cloneState(this.state);
    const target = draft.now + seconds;
    let report = Math.floor(draft.now / DAY) * DAY + REPORT_HOUR_UTC * HOUR;
    if (report <= draft.now) report += DAY;
    for (; report <= target; report += DAY) {
      const weekday = new Date(report * 1000).getUTCDay();
      if (draft.reporterHalted || weekday === 0 || weekday === 6) continue;
      const elapsed = BigInt(report - draft.navTimestamp);
      const growth = mulDivFloor(draft.nav, REAL_RATE_PER_DAY * elapsed, RATE_SCALE * BigInt(DAY));
      const cap = mulDivFloor(draft.nav, BigInt(this.params.maxNavJumpBps), BPS);
      const nav = draft.nav + (growth < cap ? growth : cap);
      // A report the contract refuses changes nothing. The next one is a day later.
      if (reportProblem(draft, nav, report, report, this.params) === null) applyReport(draft, nav, report, report);
    }
    draft.now = target;
    this.state = draft;
    this.changed();
  }

  /** Jumps to the next time it is `weekday` (0 = Sunday) at `hourUtc`. Always forward. */
  advanceToWeekday(weekday: number, hourUtc = 15): void {
    let target = Math.floor(this.state.now / DAY) * DAY + hourUtc * HOUR;
    while (target <= this.state.now || new Date(target * 1000).getUTCDay() !== weekday) target += DAY;
    this.advance(target - this.state.now);
  }

  /**
   * Official price report, with the checks the price contract applies:
   * no future time, no time at or before the last report, at least an hour
   * since the last one, and no more than 1% from any value of the last 24 hours.
   */
  reportNav(nav: bigint, timestamp: number): void {
    const problem = reportProblem(this.state, nav, timestamp, this.state.now, this.params);
    if (problem !== null) throw problem;
    const draft = cloneState(this.state);
    applyReport(draft, nav, timestamp, draft.now);
    this.state = draft;
    this.changed();
  }

  /** Simulates a holiday or an outage: the issuer stops publishing. */
  setReporterHalted(halted: boolean): void {
    const draft = cloneState(this.state);
    draft.reporterHalted = halted;
    this.state = draft;
    this.changed();
  }

  tamperOracle(name: string, tamper: OracleTamper): void {
    const draft = cloneState(this.state);
    const oracle = draft.oracles.find((candidate) => candidate.name === name);
    if (!oracle) throw new RangeError(`unknown oracle ${name}`);
    if (tamper.multiplierBps !== undefined) {
      oracle.overridePrice =
        tamper.multiplierBps === null ? null : mulDivFloor(draft.nav, BigInt(tamper.multiplierBps), BPS);
    }
    if (tamper.price !== undefined) oracle.overridePrice = tamper.price;
    if (tamper.stalled !== undefined) oracle.stalledAt = tamper.stalled ? draft.now : null;
    if (tamper.failing !== undefined) oracle.failing = tamper.failing;
    this.state = draft;
    this.changed();
  }

  /** The bond issuer freezes an account (or the vault itself, with VAULT_ADDRESS). */
  issuerFreeze(address: Address): void {
    const draft = cloneState(this.state);
    draft.bondFrozen.add(address);
    this.state = draft;
    this.changed();
  }

  issuerUnfreeze(address: Address): void {
    const draft = cloneState(this.state);
    draft.bondFrozen.delete(address);
    this.state = draft;
    this.changed();
  }

  /**
   * The bond issuer claws bonds back out of the vault. Nothing says whose they
   * were: the books only move on `sync_freeze` or `adminWriteOffLoss`.
   */
  issuerClawback(amount: bigint): void {
    if (amount <= 0n || amount > this.state.vaultBonds) {
      throw new PotosiError("InvalidAmount", "The vault does not hold that many bonds.");
    }
    const draft = cloneState(this.state);
    draft.vaultBonds -= amount;
    this.state = draft;
    this.changed();
  }

  /** The bond issuer hands bonds to the vault, outside of any vault function. */
  issuerReturn(amount: bigint): void {
    requirePositive(amount);
    const draft = cloneState(this.state);
    draft.vaultBonds += amount;
    this.state = draft;
    this.changed();
  }

  // ------------------------------------------------- closing a loan over the line

  /**
   * The vault's `close`, which anybody can call: it reports a position over the
   * close line, and once the report is `closeDelaySecs` old the caller pays the
   * whole debt and gets bonds for it. It is not an operation of `PotosiClient`:
   * only Break It uses it.
   */
  close(caller: Address, user: Address): Closing {
    const draft = cloneState(this.state);
    const done = doClose(draft, this.params, caller, user);
    this.state = draft;
    if (done.result === "closed") {
      const { paid, seized } = done;
      this.closed.push({ user, caller, paid, seized, time: draft.now, hash: `sim-close-${this.closed.length + 1}`, after: this.receipts.length });
    }
    this.changed();
    return done;
  }

  // ------------------------------------------------------------ vault admin
  // Functions of the vault that only its admin can call, so they are not
  // operations of `PotosiClient`.

  /**
   * `write_off_loss`: books the loss nobody has paid for, out of the reserve
   * and then as shortfall. Without an unbooked loss it does nothing.
   */
  adminWriteOffLoss(): void {
    const draft = cloneState(this.state);
    const missing = unbookedLoss(draft);
    if (missing === 0n) return;
    const fromReserve = missing < draft.reserve ? missing : draft.reserve;
    draft.reserve -= fromReserve;
    draft.shortfall += missing - fromReserve;
    coverShortfall(draft);
    this.state = draft;
    this.changed();
  }

  /**
   * `release_position`: reopens a position that lost collateral, once the
   * issuer has unfrozen the user. On any other position it does nothing.
   */
  adminReleasePosition(user: Address): void {
    if (this.state.bondFrozen.has(user)) throw new PotosiError("PositionFrozen");
    if (!this.state.positions.get(user)?.clawedBack) return;
    const draft = cloneState(this.state);
    const position = positionOf(draft, user);
    position.clawedBack = false;
    position.state = "active";
    this.state = draft;
    this.changed();
  }

  /** `set_exit_only`: no deposits and no new PTSI. Everything that lets people leave works. */
  adminSetExitOnly(on: boolean): void {
    const draft = cloneState(this.state);
    draft.exitOnly = on;
    this.state = draft;
    this.changed();
  }
}

// -------------------------------------------------------------------- rules

function credit(ledger: Map<Address, bigint>, address: Address, amount: bigint): void {
  ledger.set(address, (ledger.get(address) ?? 0n) + amount);
}

function debit(ledger: Map<Address, bigint>, address: Address, amount: bigint): void {
  const balance = ledger.get(address) ?? 0n;
  if (balance < amount) throw new PotosiError("InsufficientBalance");
  ledger.set(address, balance - amount);
}

function positionOf(state: State, user: Address): StoredPosition {
  let position = state.positions.get(user);
  if (!position) {
    position = { collateral: 0n, debt: 0n, state: "active", clawedBack: false };
    state.positions.set(user, position);
  }
  return position;
}

function isHalted(state: State, user: Address): boolean {
  return state.positions.get(user)?.state === "frozen" || state.bondFrozen.has(user);
}

function booksTotal(state: State): bigint {
  let total = state.reserve;
  for (const position of state.positions.values()) total += position.collateral;
  return total;
}

/** Bonds the books expect that are neither held nor already written off. */
function unbookedLoss(state: State): bigint {
  const missing = booksTotal(state) - state.vaultBonds - state.shortfall;
  return missing > 0n ? missing : 0n;
}

/** Nobody leaves, and no PTSI is issued, while it is not settled who pays for missing bonds. */
function requireNoUnbookedLoss(state: State): void {
  if (unbookedLoss(state) > 0n) throw new PotosiError("UnbookedLoss");
}

function requireNotExitOnly(state: State): void {
  if (state.exitOnly) throw new PotosiError("ExitOnly");
}

/** Bonds leave the vault. The bond refuses when the vault is short of them. */
function sendBonds(state: State, to: Address, amount: bigint): void {
  if (state.vaultBonds < amount) throw new PotosiError("VaultShort");
  state.vaultBonds -= amount;
  credit(state.bond, to, amount);
}

/** What the reserve gained since a loss pays for it. */
function coverShortfall(state: State): void {
  const amount = state.reserve < state.shortfall ? state.reserve : state.shortfall;
  state.shortfall -= amount;
  state.reserve -= amount;
}

function readPrice(state: State, params: Params): PriceInfo {
  const stalenessSecs = state.now - state.navTimestamp;
  const accrued = navAccrued(state.nav, stalenessSecs, params);
  const inputs: OracleInput[] = state.oracles.map((oracle) => ({
    name: oracle.name,
    price: oracle.failing
      ? null
      : (oracle.overridePrice ?? state.nav + (state.nav * BigInt(oracle.offsetBps)) / BPS),
    timestamp: oracle.stalledAt ?? state.now,
  }));
  const oracles = classifyOracles(inputs, state.now, accrued, params);
  const info: PriceInfo = {
    now: state.now,
    nav: state.nav,
    navTimestamp: state.navTimestamp,
    navAccrued: accrued,
    oracles,
    oracleMedian: null,
    mintPrice: null,
    mintPriceError: null,
    sellPrice: null,
    redeemPrice: null,
    redeemPriceError: null,
    stalenessSecs,
    maxLtvBps: maxLtvBps(stalenessSecs, params),
    accrual: { ratePerDay: params.accrualRatePerDay, capSecs: params.accrualCapSecs },
  };
  try {
    const middle = oracleMiddle(oracles, params);
    info.oracleMedian = middle.lower;
    requireNewestNear(accrued, oracles, state.now, params);
    [info.mintPrice, info.mintPriceError] = priceOrError(() => mintPrice(accrued, middle.lower, params));
    [info.redeemPrice, info.redeemPriceError] = priceOrError(() => redeemPrice(accrued, highestOfficial(state.reports, state.now, params), middle.upper, params));
  } catch (error) {
    if (!isPotosiError(error)) throw error;
    info.mintPriceError = error.errorName;
    info.redeemPriceError = error.errorName;
  }
  if (info.maxLtvBps > 0) info.sellPrice = info.mintPrice;
  return info;
}

function priceOrError(price: () => bigint): [bigint, null] | [null, ErrorName] {
  try {
    return [price(), null];
  } catch (error) {
    if (!isPotosiError(error)) throw error;
    return [null, error.errorName];
  }
}

/** Price and limit for anything that issues PTSI. Throws when issuance is not allowed. */
function issuanceTerms(state: State, params: Params): { price: bigint; ltvBps: number } {
  const info = readPrice(state, params);
  if (info.maxLtvBps === 0) throw new PotosiError("StalePrice");
  if (info.mintPrice === null) throw new PotosiError(info.mintPriceError ?? "NotEnoughOracles");
  return { price: info.mintPrice, ltvBps: info.maxLtvBps };
}

function requireAuth(signer: Address, required: Address): void {
  if (signer !== required) throw new PotosiError("NotAuthorized");
}

function requirePositive(amount: bigint): void {
  if (amount <= 0n) throw new PotosiError("InvalidAmount");
}

function requireVaultOpen(state: State): void {
  if (state.bondFrozen.has(VAULT_ADDRESS)) throw new PotosiError("VaultFrozen");
}

function requireNotHalted(state: State, user: Address): void {
  if (isHalted(state, user)) throw new PotosiError("PositionFrozen");
}

function doDeposit(state: State, user: Address, amount: bigint): void {
  requirePositive(amount);
  requireNotExitOnly(state);
  requireVaultOpen(state);
  requireNotHalted(state, user);
  debit(state.bond, user, amount);
  state.vaultBonds += amount;
  positionOf(state, user).collateral += amount;
}

function doMint(state: State, params: Params, user: Address, to: Address, amount: bigint): bigint {
  requirePositive(amount);
  requireNotExitOnly(state);
  requireVaultOpen(state);
  requireNotHalted(state, user);
  requireNoUnbookedLoss(state);
  const { price, ltvBps } = issuanceTerms(state, params);
  const position = positionOf(state, user);
  if (position.debt + amount > maxDebt(position.collateral, price, ltvBps)) {
    throw new PotosiError("AboveLimit");
  }
  position.debt += amount;
  // Within the limit is under the close line, so the vault forgets a report.
  state.overLimitSince.delete(user);
  credit(state.ptsi, to, amount);
  state.ptsiSupply += amount;
  return price;
}

/** What a repayment of `amount` takes: the debt at most. Without debt it is refused later. */
function upToDebt(state: State, user: Address, amount: bigint): bigint {
  const { debt } = positionOf(state, user);
  return debt > 0n && amount > debt ? debt : amount;
}

function doRepay(state: State, user: Address, asked: bigint): void {
  requirePositive(asked);
  const position = positionOf(state, user);
  if (position.debt === 0n) throw new PotosiError("RepayExceedsDebt");
  const amount = upToDebt(state, user, asked);
  debit(state.ptsi, user, amount);
  position.debt -= amount;
  state.ptsiSupply -= amount;
  // Only with nothing owed: a report goes on counting for an owner who gave a part back (S-2 in docs/security.md).
  if (position.debt === 0n) state.overLimitSince.delete(user);
}

function doWithdraw(state: State, params: Params, user: Address, amount: bigint): bigint | null {
  requirePositive(amount);
  const position = positionOf(state, user);
  if (amount > position.collateral) throw new PotosiError("InsufficientCollateral");
  requireVaultOpen(state);
  requireNotHalted(state, user);
  requireNoUnbookedLoss(state);
  let priceUsed: bigint | null = null;
  if (position.debt > 0n) {
    const { price, ltvBps } = issuanceTerms(state, params);
    priceUsed = price;
    if (position.debt > maxDebt(position.collateral - amount, price, ltvBps)) {
      throw new PotosiError("AboveLimit");
    }
    state.overLimitSince.delete(user);
  }
  position.collateral -= amount;
  sendBonds(state, user, amount);
  return priceUsed;
}

/** The checks in the order of the contract, and the first that fails decides. */
function doClose(state: State, params: Params, caller: Address, user: Address): Closing {
  requireVaultOpen(state);
  requireNotHalted(state, user);
  if (state.bondFrozen.has(caller)) throw new PotosiError("PositionFrozen");
  requireNoUnbookedLoss(state);
  const { mintPrice: price, mintPriceError } = readPrice(state, params);
  if (price === null) throw new PotosiError(mintPriceError ?? "NotEnoughOracles");
  const position = positionOf(state, user);
  if (!closeLine(position, price, params).over) {
    state.overLimitSince.delete(user);
    return { result: "healthy" };
  }
  const terms = closeTerms({ since: state.overLimitSince.get(user) ?? null, delaySecs: params.closeDelaySecs }, state.now);
  if (terms === null) {
    state.overLimitSince.set(user, state.now);
    return { result: "reported", since: state.now };
  }
  if (!terms.due) throw new PotosiError("NotClosable");

  const paid = position.debt;
  const seized = closeSeizes(position, price);
  debit(state.ptsi, caller, paid);
  state.ptsiSupply -= paid;
  position.debt = 0n;
  position.collateral -= seized;
  sendBonds(state, caller, seized);
  state.overLimitSince.delete(user);
  return { result: "closed", paid, seized, price };
}

/** What a redemption charges for a bond, and the price the threshold of its target is measured at. */
interface RedemptionPrices {
  price: bigint;
  targetPrice: bigint;
}

/** `redeem`: the higher of the official value and the market. It needs price sources that agree with that value, and nothing else about its age. */
function redeemPrices(state: State, params: Params): RedemptionPrices {
  const { redeemPrice: price, redeemPriceError } = readPrice(state, params);
  if (price === null) throw new PotosiError(redeemPriceError ?? "NotEnoughOracles");
  return { price, targetPrice: price };
}

/** `exit`: no source is asked. At its higher price a false official value would leave nobody to redeem from, so the threshold has the lowest one. */
const exitPrices = ({ reports, now }: State, params: Params): RedemptionPrices => ({
  price: exitPrice(reports, now, params),
  targetPrice: floorPrice(reports, now),
});

/**
 * PTSI for bonds, at the prices of `pricesOf`.
 * Without a `target` it is paid from the reserve alone. With one, the part
 * the reserve cannot cover comes out of that position, lowering its debt by
 * the same value.
 */
function doRedeem(
  state: State,
  params: Params,
  caller: Address,
  ptsiAmount: bigint,
  target: Address | null,
  detail: Detail,
  pricesOf: (state: State, params: Params) => RedemptionPrices,
): void {
  requirePositive(ptsiAmount);
  requireVaultOpen(state);
  if (state.bondFrozen.has(caller)) throw new PotosiError("PositionFrozen");
  requireNoUnbookedLoss(state);
  const { price, targetPrice } = pricesOf(state, params);
  const { gross, out, fee } = redeemQuote(ptsiAmount, price, params);
  if (out <= 0n) throw new PotosiError("AmountTooSmall");
  if ((state.ptsi.get(caller) ?? 0n) < ptsiAmount) throw new PotosiError("InsufficientBalance");

  const fromReserve = gross < state.reserve ? gross : state.reserve;
  const rest = gross - fromReserve;
  if (target === null) {
    if (rest > 0n) throw new PotosiError("NotEnoughBacking");
  } else {
    if (rest === 0n) throw new PotosiError("ReserveSufficient");
    const position = state.positions.get(target);
    const eligible =
      position !== undefined &&
      position.debt > 0n &&
      position.collateral > 0n &&
      !isHalted(state, target) &&
      // Debt strictly above the threshold share of the collateral's value.
      position.debt * SCALE * BPS > position.collateral * targetPrice * BigInt(params.redeemFromMinLtvBps);
    if (!eligible) throw new PotosiError("TargetNotEligible");
    // Never more bonds than the position holds, nor than its debt is worth (rounded down).
    if (rest > position.collateral || rest > mulDivFloor(position.debt, SCALE, price)) {
      throw new PotosiError("NotEnoughBacking");
    }
    position.collateral -= rest;
    position.debt -= mulDivFloor(rest, price, SCALE);
    if (position.debt === 0n) state.overLimitSince.delete(target);
  }

  debit(state.ptsi, caller, ptsiAmount);
  state.ptsiSupply -= ptsiAmount;
  state.reserve = state.reserve - fromReserve + fee;
  sendBonds(state, caller, out);
  detail.fee = fee;
  detail.feeAsset = "BOND";
  detail.priceUsed = price;
}

/**
 * `sync_freeze`: brings the books in line with the issuer's flags and with the
 * bonds held. Only `user` can pay for missing bonds, and only while the issuer
 * has them frozen. What they cannot pay stays unbooked.
 */
function doSyncFreeze(state: State, user: Address): void {
  const position = positionOf(state, user);
  const userFrozen = state.bondFrozen.has(user);
  const missing = booksTotal(state) - state.vaultBonds - state.shortfall;

  if (missing > 0n && userFrozen) {
    const loss = missing < position.collateral ? missing : position.collateral;
    if (loss > 0n) {
      position.collateral -= loss;
      position.clawedBack = true;
    }
  } else if (missing < 0n) {
    // Bonds nobody expected lower the shortfall first. The rest is reserve.
    const excess = -missing;
    const toShortfall = excess < state.shortfall ? excess : state.shortfall;
    state.shortfall -= toShortfall;
    state.reserve += excess - toShortfall;
  }
  coverShortfall(state);

  if (userFrozen || position.clawedBack) position.state = "frozen";
  else if (position.state === "frozen") position.state = "active";
}

function agentGrant(state: State, signer: Address, agent: Address, user: Address): AgentGrant {
  requireAuth(signer, agent);
  const grant = state.agents.get(user);
  if (!grant || grant.agent !== agent) throw new PotosiError("NotAuthorized");
  if (state.now > grant.limits.expiresAt) throw new PotosiError("AgentExpired");
  return grant;
}

/** Counts `amount` against today's limits of one of the two counters. */
function spend(state: State, limits: AgentLimits, counter: DailyUse, amount: bigint): void {
  requirePositive(amount);
  const day = Math.floor(state.now / DAY);
  const used = counter.day === day ? counter.used : 0n;
  if (amount > limits.maxPerOp || amount > limits.maxPerDay - used) {
    throw new PotosiError("AgentLimitExceeded");
  }
  counter.day = day;
  counter.used = used + amount;
}

/** The vault's `transfer_from` of the bond, which the allowance has to cover. */
function spendAllowance(state: State, user: Address, amount: bigint): void {
  const allowance = state.allowances.get(user);
  if (!allowance || state.now > allowance.expiresAt || amount > allowance.amount) {
    throw new PotosiError("InsufficientAllowance");
  }
  allowance.amount -= amount;
}

function applyOperation(state: State, signer: Address, operation: Operation, params: Params): Detail {
  const detail: Detail = {
    subject: "caller" in operation ? operation.caller : operation.user,
    fee: 0n,
    feeAsset: null,
    priceUsed: null,
    paidTo: null,
    paidAmount: 0n,
  };

  switch (operation.kind) {
    case "deposit":
      requireAuth(signer, operation.user);
      doDeposit(state, operation.user, operation.amount);
      break;

    case "mint":
      requireAuth(signer, operation.user);
      detail.priceUsed = doMint(state, params, operation.user, operation.user, operation.amount);
      break;

    case "pay":
      requireAuth(signer, operation.user);
      if (operation.to.trim() === "" || operation.to === VAULT_ADDRESS) {
        throw new PotosiError("InvalidRecipient");
      }
      detail.priceUsed = doMint(state, params, operation.user, operation.to, operation.amount);
      detail.paidTo = operation.to;
      detail.paidAmount = operation.amount;
      break;

    case "send":
      // The token's own transfer: the vault, its pauses and the price have no part in it.
      requireAuth(signer, operation.user);
      requirePositive(operation.amount);
      if (operation.to.trim() === "" || operation.to === operation.user || operation.to === VAULT_ADDRESS) {
        throw new PotosiError("InvalidRecipient");
      }
      debit(state.ptsi, operation.user, operation.amount);
      credit(state.ptsi, operation.to, operation.amount);
      detail.paidTo = operation.to;
      detail.paidAmount = operation.amount;
      break;

    case "repay":
      requireAuth(signer, operation.user);
      doRepay(state, operation.user, operation.amount);
      break;

    case "withdraw":
      requireAuth(signer, operation.user);
      detail.priceUsed = doWithdraw(state, params, operation.user, operation.amount);
      break;

    case "sell": {
      requireAuth(signer, operation.user);
      requirePositive(operation.bondAmount);
      requireNotExitOnly(state);
      requireVaultOpen(state);
      requireNotHalted(state, operation.user);
      requireNoUnbookedLoss(state);
      // The same healthy data and the same price as a mint: never above what a
      // redemption charges, so going in and out always loses.
      const { price } = issuanceTerms(state, params);
      const { out, fee } = sellQuote(operation.bondAmount, price, params);
      if (out <= 0n) throw new PotosiError("AmountTooSmall");
      debit(state.bond, operation.user, operation.bondAmount);
      state.vaultBonds += operation.bondAmount;
      state.reserve += operation.bondAmount;
      credit(state.ptsi, operation.user, out);
      state.ptsiSupply += out;
      detail.fee = fee;
      detail.feeAsset = "PTSI";
      detail.priceUsed = price;
      break;
    }

    case "redeem":
      requireAuth(signer, operation.caller);
      doRedeem(state, params, operation.caller, operation.ptsiAmount, null, detail, redeemPrices);
      break;

    case "redeem_from":
      requireAuth(signer, operation.caller);
      doRedeem(state, params, operation.caller, operation.ptsiAmount, operation.target, detail, redeemPrices);
      break;

    case "exit":
      requireAuth(signer, operation.caller);
      doRedeem(state, params, operation.caller, operation.ptsiAmount, operation.target, detail, exitPrices);
      break;

    case "sync_freeze":
      // Anyone may call it.
      doSyncFreeze(state, operation.user);
      break;

    case "set_agent": {
      requireAuth(signer, operation.user);
      const { maxPerOp, maxPerDay, expiresAt } = operation.limits;
      const { agent, user } = operation;
      if (agent.trim() === "" || agent === user || agent === VAULT_ADDRESS) {
        throw new PotosiError("InvalidRecipient");
      }
      if (maxPerOp < 0n || maxPerDay < maxPerOp) throw new PotosiError("InvalidAmount");
      const unused = { day: Math.floor(state.now / DAY), used: 0n };
      state.agents.set(user, {
        agent,
        limits: { maxPerOp, maxPerDay, expiresAt },
        topups: { ...unused },
        repayments: { ...unused },
      });
      break;
    }

    case "revoke_agent":
      requireAuth(signer, operation.user);
      state.agents.delete(operation.user);
      break;

    case "approve_topups": {
      requireAuth(signer, operation.user);
      const { user, amount, expiresAt } = operation;
      if (amount < 0n || (amount > 0n && expiresAt < state.now)) throw new PotosiError("InvalidAmount");
      state.allowances.set(user, { amount, expiresAt });
      break;
    }

    case "agent_topup": {
      const grant = agentGrant(state, signer, operation.agent, operation.user);
      spend(state, grant.limits, grant.topups, operation.amount);
      doDeposit(state, operation.user, operation.amount);
      spendAllowance(state, operation.user, operation.amount);
      break;
    }

    case "agent_repay": {
      const grant = agentGrant(state, signer, operation.agent, operation.user);
      spend(state, grant.limits, grant.repayments, upToDebt(state, operation.user, operation.amount));
      doRepay(state, operation.user, operation.amount);
      break;
    }
  }

  return detail;
}

function diff(before: State, after: State, detail: Detail): Effects {
  const { subject } = detail;
  const positionBefore = before.positions.get(subject);
  const positionAfter = after.positions.get(subject);
  return {
    subject,
    bondDelta: (after.bond.get(subject) ?? 0n) - (before.bond.get(subject) ?? 0n),
    ptsiDelta: (after.ptsi.get(subject) ?? 0n) - (before.ptsi.get(subject) ?? 0n),
    collateralDelta: (positionAfter?.collateral ?? 0n) - (positionBefore?.collateral ?? 0n),
    debtDelta: (positionAfter?.debt ?? 0n) - (positionBefore?.debt ?? 0n),
    fee: detail.fee,
    feeAsset: detail.feeAsset,
    priceUsed: detail.priceUsed,
    paidTo: detail.paidTo,
    paidAmount: detail.paidAmount,
  };
}
