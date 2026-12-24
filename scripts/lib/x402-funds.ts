/** PTSI for a throwaway account, taken the real way: faucet bonds, lock them, take dollars. */
import { ONE } from "./break-it.ts";
import { send, VAULT, type Signer } from "./break-it-net.ts";
import { deposit, mintCall, terms } from "./break-it-terms.ts";

const BONDS = 10n * ONE;
/** Left unlocked: the demo tries to pay with them. */
const SPARE = 1n * ONE;
export const DOLLARS = 1n * ONE;

export function fundWithDollars(payer: Signer): void {
  try {
    terms();
  } catch (error) {
    throw new Error(
      "the price contract gives no mint price, probably because the test oracle readings expired.\n" +
        (error as Error).message,
    );
  }
  deposit(payer, BONDS, SPARE);
  send("setup: the payer takes 1 PTSI", VAULT, payer, mintCall(payer.address, DOLLARS));
}
