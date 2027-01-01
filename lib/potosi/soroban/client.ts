import { CCTP_USDC, RECORDED_TRANSFER, type Bridge } from "../bridge";
import type { Desk, Purchase } from "../desk";
import { activityOfPurchase, activityOfReceipt, listOf, summarize, type Activity, type ActivityFeed, type Usage } from "../activity";
import {
  BaseClient,
  type Address,
  type AgentStatus,
  type Balances,
  type CloseClock,
  type Effects,
  type Health,
  type Limit,
  type MarketPrice,
  type Operation,
  type Position,
  type PotosiClient,
  type PriceInfo,
  type Receipt,
  type Standing,
  type ValueHistory,
} from "../client";
import { PotosiError, isPotosiError, type ErrorName } from "../errors";
import { activityOfExchange, type ExchangeKind, type ExchangeQuote, type ExchangeReceipt } from "../exchange";
import type { ExitTerms } from "../exiting";
import type { Lending, LendingAction, LendingChange, LendingReceipt } from "../lending";
import { DAY, type Params } from "../params";
import { allowedOn } from "../networks";
import { marketOf } from "../pool";
import { classifyOracles, maxDebt, type OracleInput } from "../pricing";
import { SCALE, mulDivFloor } from "../units";
import { mostWithdrawable } from "../withdrawable";
import {
  applyEvent,
  buildEffects,
  encodeAddress,
  encodeAsset,
  encodeOperation,
  findEvent,
  readAgentGrant,
  readAmount,
  readCaps,
  readCloseClock,
  readHealth,
  readInteger,
  readOraclePrice,
  readPosition,
  readPriceParams,
  readReport,
  readReserves,
  readStrings,
  readTotals,
  type AccountState,
  subjectOf,
  tokenError,
  type Approval,
  type ContractCall,
} from "./codec";
import { decodeEvent, ledgerChunks } from "./events";
import { EventHistory } from "./event-history";
import { quoteExchange, sendExchange } from "./exchange";
import { buyAtDesk, readDesk, takeUsdc } from "./desk";
import { balanceOrNull, prepareLending, readLending, sendLending } from "./lending";
import type { SorobanNetwork } from "./network";
import { sessionKeySigners, type Signers } from "./signer";
import type { SessionStore } from "./store";

/** What the price contract is set up with. It changes only when its admin changes it. */
interface PriceSetup {
  params: Params;
  asset: unknown;
  oracles: Array<{ contractId: string; name: string; decimals: number }>;
}

const SETUP_LIFETIME_MS = 10 * 60_000;
/** About how long one ledger lasts. Used to turn a time into a last ledger. */
const SECS_PER_LEDGER = 5;
const U32_MAX = 2 ** 32 - 1;

/** Keeps a contract's refusal as a value. A network failure still throws. */
async function refusal<T>(read: Promise<T>): Promise<{ value: T; error: null } | { value: null; error: ErrorName }> {
  try {
    return { value: await read, error: null };
  } catch (error) {
    if (isPotosiError(error) && error.errorName !== "NetworkUnavailable") return { value: null, error: error.errorName };
    throw error;
  }
}

/** The vault takes any other failure of the price contract for having no price. */
const asVaultReads = (error: ErrorName | null) =>
  error === null || error === "PriceDeviation" ? error : "NotEnoughOracles";

/** The price contract's setup, read once and shared by every client of a network. */
export class PriceSetupReader {
  private cached: { at: number; setup: Promise<PriceSetup> } | null = null;

  constructor(private readonly network: SorobanNetwork) {}

  read(): Promise<PriceSetup> {
    if (this.cached !== null && Date.now() - this.cached.at < SETUP_LIFETIME_MS) return this.cached.setup;
    const setup = this.load();
    const entry = { at: Date.now(), setup };
    this.cached = entry;
    // A failed read is not remembered.
    setup.catch(() => {
      if (this.cached === entry) this.cached = null;
    });
    return setup;
  }

