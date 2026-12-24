import {
  BaseClient,
  type Address,
  type AgentStatus,
  type Balances,
  type Effects,
  type Health,
  type Limit,
  type MarketPrice,
  type Operation,
  type Position,
  type PotosiClient,
  type PriceInfo,
  type Receipt,
} from "../client";
import { MockWorld } from "./world";

/**
 * PotosiClient over a MockWorld. Several clients can share one world, each
 * signing with a different key, the way several wallets share one network.
 */
export class MockClient extends BaseClient {
  readonly mode = "mock" as const;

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

  async balances(address: Address): Promise<Balances> {
    return this.world.balances(address);
  }

  async price(): Promise<PriceInfo> {
    return this.world.price();
  }

  async limit(user: Address): Promise<Limit> {
    return this.world.limit(user);
  }

  async health(): Promise<Health> {
    return this.world.health();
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
}
