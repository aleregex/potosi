/** Over-mint: ask for one unit more than the collateral allows. */
import { maxDebt, ONE, show } from "./break-it.ts";
import { account, position, Run, send, VAULT } from "./break-it-net.ts";
import { aboveLimit, deposit, mintCall } from "./break-it-terms.ts";

/** Left unused below the limit, which can fall a little while the data ages. */
const MARGIN = ONE / 10n;

export function overMint(run: Run): void {
  const user = account("attacker");
  const collateral = 100n * ONE;
  deposit(user, collateral);
  const { price, ltv } = aboveLimit(run, user);

  const allowed = maxDebt(collateral, price, ltv) - MARGIN;
  console.log(`  control: mint ${show(allowed)} PTSI, just under the limit`);
  send("the limit itself works", VAULT, user, mintCall(user.address, allowed));
  run.check(position(user.address).debt === allowed, "the mint under the limit did not happen");
}
