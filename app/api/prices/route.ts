/** Refreshes the testnet price sources when their readings are old. See services/prices/in-app.ts. */
import { answerPrices } from "@/services/prices/in-app";

/** A refresh is answered once its transactions are in a ledger: about 20 seconds. */
export const maxDuration = 60;

export function POST(request: Request): Promise<Response> {
  return answerPrices(request);
}
