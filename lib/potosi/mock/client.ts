import { activityOfClosed, activityOfGrant, activityOfReceipt, listOf, summarize, type Activity, type ActivityFeed, type Usage } from "../activity";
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
  type ValueHistory,
} from "../client";
import type { Bridge } from "../bridge";
import type { Desk, Purchase } from "../desk";
import { PotosiError } from "../errors";
import type { ExitTerms } from "../exiting";
import type { Lending, LendingAction, LendingChange, LendingReceipt } from "../lending";
import { mostWithdrawable } from "../withdrawable";
import { DESK_ADDRESS, MockWorld } from "./world";

const newestFirst = (a: Activity, b: Activity) => b.time - a.time || (a.id < b.id ? 1 : -1);

/**
 * PotosiClient over a MockWorld. Several clients can share one world, each
 * signing with a different key, the way several wallets share one network.
 */
export class MockClient extends BaseClient {
  readonly mode = "mock" as const;
  readonly sellsBonds: boolean = true;

  constructor(
    readonly world: MockWorld,
    readonly signer: Address,
  ) {
    super();
  }

  as(signer: Address): PotosiClient {
    return new MockClient(this.world, signer);
  }

  async simulate(operation: Operation): Promise<Effects> {
    return this.world.simulate(this.signer, operation);
  }

  async submit(operation: Operation): Promise<Receipt> {
    return this.world.execute(this.signer, operation);
  }

  async position(user: Address): Promise<Position> {
    return this.world.position(user);
  }

  async closeClock(user: Address): Promise<CloseClock> {
    return this.world.closeClock(user);
  }

  async balances(address: Address): Promise<Balances> {
    return this.world.balances(address);
  }

  async price(): Promise<PriceInfo> {
    return this.world.price();
  }

  async limit(user: Address): Promise<Limit> {
    return this.world.limit(user);
  }

  async withdrawable(user: Address): Promise<bigint> {
    return mostWithdrawable(this.world.position(user), this.world.price(), this.world.health());
  }

  async health(): Promise<Health> {
    return this.world.health();
  }

  async exitTerms(): Promise<ExitTerms> {
    return this.world.exitTerms();
  }

  async marketPrice(): Promise<MarketPrice> {
    return this.world.marketPrice();
  }

  async agentOf(user: Address): Promise<AgentStatus | null> {
    return this.world.agentOf(user);
  }

  async history(): Promise<Receipt[]> {
    return this.world.history();
  }

  async lending(user: Address | null): Promise<Lending> {
    return this.world.lending(user);
  }

  async simulateLending(action: LendingAction): Promise<LendingChange[]> {
    return this.world.simulateLending(this.signer, action);
  }

  async lend(action: LendingAction): Promise<LendingReceipt> {
    return this.world.lend(this.signer, action);
  }

  async desk(user: Address): Promise<Desk> {
    return { available: true, contract: DESK_ADDRESS, simulated: true, ...this.world.desk(user) };
  }

  async buyBonds(user: Address, usdc: bigint, minBonds: bigint): Promise<Purchase> {
    return this.world.buyBonds(this.signer, user, usdc, minBonds);
  }

  async takeTestUsdc(user: Address, amount: bigint): Promise<void> {
    if (this.signer !== user) throw new PotosiError("NotAuthorized");
    const { usdc } = this.world.desk(user);
    if (usdc < amount) this.world.usdcFaucet(user, amount - usdc);
  }

  async bridge(user: Address | null): Promise<Bridge> {
    const account = user === null ? null : this.world.lending(user);
    const usdc = account?.available ? (account.account?.usdcWallet ?? 0n) : 0n;
    return {
      simulated: true,
      // Nothing crosses a chain in the simulation, and its swap pool cannot be traded in.
      own: user === null ? null : { circle: 0n, swapPool: 0n, lendingPool: usdc },
      recipientNow: null,
    };
  }

  private everything(): Activity[] {
    const operations = this.world.history().flatMap((receipt, index) => activityOfReceipt(receipt, index + 1) ?? []);
    return [...operations, ...this.world.closedLoans().map(activityOfClosed)].sort(newestFirst);
  }

  /** What the vault did. Dollars sent from one account to another are the token's. */
  private activity(): Activity[] {
    return this.everything().filter(({ kind }) => kind !== "send");
  }

  private feed(items: Activity[]): ActivityFeed {
    return { items, now: this.world.now(), windowStart: null, simulated: true };
  }

  async recentActivity(limit: number): Promise<ActivityFeed> {
    return this.feed(this.activity().slice(0, limit));
  }

  async activityOf(user: Address): Promise<ActivityFeed> {
    const grants = this.world.grantsTo(user).map(activityOfGrant);
    // The faucet belongs to the bond, dollars that are sent to their token, and the desk is no part of the vault: only the account's own list has them.
    return this.feed(listOf([...this.everything(), ...grants], user).sort(newestFirst));
  }

  async officialValues(): Promise<ValueHistory> {
    return this.world.officialValues();
  }

  async usage(): Promise<Usage> {
    const items = this.activity();
    const positions = this.world.positionOwners().map((owner) => this.world.position(owner));
    return {
      ...this.feed(items),
      current: {
        bondsLocked: positions.reduce((sum, position) => sum + position.collateral, 0n),
        dollarsOutstanding: this.world.ptsiSupply(),
        owed: positions.reduce((sum, position) => sum + position.debt, 0n),
        reserve: this.world.reserve(),
      },
      counted: summarize(items),
    };
  }
}
