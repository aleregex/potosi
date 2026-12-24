/**
 * Smart Account Kit, set up for Potosí. Imported only when a passkey is used:
 * a visitor with a test key never downloads it.
 */
import { Networks } from "@stellar/stellar-sdk";
import type { PasskeyKit } from "./access";
import { PASSKEY_DEPLOYMENT } from "./config";

export async function loadPasskeyKit(rpcUrl: string, sponsorUrl: string): Promise<PasskeyKit> {
  const { IndexedDBStorage, SmartAccountKit } = await import("smart-account-kit");
  return new SmartAccountKit({
    rpcUrl,
    networkPassphrase: Networks.TESTNET,
    accountWasmHash: PASSKEY_DEPLOYMENT.accountWasmHash,
    webauthnVerifierAddress: PASSKEY_DEPLOYMENT.webauthnVerifier,
    // The kit's relayer is our sponsor. Nothing is ever paid by the browser.
    relayerUrl: sponsorUrl,
    rpName: "Potosí",
    // Public data only: credential ids, public keys and account addresses.
    storage: new IndexedDBStorage(),
  });
}
