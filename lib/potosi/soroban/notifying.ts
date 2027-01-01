/** The client that a page uses: it tells the app about every change this tab makes, on any network. */
import type { Address, PotosiClient } from "../client";
import { SorobanClient, type PriceSetupReader } from "./client";
import type { EventHistory } from "./event-history";
import type { SorobanNetwork } from "./network";
import type { Signers } from "./signer";
import type { SessionStore } from "./store";

interface Shared {
  network: SorobanNetwork;
  session: SessionStore;
  setup: PriceSetupReader;
  signers: Signers;
  past: EventHistory;
  changed: () => void;
}

/** One for each account that signs, or a read-only one for none. */
export function notifyingClients({ network, session, setup, signers, past, changed }: Shared): (account: Address | null) => PotosiClient {
  /** Also after a failure: the reason may be that the numbers on screen are old. */
  const telling = <T>(work: Promise<T>): Promise<T> => work.finally(changed);

  class NotifyingClient extends SorobanClient {
    override as(signer: Address) {
      return new NotifyingClient(network, session, signer, setup, signers, past);
    }
    override submit(...args: Parameters<SorobanClient["submit"]>) {
      return telling(super.submit(...args));
    }
    override lend(...args: Parameters<SorobanClient["lend"]>) {
      return telling(super.lend(...args));
    }
    override buyBonds(...args: Parameters<SorobanClient["buyBonds"]>) {
      return telling(super.buyBonds(...args));
    }
    override takeTestUsdc(...args: Parameters<SorobanClient["takeTestUsdc"]>) {
      return telling(super.takeTestUsdc(...args));
    }
    override exchange(...args: Parameters<SorobanClient["exchange"]>) {
      return telling(super.exchange(...args));
    }
    override trustBond() {
      return telling(super.trustBond());
    }
  }
  return (account) => new NotifyingClient(network, session, account ?? "", setup, signers, past);
}
