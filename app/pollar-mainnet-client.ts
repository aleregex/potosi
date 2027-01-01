/**
 * Pollar's client for mainnet, the one of this page for everybody who needs it:
 * the login, the loan and the bolivianos (app/cash). It holds the session, so
 * two of them would be two visits. Imported only when somebody signs in on
 * mainnet or comes back signed in, like app/pollar-client.ts on testnet.
 */
import { Networks } from "@creit.tech/stellar-wallets-kit";
import { PollarClient, type RampDirection } from "@pollar/core";
import { bolivianRoutes } from "@/lib/cash";
import { makePollarClient } from "./pollar-client";

/** Its window offers only bolivianos and USDC on Stellar. What an order costs and gives is Pollar's answer, untouched. */
class BolivianClient extends PollarClient {
  override async getRampRoutes(direction: RampDirection) {
    const answer = await super.getRampRoutes(direction);
    return { ...answer, routes: bolivianRoutes(direction, answer.routes) };
  }
}

let made: { apiKey: string; client: PollarClient } | null = null;

/** `apiKey` is the publishable key of a mainnet app: lib/potosi/entry.ts lets no other through. */
export function pollarMainnetClient(apiKey: string): PollarClient {
  if (made?.apiKey !== apiKey) made = { apiKey, client: makePollarClient(apiKey, Networks.PUBLIC, BolivianClient) };
  return made.client;
}