  private async load(): Promise<PriceSetup> {
    const { network } = this;
    const { price, oracles: known } = network.deployment;
    const [params, asset, list] = await Promise.all([
      network.view(price, "params"),
      network.view(price, "asset"),
      network.view(price, "oracles"),
    ]);
    const oracles = await Promise.all(
      readStrings(list).map(async (contractId) => ({
        contractId,
        name: known.find((oracle) => oracle.contractId === contractId)?.name ?? `${contractId.slice(0, 6)}…`,
        // An oracle that cannot even say its decimals gives no price either.
        decimals: (await refusal(network.view(contractId, "decimals").then(readInteger))).value ?? 0,
      })),
    );
    return { params: readPriceParams(params), asset, oracles };
  }
}

/** Whose signature a call needs. null when anyone may send it. */
function signerOf(operation: Operation): Address | null {
  if (operation.kind === "sync_freeze") return null;
  if (operation.kind === "agent_topup" || operation.kind === "agent_repay") return operation.agent;
  return subjectOf(operation);
}

/** PotosiClient over the contracts deployed on a Stellar network: testnet, or mainnet when its network is that one. */
export class SorobanClient extends BaseClient {
  readonly mode: "testnet" | "mainnet";

  constructor(
    private readonly network: SorobanNetwork,
    private readonly session: SessionStore,
    readonly signer: Address,
    private readonly setup: PriceSetupReader = new PriceSetupReader(network),
    /** Who can sign for an address. By default only the keys kept in this browser. */
    private readonly signers: Signers = sessionKeySigners(network, session),
    /** What was already read of the contracts' past. Shared, like the setup. */
    private readonly past: EventHistory = new EventHistory(network),
  ) {
    super();
    this.mode = network.info.name;
  }

  as(signer: Address): PotosiClient {
    return new SorobanClient(this.network, this.session, signer, this.setup, this.signers, this.past);
  }

  // -------------------------------------------------------------- reads

  private vault(method: string, ...addresses: Address[]): Promise<unknown> {
    return this.network.view(this.network.deployment.vault, method, addresses.map(encodeAddress));
  }

  async position(user: Address): Promise<Position> {
    return readPosition(await this.vault("position", user));
  }

  async closeClock(user: Address): Promise<CloseClock> {
    const [since, config] = await Promise.all([this.vault("over_limit_since", user), this.vault("config")]);
    return readCloseClock(since, config);
  }

  async balances(address: Address): Promise<Balances> {
    const { bond, ptsi } = this.network.deployment;
    const read = (token: string) => this.network.view(token, "balance", [encodeAddress(address)]).then(readAmount);
    // Without a trustline a classic asset answers with an error: the account holds none.
    const held = this.network.deployment.classicBond === null ? read(bond) : balanceOrNull(this.network, bond, address).then((amount) => amount ?? 0n);
    const [bonds, dollars] = await Promise.all([held, read(ptsi)]);
    return { bond: bonds, ptsi: dollars };
  }

  /** Asked only on mainnet, where the caps are small enough to meet: the vault counts a debt against both, and what it sold against the second. */
  override async standing(user: Address): Promise<Standing | null> {
    if (this.mode !== "mainnet") return null;
    const [position, totals, config, held, usdc] = await Promise.all([
      this.position(user),
      this.vault("totals").then(readTotals),
      this.vault("config").then(readCaps),
      balanceOrNull(this.network, this.network.deployment.bond, user),
      balanceOrNull(this.network, this.network.deployment.swapUsdc, user),
    ]);
    const left = (cap: bigint, used: bigint) => (cap > used ? cap - used : 0n);
    const account = { cap: config.account, used: position.debt };
    const total = { cap: config.total, used: totals.debt + totals.sold };
    const [mine, all] = [left(account.cap, account.used), left(total.cap, total.used)];
    return { account, total, room: mine < all ? mine : all, trustsBond: held !== null, trustsUsdc: usdc !== null, usdc: usdc ?? 0n };
  }

