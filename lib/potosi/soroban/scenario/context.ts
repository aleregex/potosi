/** One scenario's contracts and keys, as the setup and the attacks use them. */
import type { Keypair } from "@stellar/stellar-sdk";
import type { ScenarioContract } from "../../break-it-live";
import type { Reading, Schedule, PriceParams } from "../../break-it-rules";
import type { Address, Position } from "../../client";
import { encodeAddress, encodeAsset, readAmount, readInteger, readPosition, readReport } from "../codec";
import type { SorobanNetwork } from "../network";
import { ASSET, ORACLES, need, type OraclePlan } from "./plan";

/** The limit's two inputs, as the contract answers them. */
export interface Terms {
  price: bigint;
  ltvBps: number;
}

type RawParams = Schedule & PriceParams;

/** Reads of the visitor's contracts. It never names a contract of the shared deployment. */
export class ScenarioContext {
  constructor(
    readonly network: SorobanNetwork,
    readonly owner: Keypair,
    readonly attacker: Keypair,
    private readonly contracts: Partial<Record<ScenarioContract, Address>>,
  ) {}

  id(contract: ScenarioContract): Address {
    return need(this.contracts, contract);
  }

  view(contract: ScenarioContract, method: string, ...addresses: Address[]): Promise<unknown> {
    return this.network.view(this.id(contract), method, addresses.map(encodeAddress));
  }

  amount(contract: ScenarioContract, method: string, ...addresses: Address[]): Promise<bigint> {
    return this.view(contract, method, ...addresses).then(readAmount);
  }

  position = async (user: Address): Promise<Position> => readPosition(await this.view("vault", "position", user));

  frozenAtBond = async (user: Address): Promise<boolean> => (await this.view("bond", "is_frozen", user)) === true;

  report = async () => readReport(await this.view("price", "last_report"));

  age = async () => readInteger(await this.view("price", "staleness_secs"));

  /** The parameters by their names in the contract, as numbers. */
  async params(): Promise<RawParams> {
    const fields = (await this.view("price", "params")) as Record<string, bigint | number>;
    return Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, Number(value)])) as unknown as RawParams;
  }

  async terms(): Promise<Terms> {
    const [price, ltv] = await Promise.all([this.amount("price", "mint_price"), this.view("price", "max_ltv_bps")]);
    return { price, ltvBps: readInteger(ltv) };
  }

  async reading(oracle: OraclePlan): Promise<Reading> {
    const last = (await this.network.view(this.id(oracle.contract), "lastprice", [encodeAsset(ASSET)])) as {
      price: unknown;
      timestamp: unknown;
    };
    return { name: oracle.name, decimals: oracle.decimals, price: readAmount(last.price), timestamp: readInteger(last.timestamp) };
  }

  readings = () => Promise.all(ORACLES.map((oracle) => this.reading(oracle)));
}
