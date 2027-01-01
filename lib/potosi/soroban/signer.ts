/**
 * How an account signs a call and gets it applied. Two kinds exist: the test
 * key kept in this browser (here), and a passkey smart account (./passkey).
 */
import type { SorobanEvent, xdr } from "@stellar/stellar-sdk";
import type { Address } from "../client";
import type { Confirmed, Invocation, SorobanNetwork } from "./network";
import type { SessionStore } from "./store";

export interface AccountSigner {
  readonly address: Address;
  /** Runs the call without sending it. Returns the events it would emit. */
  dryRun(invocation: Invocation): Promise<SorobanEvent[]>;
  /**
   * Signs, sends and waits until the network has decided. `beforeSending` sees
   * the dry run's events and can still stop everything by throwing.
   */
  send(invocation: Invocation, beforeSending?: (events: SorobanEvent[]) => void): Promise<Confirmed>;
  /** Lets the account hold a classic asset, `CODE:ISSUER`. Absent for contract accounts, which need nothing. */
  trust?(asset: string): Promise<Confirmed>;
  /** Signs and sends classic operations of the account, such as a payment through Stellar's exchange. Absent for contract accounts. */
  classic?(operations: xdr.Operation[]): Promise<Confirmed>;
}

/** The signer of an address, or null when nothing here can sign for it. */
export type Signers = (address: Address) => AccountSigner | null;

/** The keys of this tab: each is the source of its own transactions and pays their fees. */
export function sessionKeySigners(network: SorobanNetwork, session: SessionStore): Signers {
  return (address) => {
    const keypair = [session.account()?.keypair, session.helper()?.keypair].find((key) => key?.publicKey() === address);
    if (keypair === undefined) return null;
    return {
      address,
      dryRun: (invocation) => network.dryRun(address, invocation),
      send: (invocation, beforeSending) => network.invoke(keypair, invocation, beforeSending),
      trust: (asset) => network.trust(keypair, asset),
      classic: (operations) => network.classic(keypair, operations),
    };
  };
}