  /** Opens the trustline that a classic bond needs before anybody can send it to the account. */
  override async trustBond(): Promise<void> {
    const asset = this.network.deployment.classicBond;
    if (asset === null) throw new PotosiError("NotAvailable");
    const signing = this.signers(this.signer);
    if (signing?.trust === undefined) throw new PotosiError("NotAuthorized");
    await this.network.exclusively(this.signer, () => signing.trust!(asset));
  }

  override async quoteExchange(user: Address, kind: ExchangeKind, amount: bigint): Promise<ExchangeQuote> {
    if (!allowedOn(this.network.info.name, kind)) throw new PotosiError("NotAvailable");
    return quoteExchange(this.network, user, kind, amount);
  }

  override async exchange(user: Address, quote: ExchangeQuote, onStep?: (step: "trust" | "exchange") => void): Promise<ExchangeReceipt> {
    if (!allowedOn(this.network.info.name, quote.kind)) throw new PotosiError("NotAvailable");
    const receipt = await sendExchange(this.network, this.signers, this.signer, user, quote, onStep);
    this.session.addExchange(receipt);
    return receipt;
  }

  async health(): Promise<Health> {
    return readHealth(await this.vault("health"));
  }

  /** Each part is read by itself, so that nothing about the price sources can stop it. */
  async exitTerms(): Promise<ExitTerms> {
    const { price, vault, marketPrices } = this.network.deployment;
    const ask = (method: string) => refusal(this.network.view(price, method).then(readAmount));
    const [{ params }, exit, redeem, { reserve }] = await Promise.all([
      this.setup.read(),
      // The contracts before the release have neither of the two.
      marketPrices ? ask("exit_price") : null,
      marketPrices ? ask("redeem_price") : null,
      this.network.view(vault, "totals").then(readTotals),
    ]);
    return { price: exit?.value ?? null, normalPrice: redeem?.value ?? null, maxExtraBps: params.maxDeviationBps, reserve };
  }

  /** Soroswap's pair, read with its own views: docs/markets.md. */
  async marketPrice(): Promise<MarketPrice> {
    const { market, ptsi } = this.network.deployment;
    if (market === null) return { available: false };
    const [reserves, token0, token1] = await Promise.all(
      ["get_reserves", "token_0", "token_1"].map((method) => this.network.view(market.pair, method)),
    );
    return marketOf(market.pair, readReserves({ reserves, token0, token1 }, { ptsi, usdc: market.usdc }));
  }

  async price(): Promise<PriceInfo> {
    const { params, asset, oracles } = await this.setup.read();
    const view = (method: string) => this.network.view(this.network.deployment.price, method);
    const askedFor = encodeAsset(asset);
    const { marketPrices } = this.network.deployment;
    const [report, stalenessSecs, accrued, ltvBps, median, mint, redeem, ...prices] = await Promise.all([
      view("last_report").then(readReport),
      view("staleness_secs").then(readInteger),
      view("nav_accrued").then(readAmount),
      view("max_ltv_bps").then(readInteger),
      refusal(view("oracle_median").then(readAmount)),
      refusal(view("mint_price").then(readAmount)),
      marketPrices ? refusal(view("redeem_price").then(readAmount)) : null,
      ...oracles.map(async ({ contractId, name, decimals }): Promise<OracleInput> => {
        const reply = await refusal(this.network.view(contractId, "lastprice", [askedFor]));
        const reading = readOraclePrice(reply.value, decimals);
        return { name, price: reading?.price ?? null, timestamp: reading?.timestamp ?? 0 };
      }),
    ]);
    const now = report.timestamp + stalenessSecs;
    return {
      now,
      nav: report.nav,
      navTimestamp: report.timestamp,
      navAccrued: accrued,
      oracles: classifyOracles(prices, now, accrued, params),
      oracleMedian: median.value,
      mintPrice: mint.value,
      mintPriceError: asVaultReads(mint.error),
      sellPrice: mint.value === null || ltvBps === 0 ? null : marketPrices ? mint.value : accrued,
      redeemPrice: redeem === null ? accrued : redeem.value,
      redeemPriceError: asVaultReads(redeem?.error ?? null),
      stalenessSecs,
      maxLtvBps: ltvBps,
      accrual: { ratePerDay: params.accrualRatePerDay, capSecs: params.accrualCapSecs },
    };
  }

