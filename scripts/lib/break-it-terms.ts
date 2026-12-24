/** The mint terms of the deployed contracts, and the limit they give. */
import { oneAbove } from "../../lib/potosi/break-it-rules.ts";
import { maxDebt, show } from "./break-it.ts";
import {
  amountOf,
  BOND,
  position,
  PRICE,
  Run,
  send,
  simulate,
  VAULT,
  type Signer,
} from "./break-it-net.ts";

export interface Terms {
  price: bigint;
  ltv: number;
}

export function terms(): Terms {
  return {
    price: amountOf(PRICE, "mint_price"),
    ltv: Number(amountOf(PRICE, "max_ltv_bps")),
  };
}

export const mintCall = (user: string, amount: bigint) => [
  ...["mint", "--user", user, "--amount", `${amount}`],
];

/** Gives a new account bonds and deposits `collateral` of them. */
export function deposit(user: Signer, collateral: bigint, spare = 0n): void {
  const amount = `${collateral + spare}`;
  const faucet = ["faucet", "--to", user.address, "--amount", amount];
  send(`setup: faucet ${show(collateral + spare)} TBOND`, BOND, user, faucet);
  const call = ["deposit", "--user", user.address, "--amount", `${collateral}`];
  send(`setup: deposit ${show(collateral)} bonds`, VAULT, user, call);
}

/**
 * Mints one unit above the limit computed from the contract's own price and
 * limit. Returns the terms used. The terms are read again after the simulation
 * and the attempt is repeated if they moved meanwhile.
 */
export function aboveLimit(run: Run, user: Signer): Terms {
  const { collateral, debt } = position(user.address);
  for (let attempt = 0; attempt < 3; attempt++) {
    const before = terms();
    const limit = maxDebt(collateral, before.price, before.ltv);
    const amount = oneAbove(limit, debt);
    const found = simulate(VAULT, user, mintCall(user.address, amount));
    const after = terms();
    if (before.price !== after.price || before.ltv !== after.ltv) continue;
    console.log(
      `    mint_price ${show(before.price)}, max_ltv_bps ${before.ltv}, ` +
        `collateral ${show(collateral)}: limit ${show(limit)} PTSI`,
    );
    run.attempt(`mint ${show(amount)} PTSI, one unit above what is left of the limit`);
    run.outcome("mint one unit above the limit", 4, found);
    return before;
  }
  throw new Error("the price or the limit moved on three attempts in a row");
}
