/**
 * Borrows and repays on the Blend v2 pool of PTSI on Stellar testnet, with real
 * transactions and a throwaway account.
 *
 * Usage: pnpm blend:demo
 *
 * 1. The account gets PTSI the way any user does, and supplies it as collateral.
 * 2. It borrows Blend's test USDC within the factors.
 * 3. It asks for more than they allow: the pool refuses.
 * 4. It repays everything and takes its collateral back.
 *
 * The account is created for the run, funded by Friendbot and kept in a
 * temporary CLI config directory that is deleted on exit. The exit status is 0
 * only if every expectation holds. It needs the pool (pnpm markets:setup), the
 * `stellar` CLI and a fresh test price of the vault, for which it waits.
 *
 * Testnet only. The USDC is Blend's test token. The pool is told that PTSI and
 * it are each worth 1: that is assumed, not measured.
 */
import { account, balance, health, PTSI, send, simulate, type Signer } from "./lib/break-it-net.ts";
import {
  borrowLimit,
  healthFactor,
  meetsThreshold,
  ONE,
  POOL_ERRORS,
  REQUEST,
  requests,
} from "./lib/blend.ts";
import {
  assertBlend,
  backstopData,
  BLEND_USDC,
  ensureTrustline,
  held,
  oracleAge,
  poolConfig,
  positionIn,
  recordedBlend,
  reserveState,
} from "./lib/blend-net.ts";
import { borrow } from "./lib/markets-borrow.ts";
import { quote, swap } from "./lib/markets-net.ts";
import { show } from "./lib/peg.ts";

/** The XLM token contract: blend-utils testnet.contracts.json and `stellar contract id asset`. */
const XLM = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const SUPPLIED = 100n * ONE;
const BORROWED = 60n * ONE;
/** With what is borrowed, just under the limit, and then over it. */
const STILL_ALLOWED = 7n * ONE;
const TOO_MUCH = 10n * ONE;
/** XLM swapped for the little USDC that pays the interest. */
const INTEREST_XLM = 5n * ONE;
/** More than anybody holds: the pool takes what is there. */
const ALL = 9_223_372_036_854_775_807n;
const INVALID_HF = 1205;

function check(ok: boolean, what: string): void {
  if (!ok) throw new Error(`unexpected result: ${what}`);
  console.log(`  ok: ${what}`);
}

function submitCall(user: Signer, type: number, asset: string, amount: bigint): string[] {
  return [
    ...["submit", "--from", user.address, "--spender", user.address, "--to", user.address],
    ...["--requests", requests([type, asset, amount])],
  ];
}

