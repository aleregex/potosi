/**
 * Pollar's client for the browser. Only this module, app/pollar-mainnet-client.ts,
 * app/cash/cash-pollar.tsx and the development check import its packages, and it is itself imported only when somebody opens the
 * page to sign in or comes back signed in through Pollar.
 */
import { Networks } from "@creit.tech/stellar-wallets-kit";
import { PollarClient, type PollarClientConfig } from "@pollar/core";
import { browserPasskeyCeremony, browserRecoveryPasskey } from "@pollar/react";
import { stellarWalletsKitAdapters } from "@pollar/stellar-wallets-kit-adapter";
import type { PollarSdk } from "@/lib/potosi/soroban/pollar";

/**
 * Google's window. The client's own way of opening it leaves an empty window
 * behind when Pollar does not answer, and when the visitor cancels here.
 */
export const openGoogle: NonNullable<PollarClientConfig["openAuthUrl"]> = async ({ getUrl, signal }) => {
  // Before anything is waited for: a browser allows it only right after the press.
  const opened = window.open("about:blank", "_blank");
  const close = () => opened?.close();
  signal?.addEventListener("abort", close, { once: true });
  try {
    // What opens there never gets a hold of this page.
    if (opened) opened.opener = null;
    const url = await getUrl();
    if (url === null) return close();
    if (opened) opened.location.href = url;
    else window.open(url, "_blank", "noopener,noreferrer");
  } catch (error) {
    close();
    throw error;
  }
};

/** The network is the key's: `network` is for the visitor's own wallets, which have to sign for the same one. */
export function makePollarClient(apiKey: string, network: Networks, Client: typeof PollarClient = PollarClient): PollarClient {
  return new Client({
    apiKey,
    // Asks nothing by itself: the dashboard decides, as the stricter of the two wins. What it asks is shown by app/ui/pollar-question.tsx.
    confirmation: "auto",
    // They sign in the visitor's extension. "Not installed" is not worth a line in the console.
    walletAdapters: stellarWalletsKitAdapters({ network, logLevel: "warn" }),
    logLevel: "warn",
    openAuthUrl: openGoogle,
    passkey: browserPasskeyCeremony,
    recoveryPasskey: browserRecoveryPasskey,
  });
}

/** `apiKey` is the publishable key of a test app: lib/potosi/entry.ts lets no other through. */
export const pollarClient = (apiKey: string): PollarSdk => makePollarClient(apiKey, Networks.TESTNET);