  async limit(user: Address): Promise<Limit> {
    const [position, info, health] = await Promise.all([this.position(user), this.price(), this.health()]);
    const cap = info.mintPrice !== null && info.maxLtvBps > 0 ? maxDebt(position.collateral, info.mintPrice, info.maxLtvBps) : 0n;
    const open = position.state === "active" && !health.frozen && health.unbooked === 0n;
    return {
      maxDebt: cap,
      available: open && cap > position.debt ? cap - position.debt : 0n,
      collateralValue: mulDivFloor(position.collateral, info.mintPrice ?? info.navAccrued, SCALE),
      overLimit: position.debt > cap,
    };
  }

  async withdrawable(user: Address): Promise<bigint> {
    const [position, info, health] = await Promise.all([this.position(user), this.price(), this.health()]);
    return mostWithdrawable(position, info, health);
  }

  async agentOf(user: Address): Promise<AgentStatus | null> {
    const grant = readAgentGrant(await this.vault("agent_of", user));
    if (grant === null) return null;
    const { bond, vault } = this.network.deployment;
    const [now, allowance] = await Promise.all([
      this.network.ledgerTime(),
      // The bond answers 0 once the allowance has expired.
      this.network.view(bond, "allowance", [encodeAddress(user), encodeAddress(vault)]).then(readAmount),
    ]);
    const today = Math.floor(now / DAY);
    const { agent, limits, topups, repayments } = grant;
    return {
      agent,
      limits,
      addedToday: topups.day === today ? topups.used : 0n,
      repaidToday: repayments.day === today ? repayments.used : 0n,
      allowance,
    };
  }

  async history(): Promise<Receipt[]> {
    return this.session.history();
  }

  // ----------------------------------------------------------- activity

  /**
   * What the vault did, newest first, read back through the RPC's history until
   * there are `enough` entries or there is no more of it.
   */
  private async activity(enough: number): Promise<ActivityFeed> {
    const { network } = this;
    const { oldest, latest } = await network.eventRange();
    const chunks = ledgerChunks(oldest, latest);
    // Everything is wanted: ask for all the chunks at once. Otherwise newest first, one by one.
    const together = enough === Infinity ? chunks.length : 1;
    const items: Activity[] = [];
    let windowStart = 0;
    let now = 0;
    for (let next = 0; next < chunks.length && items.length < enough; next += together) {
      const replies = await Promise.all(
        chunks.slice(next, next + together).map(([start, end]) => network.contractEvents(network.deployment.vault, start, end)),
      );
      for (const { events, oldestTime, latestTime } of replies) {
        items.push(...events.flatMap((event) => decodeEvent(event, network.deployment.explorer) ?? []).reverse());
        windowStart = oldestTime;
        now = Math.max(now, latestTime);
      }
    }
    // The search starts a little after the RPC's oldest ledger, and the window must not claim more.
    const skipped = chunks.length === 0 ? 0 : chunks[chunks.length - 1][0] - oldest;
    windowStart += Math.ceil((skipped * (now - windowStart)) / Math.max(1, latest - oldest));
    return { items, now, windowStart, simulated: false };
  }

  async recentActivity(limit: number): Promise<ActivityFeed> {
    const feed = await this.activity(limit);
    return { ...feed, items: feed.items.slice(0, limit) };
  }

  /** The vault's events for one account, the test bonds it was given or bought, the dollars it sent and received, and this tab's receipts that the RPC does not hand out yet. */
  async activityOf(user: Address): Promise<ActivityFeed> {
    const { items, now, windowStart } = await this.past.account(user);
    const known = new Set(items.map(({ hash }) => hash));
    const receipts = this.session.history().flatMap((receipt, index) => activityOfReceipt(receipt, index) ?? []);
    const recent = [...receipts, ...this.session.purchases().map(activityOfPurchase), ...this.session.exchanges().map(activityOfExchange)].filter(({ hash }) => !known.has(hash));
    const all = listOf([...items, ...recent], user).reverse().sort((a, b) => b.time - a.time);
    return { items: all, now: Math.max(now, all[0]?.time ?? 0), windowStart, simulated: false };
  }

