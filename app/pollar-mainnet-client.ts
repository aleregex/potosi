/**
 * Pollar's client for mainnet, the one of this page for everybody who needs it:
 * it holds the session, so two of them would be two visits. Imported only when
 * somebody signs in on mainnet, like app/pollar-client.ts on testnet.
 */
import { Networks } from "@creit.tech/stellar-wallets-kit";
import type { PollarClient } from "@pollar/core";
import { makePollarClient } from "./pollar-client";

let made: { apiKey: string; client: PollarClient } | null = null;

/** `apiKey` is the publishable key of a mainnet app: lib/potosi/entry.ts lets no other through. */
export function pollarMainnetClient(apiKey: string): PollarClient {
  if (made?.apiKey !== apiKey) made = { apiKey, client: makePollarClient(apiKey, Networks.PUBLIC) };
  return made.client;
}
