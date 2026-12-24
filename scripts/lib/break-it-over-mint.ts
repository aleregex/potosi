/** Over-mint: ask for one unit more than the collateral allows. */
import { COLLATERAL, MARGIN } from "../../lib/potosi/break-it-rules.ts";
import { maxDebt, show } from "./break-it.ts";
import { account, position, Run, send, VAULT } from "./break-it-net.ts";
import { aboveLimit, deposit, mintCall } from "./break-it-terms.ts";

export function overMint(run: Run): void {
  const user = account("attacker");
  const collateral = COLLATERAL;
  deposit(user, collateral);
  const { price, ltv } = aboveLimit(run, user);

  const allowed = maxDebt(collateral, price, ltv) - MARGIN;
  console.log(`  control: mint ${show(allowed)} PTSI, just under the limit`);
  send("the limit itself works", VAULT, user, mintCall(user.address, allowed));
  run.check(position(user.address).debt === allowed, "the mint under the limit did not happen");
}