  /** The reports the RPC remembers. The one in force is always known, even when its event is gone. */
  async officialValues(): Promise<ValueHistory> {
    const { price } = this.network.deployment;
    const [{ items }, report, age] = await Promise.all([
      this.past.reports(),
      this.network.view(price, "last_report").then(readReport),
      this.network.view(price, "staleness_secs").then(readInteger),
    ]);
    const missing = items.at(-1)?.timestamp === report.timestamp ? [] : [{ ...report, since: report.timestamp }];
    return { values: [...items, ...missing], now: report.timestamp + age };
  }

  async usage(): Promise<Usage> {
    const { vault, ptsi } = this.network.deployment;
    const [feed, totals, supply] = await Promise.all([
      this.activity(Infinity),
      this.network.view(vault, "totals").then(readTotals),
      this.network.view(ptsi, "total_supply").then(readAmount),
    ]);
    return {
      ...feed,
      current: { bondsLocked: totals.collateral, dollarsOutstanding: supply, owed: totals.debt, reserve: totals.reserve },
      counted: summarize(feed.items),
    };
  }

  // ------------------------------------------------- lending and other USDC

  lending(user: Address | null): Promise<Lending> {
    return readLending(this.network, user);
  }

  async simulateLending(action: LendingAction): Promise<LendingChange[]> {
    return (await prepareLending(this.network, this.signer, action)).changes;
  }

  lend(action: LendingAction): Promise<LendingReceipt> {
    return sendLending(this.network, this.signers, this.signer, action);
  }

  get sellsBonds(): boolean {
    return this.network.deployment.desk !== null;
  }

  desk(user: Address): Promise<Desk> {
    return readDesk(this.network, user);
  }

  async buyBonds(user: Address, usdc: bigint, minBonds: bigint): Promise<Purchase> {
    const purchase = await buyAtDesk(this.network, this.signers, this.signer, { user, usdc, minBonds });
    this.session.addPurchase(purchase);
    return purchase;
  }

  takeTestUsdc(user: Address, amount: bigint): Promise<void> {
    return takeUsdc(this.network, this.signers, this.signer, { user, amount });
  }

  async bridge(user: Address | null): Promise<Bridge> {
    const { swapUsdc, lending } = this.network.deployment;
    const balance = (token: string | undefined, account: Address) =>
      token === undefined ? Promise.resolve(null) : balanceOrNull(this.network, token, account);
    const [own, recipientNow] = await Promise.all([
      user === null
        ? null
        : Promise.all([balance(CCTP_USDC, user), balance(swapUsdc, user), balance(lending?.usdc, user)]).then(
            ([circle, swapPool, lendingPool]) => ({ circle, swapPool, lendingPool }),
          ),
      balance(CCTP_USDC, RECORDED_TRANSFER.recipient),
    ]);
    return { simulated: false, own, recipientNow };
  }

  // --------------------------------------------------------- operations

  /**
   * The bond counts an allowance in ledgers, so its expiry is approximate: the
   * agent's own `expiresAt` is what ends the permission to the second.
   * Zero takes the allowance back and needs no expiry.
   */
  private async approval(operation: Extract<Operation, { kind: "approve_topups" }>): Promise<Approval> {
    const spender = this.network.deployment.vault;
    if (operation.amount < 0n) throw new PotosiError("InvalidAmount");
    if (operation.amount === 0n) return { spender, liveUntilLedger: 0 };
    const [now, ledger] = await Promise.all([this.network.ledgerTime(), this.network.latestLedger()]);
    const liveUntilLedger = ledger + Math.ceil((operation.expiresAt - now) / SECS_PER_LEDGER);
    if (operation.expiresAt < now || liveUntilLedger > U32_MAX) throw new PotosiError("InvalidAmount");
    return { spender, liveUntilLedger };
  }

