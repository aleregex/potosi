import {
  BaseClient,
  type Address,
  type Balances,
  type Effects,
  type Health,
  type Limit,
  type Operation,
  type Position,
  type PotosiClient,
  type PriceInfo,
  type Receipt,
} from "../client";
import { PotosiError, isPotosiError, type ErrorName } from "../errors";
import type { Params } from "../params";
import { classifyOracles, maxDebt, type OracleInput } from "../pricing";
import { SCALE, mulDivFloor } from "../units";
import {
  applyVaultEvent,
  buildEffects,
  encodeAddress,
  encodeAsset,
  encodeOperation,
  findVaultEvent,
    readAmount,
  readHealth,
  readInteger,
  readOraclePrice,
  readPosition,
  readPriceParams,
  readReport,
  readStrings,
  type AccountState,
  type VaultCall,
} from "./codec";
import { transactionUrl } from "./deployment";
import type { SorobanNetwork } from "./network";
import type { SessionStore } from "./store";

/** What the price contract is set up with. It changes only when its admin changes it. */
interface PriceSetup {
  params: Params;
  asset: unknown;
  oracles: Array<{ contractId: string; name: string; decimals: number }>;
}

const SETUP_LIFETIME_MS = 10 * 60_000;

/** Keeps a contract's refusal as a value. A network failure still throws. */
async function refusal<T>(read: Promise<T>): Promise<{ value: T; error: null } | { value: null; error: ErrorName }> {
  try {
    return { value: await read, error: null };
  } catch (error) {
    if (isPotosiError(error) && error.errorName !== "NetworkUnavailable") return { value: null, error: error.errorName };
    throw error;
  }
}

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

/** PotosiClient over the contracts deployed on Stellar testnet. */
export class SorobanClient extends BaseClient {
  readonly mode = "testnet" as const;

  constructor(
    private readonly network: SorobanNetwork,
    private readonly session: SessionStore,
    readonly signer: Address,
    private readonly setup: PriceSetupReader = new PriceSetupReader(network),
  ) {
    super();
  }

  as(signer: Address): PotosiClient {
    return new SorobanClient(this.network, this.session, signer, this.setup);
  }

  // -------------------------------------------------------------- reads

  private vault(method: string, ...addresses: Address[]): Promise<unknown> {
    return this.network.view(this.network.deployment.vault, method, addresses.map(encodeAddress));
  }

  async position(user: Address): Promise<Position> {
    return readPosition(await this.vault("position", user));
  }

  async balances(address: Address): Promise<Balances> {
    const { bond, ptsi } = this.network.deployment;
    const read = (token: string) => this.network.view(token, "balance", [encodeAddress(address)]).then(readAmount);
    const [bonds, dollars] = await Promise.all([read(bond), read(ptsi)]);
    return { bond: bonds, ptsi: dollars };
  }

  async health(): Promise<Health> {
    return readHealth(await this.vault("health"));
  }

  async price(): Promise<PriceInfo> {
    const { params, asset, oracles } = await this.setup.read();
    const view = (method: string) => this.network.view(this.network.deployment.price, method);
    const askedFor = encodeAsset(asset);
    const [report, stalenessSecs, accrued, ltvBps, median, mint, ...prices] = await Promise.all([
      view("last_report").then(readReport),
      view("staleness_secs").then(readInteger),
      view("nav_accrued").then(readAmount),
      view("max_ltv_bps").then(readInteger),
      refusal(view("oracle_median").then(readAmount)),
      refusal(view("mint_price").then(readAmount)),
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
      // The vault reads any other failure of the price contract the same way.
      mintPriceError: mint.error === null || mint.error === "PriceDeviation" ? mint.error : "NotEnoughOracles",
      stalenessSecs,
      maxLtvBps: ltvBps,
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

  async history(): Promise<Receipt[]> {
    return this.session.history();
  }

  // --------------------------------------------------------- operations

  /** Checked here because a dry run would only ask for the missing signature, not refuse. */
  private call(operation: Operation): VaultCall {
    const call = encodeOperation(operation);
    if (call.authorizer !== this.signer) throw new PotosiError("NotAuthorized");
    return call;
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
    const { method, args, authorizer, event } = this.call(operation);
    const { vault } = this.network.deployment;
    const [{ state, price }, events] = await Promise.all([
      this.before(operation, authorizer),
      this.network.dryRun(this.signer, { contractId: vault, method, args }),
    ]);
    const outcome = applyVaultEvent(operation, state, findVaultEvent(events, vault, event), price);
    return buildEffects(operation, state, outcome);
  }

  async submit(operation: Operation): Promise<Receipt> {
    const { method, args, authorizer, event } = this.call(operation);
    const keypair = this.session.account()?.keypair;
    if (keypair?.publicKey() !== authorizer) throw new PotosiError("NotAuthorized");
    const { vault } = this.network.deployment;

    return this.network.exclusively(authorizer, async () => {
      const { state, price } = await this.before(operation, authorizer);
      const effectsFrom = (data: unknown) => buildEffects(operation, state, applyVaultEvent(operation, state, data, price));
      let expected: Effects | null = null;
      const { hash, time, events } = await this.network.invoke(keypair, { contractId: vault, method, args }, (dryRun) => {
        // Proves the reply can be read before anything is sent.
        expected = effectsFrom(findVaultEvent(dryRun, vault, event));
      });
      const applied = findVaultEvent(events, vault, event);
      const receipt: Receipt = {
        operation,
        signer: this.signer,
        // What the vault reports it did, which may differ from the dry run if the price moved in between.
        effects: applied === null ? expected! : effectsFrom(applied),
        hash,
        simulated: false,
        time,
        explorerUrl: transactionUrl(hash),
      };
      this.session.addReceipt(receipt);
      return receipt;
    });
  }
}