async function main(): Promise<void> {
  assertBlend();
  const market = recordedBlend();
  if (!market?.pool || !market.oracle || market.ptsi !== PTSI) {
    throw new Error("no pool: run pnpm markets:setup");
  }
  const { pool, oracle } = market;
  const age = oracleAge(oracle);
  if (age === null || age > 24 * 60 * 60) {
    throw new Error("the pool's test price is older than a day: run pnpm markets:setup");
  }
  const { status } = poolConfig(pool);
  console.log(`pool ${pool}`);
  check(status <= 1, `the pool lends (status ${status})`);
  check(meetsThreshold(backstopData(pool)), "its backstop meets Blend's threshold");
  const cFactor = BigInt(reserveState(pool, PTSI).config.c_factor);
  const lFactor = BigInt(reserveState(pool, BLEND_USDC).config.l_factor);
  const limit = borrowLimit(SUPPLIED, cFactor, lFactor);
  console.log(
    `  factors: PTSI collateral ${show(cFactor)}, USDC liability ${show(lFactor)}; ` +
      `${show(SUPPLIED)} PTSI allows just under ${show(limit)} USDC`,
  );

  console.log("\n1. PTSI from the vault");
  const user = account("borrower");
  await borrow("borrower", user, SUPPLIED);
  ensureTrustline(user, "USDC");

  const position = () => {
    const { ptsi, usdc } = positionIn(pool, user.address);
    const hf = healthFactor(ptsi.collateral, cFactor, usdc.debt, lFactor);
    console.log(
      `    in the pool: ${show(ptsi.collateral)} PTSI collateral, ${show(usdc.debt)} USDC owed, ` +
        `health factor ${hf === null ? "none" : show(hf)}\n` +
        `    in the wallet: ${show(balance(PTSI, user.address))} PTSI, ` +
        `${show(held(BLEND_USDC, user.address))} USDC`,
    );
    return { ptsi, usdc };
  };
  position();

  console.log("\n2. Supply PTSI as collateral");
  send(
    `borrower: supply ${show(SUPPLIED)} PTSI as collateral`,
    pool,
    user,
    submitCall(user, REQUEST.supplyCollateral, PTSI, SUPPLIED),
  );
  let now = position();
  // The pool rounds down: up to a few stroops.
  check(now.ptsi.collateral >= SUPPLIED - 10n, "the collateral is in the pool");

  console.log("\n3. Borrow USDC within the factors");
  send(
    `borrower: borrow ${show(BORROWED)} USDC`,
    pool,
    user,
    submitCall(user, REQUEST.borrow, BLEND_USDC, BORROWED),
  );
  now = position();
  check(held(BLEND_USDC, user.address) === BORROWED, "the USDC arrived");
  check(now.usdc.debt >= BORROWED && now.usdc.debt < BORROWED + ONE / 1000n, "the debt is recorded");

  console.log("\n4. Borrow more than the factors allow");
  console.log(`  for comparison: ${show(STILL_ALLOWED)} USDC more, ${show(BORROWED + STILL_ALLOWED)} in all`);
  const allowed = simulate(pool, user, submitCall(user, REQUEST.borrow, BLEND_USDC, STILL_ALLOWED));
  check(allowed === null, "the pool would accept it (simulated, not submitted)");
  console.log(
    `  attempt: ${show(TOO_MUCH)} USDC more, ${show(BORROWED + TOO_MUCH)} in all, over ${show(limit)}`,
  );
  const code = simulate(pool, user, submitCall(user, REQUEST.borrow, BLEND_USDC, TOO_MUCH));
  const name = code === null ? "it SUCCEEDED" : `error ${code} ${POOL_ERRORS[code] ?? "(unnamed)"}`;
  console.log(`    rejected in simulation, not submitted -> ${name}`);
  check(code === INVALID_HF, "the pool refuses it: InvalidHf");
  check(held(BLEND_USDC, user.address) === BORROWED, "nothing more was borrowed");

  console.log("\n5. Repay");
  // Interest has accrued, so the debt is a little over what was borrowed.
  const minimum = (quote(INTEREST_XLM, XLM, BLEND_USDC) * 95n) / 100n;
  swap(
    `borrower: swap ${show(INTEREST_XLM)} XLM for USDC on Soroswap, for the interest`,
    user,
    XLM,
    BLEND_USDC,
    INTEREST_XLM,
    minimum,
  );
  const before = held(BLEND_USDC, user.address);
  const owed = positionIn(pool, user.address).usdc.debt;
  console.log(`    owed ${show(owed)} USDC, held ${show(before)}`);
  // The pool takes only the debt and returns the rest in the same transaction.
  send(
    "borrower: repay all the USDC owed",
    pool,
    user,
    submitCall(user, REQUEST.repay, BLEND_USDC, before),
  );
  now = position();
  const paid = before - held(BLEND_USDC, user.address);
  console.log(`    paid ${show(paid)} USDC, of it ${show(paid - BORROWED)} interest`);
  check(now.usdc.debt === 0n, "nothing is owed");
  check(paid >= owed && paid < BORROWED + ONE / 1000n, "only the debt was taken");

  console.log("\n6. Withdraw the collateral");
  send(
    "borrower: withdraw all the PTSI",
    pool,
    user,
    submitCall(user, REQUEST.withdrawCollateral, PTSI, ALL),
  );
  now = position();
  check(now.ptsi.collateral === 0n, "no collateral is left in the pool");
  check(balance(PTSI, user.address) >= SUPPLIED - 10n, "the PTSI is back in the wallet");

  check(health().shortfall === "0", "the vault is still healthy");
  console.log("\nEvery expectation held.");
}

main().catch((error: unknown) => {
  console.error(`blend:demo: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