  /** Checked here because a dry run would only ask for the missing signature, not refuse. */
  private async call(operation: Operation): Promise<ContractCall & { contractId: string }> {
    if (!allowedOn(this.network.info.name, operation.kind)) throw new PotosiError("NotAvailable");
    // Before any request: the signature the contract asks for has to be this client's.
    const signedBy = signerOf(operation);
    if (signedBy !== null && signedBy !== this.signer) throw new PotosiError("NotAuthorized");
    if (operation.kind === "send") this.checkSend(operation);
    const approval = operation.kind === "approve_topups" ? await this.approval(operation) : undefined;
    const call = encodeOperation(operation, approval);
    return { ...call, contractId: this.network.deployment[call.contract] };
  }

  /** What the token itself lets through and nobody wants: nothing, dollars to oneself, or to a contract of Potosí, which could never give them back. */
  private checkSend({ user, to, amount }: Extract<Operation, { kind: "send" }>): void {
    const { vault, bond, ptsi, price } = this.network.deployment;
    if (amount <= 0n) throw new PotosiError("InvalidAmount");
    if ([user, vault, bond, ptsi, price].includes(to)) throw new PotosiError("InvalidRecipient");
  }

  /** The account before the operation, and the price a withdrawal would be checked at. */
  private async before(operation: Operation, account: Address): Promise<{ state: AccountState; price: bigint | null }> {
    const [balances, position, mint] = await Promise.all([
      this.balances(account),
      this.position(account),
      operation.kind === "withdraw"
        ? refusal(this.network.view(this.network.deployment.price, "mint_price").then(readAmount))
        : null,
    ]);
    return { state: { balances, position }, price: mint?.value ?? null };
  }

  async simulate(operation: Operation): Promise<Effects> {
    return this.dryRun(operation).catch((error: unknown) => {
      throw operation.kind === "send" ? tokenError(error) : error;
    });
  }

  async submit(operation: Operation): Promise<Receipt> {
    return this.apply(operation).catch((error: unknown) => {
      throw operation.kind === "send" ? tokenError(error) : error;
    });
  }

  private async dryRun(operation: Operation): Promise<Effects> {
    const { method, args, contractId, event } = await this.call(operation);
    const [{ state, price }, events] = await Promise.all([
      this.before(operation, subjectOf(operation)),
      // Without a signer here (another account's client) the dry run still names it as the source.
      this.signers(this.signer)?.dryRun({ contractId, method, args }) ?? this.network.dryRun(this.signer, { contractId, method, args }),
    ]);
    const outcome = applyEvent(operation, state, findEvent(events, contractId, event), price);
    return buildEffects(operation, state, outcome);
  }

  private async apply(operation: Operation): Promise<Receipt> {
    const { method, args, contractId, event } = await this.call(operation);
    const signing = this.signers(this.signer);
    if (signing === null) throw new PotosiError("NotAuthorized");

    return this.network.exclusively(this.signer, async () => {
      const { state, price } = await this.before(operation, subjectOf(operation));
      const effectsFrom = (data: unknown) => buildEffects(operation, state, applyEvent(operation, state, data, price));
      // These two emit nothing when there was nothing to do, so no event is an answer.
      const mayBeSilent = operation.kind === "sync_freeze" || operation.kind === "revoke_agent";
      let expected: Effects | null = null;
      const { hash, time, events } = await signing.send({ contractId, method, args }, (dryRun) => {
        // Proves the reply can be read before anything is sent.
        expected = effectsFrom(findEvent(dryRun, contractId, event));
      });
      const applied = findEvent(events, contractId, event);
      const receipt: Receipt = {
        operation,
        signer: this.signer,
        // What the contract reports it did, which may differ from the dry run if something moved in between.
        effects: applied === null && !mayBeSilent ? expected! : effectsFrom(applied),
        hash,
        simulated: false,
        time,
        explorerUrl: this.network.transactionUrl(hash),
      };
      this.session.addReceipt(receipt);
      return receipt;
    });
  }
}
