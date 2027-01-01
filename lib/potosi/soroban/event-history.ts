/**
 * What the contracts' events say about the past, read once and then only from
 * where the last reading ended. The public RPC keeps about a week.
 */
import type { Activity } from "../activity";
import type { OfficialValue } from "../client";
import { decodeEvent, decodeMove, decodeReport, decodeTransfer, joinMoves, ledgerChunks, type TokenMove } from "./events";
import type { ContractEvents, SorobanNetwork } from "./network";

/** Ledgers read again, because the nodes of the public RPC are not all at the same one. */
const OVERLAP = 10;

export interface PastEvents<T> {
  /** Oldest first. */
  items: T[];
  now: number;
  /** Time of the oldest ledger that was looked through. */
  windowStart: number;
}

class EventLog<T> {
  private readonly items = new Map<string, T>();
  private next: number | null = null;
  private windowStart = 0;
  private reading: Promise<PastEvents<T>> | null = null;

  constructor(
    private readonly network: SorobanNetwork,
    private readonly fetch: (start: number, end: number) => Promise<ContractEvents>,
    private readonly decode: (event: ContractEvents["events"][number]) => T | null,
  ) {}

  read(): Promise<PastEvents<T>> {
    this.reading ??= this.load().finally(() => {
      this.reading = null;
    });
    return this.reading;
  }

  private async load(): Promise<PastEvents<T>> {
    const { oldest, latest } = await this.network.eventRange();
    const again = this.next !== null && this.next - OVERLAP > oldest;
    const chunks = again ? ledgerChunks(this.next! - OVERLAP, latest, 0) : ledgerChunks(oldest, latest);
    const replies = await Promise.all(chunks.map(([start, end]) => this.fetch(start, end)));
    for (const { events } of replies.reverse()) {
      for (const event of events) {
        const item = this.decode(event);
        if (item !== null) this.items.set(event.id, item);
      }
    }
    if (!again) this.windowStart = Math.max(0, ...replies.map(({ oldestTime }) => oldestTime));
    this.next = latest;
    return { items: [...this.items.values()], now: Math.max(0, ...replies.map(({ latestTime }) => latestTime)), windowStart: this.windowStart };
  }
}

export class EventHistory {
  private readonly accounts = new Map<string, EventLog<Activity>>();
  private readonly traders = new Map<string, EventLog<Activity | TokenMove>>();
  private values: EventLog<OfficialValue> | null = null;

  constructor(private readonly network: SorobanNetwork) {}

  /** What the vault did for one account, the test bonds it was given or bought, and the dollars it sent and received. */
  async account(account: string): Promise<PastEvents<Activity>> {
    const { network } = this;
    if (network.deployment.classicBond !== null) return this.trader(account);
    let log = this.accounts.get(account);
    if (log === undefined) {
      const { vault, bond, ptsi, desk } = network.deployment;
      const contracts = desk === null ? [vault, bond] : [vault, bond, desk.contractId];
      log = new EventLog(network, (start, end) => network.contractEvents(contracts, start, end, account, ptsi), (event) => (String(event.contractId) === ptsi ? decodeTransfer : decodeEvent)(event, network.deployment.explorer));
      this.accounts.set(account, log);
    }
    return log.read();
  }

  /**
   * The same where the bond is a classic asset: it has no faucet, and it is
   * bought and sold with no event of ours. What the tokens say of each
   * transaction is put together into the swap that it was.
   */
  private async trader(account: string): Promise<PastEvents<Activity>> {
    const { network } = this;
    const { deployment } = network;
    const { vault, bond, ptsi, swapUsdc } = deployment;
    let log = this.traders.get(account);
    if (log === undefined) {
      log = new EventLog(network, (start, end) => network.contractEvents(vault, start, end, account, [ptsi, bond, swapUsdc]), (event) => (String(event.contractId) === vault ? decodeEvent(event, deployment.explorer) : decodeMove(event, account, deployment)));
      this.traders.set(account, log);
    }
    const past = await log.read();
    return { ...past, items: joinMoves(past.items) };
  }

  /** The official values the price contract was given. */
  reports(): Promise<PastEvents<OfficialValue>> {
    const { network } = this;
    this.values ??= new EventLog(network, (start, end) => network.contractEvents(network.deployment.price, start, end), decodeReport);
    return this.values.read();
  }
}
