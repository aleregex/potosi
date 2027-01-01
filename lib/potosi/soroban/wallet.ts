/**
 * The visitor's own wallet extension, through the Stellar Development
 * Foundation's SDK (Varial, called Freighter before). The key never leaves the
 * wallet: it is handed a transaction and returns it signed. The SDK is loaded
 * only when the visitor asks for their wallet.
 */
import { TransactionBuilder, type Transaction } from "@stellar/stellar-sdk";
import type { WalletAccess } from "../backend";
import type { Address } from "../client";
import { PotosiError } from "../errors";
import type { SorobanNetwork, TransactionSigner } from "./network";
import type { Signers } from "./signer";
import type { SessionStore } from "./store";

/** The part of the SDK that is used here. */
export type WalletSdk = Pick<typeof import("@stellar/varial-sdk"), "isConnected" | "requestAccess" | "getNetwork" | "signTransaction">;

export const loadWalletSdk = async (): Promise<WalletSdk> => {
  const loaded = await import("@stellar/varial-sdk");
  // The package is one CommonJS bundle: some loaders put everything under `default`.
  return "requestAccess" in loaded ? loaded : (loaded as unknown as { default: WalletSdk }).default;
};

export interface WalletOptions {
  network: SorobanNetwork;
  session: SessionStore;
  load?: () => Promise<WalletSdk>;
  /** Makes sure the account exists on the network. */
  prepare(signer: TransactionSigner): Promise<void>;
}

export function walletAccount({ network, session, load = loadWalletSdk, prepare }: WalletOptions): WalletAccess & { signers: Signers } {
  const { passphrase } = network.info;
  // Only for the screens: nothing of what is signed or sent depends on who listens.
  const listeners = new Set<(asking: boolean) => void>();
  const tell = (asking: boolean) => listeners.forEach((listener) => listener(asking));
  const signerOf = (address: Address): TransactionSigner => ({
    address,
    // A person reads the request before approving it.
    validSecs: 300,
    async sign(transaction: Transaction) {
      const sdk = await load();
      // The wallet may have been moved to another network since it was connected. With real money that is asked again each time.
      if (network.info.name === "mainnet" && (await sdk.getNetwork()).networkPassphrase !== passphrase) throw new PotosiError("WalletWrongNetwork");
      tell(true);
      const { signedTxXdr, error } = await sdk.signTransaction(transaction.toXdr(), { address, networkPassphrase: passphrase }).finally(() => tell(false));
      if (error || !signedTxXdr) throw new PotosiError("WalletDeclined");
      const signed = TransactionBuilder.fromXdr(signedTxXdr, passphrase);
      // Only signatures are taken from the wallet, and only over what was asked.
      if (hex(transaction.hash()) !== hex(signed.hash())) throw new PotosiError("WalletDeclined");
      signed.signatures.forEach((signature) => transaction.addDecoratedSignature(signature));
    },
  });

  return {
    networkName: network.info.walletName,
    name: "Varial",
    async connect() {
      const sdk = await load();
      if (!(await sdk.isConnected()).isConnected) throw new PotosiError("WalletMissing");
      const { address, error } = await sdk.requestAccess();
      if (error || !address) throw new PotosiError("WalletDeclined");
      const chosen = await sdk.getNetwork();
      if (chosen.networkPassphrase !== passphrase) throw new PotosiError("WalletWrongNetwork");
      await prepare(signerOf(address));
      session.saveWallet(address);
      return address;
    },
    disconnect() {
      session.saveWallet(null);
      session.clearHistory();
    },
    current: () => session.wallet(),
    onAsk(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    signers: (address) => {
      if (session.wallet() !== address) return null;
      const signer = signerOf(address);
      return {
        address,
        dryRun: (invocation) => network.dryRun(address, invocation),
        send: (invocation, beforeSending) => network.invoke(signer, invocation, beforeSending),
        trust: (asset) => network.trust(signer, asset),
        classic: (operations) => network.classic(signer, operations),
      };
    },
  };
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
