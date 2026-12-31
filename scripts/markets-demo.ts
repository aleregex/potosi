/**
 * Shows the PTSI/USDC pool on Stellar testnet keeping its peg, with real
 * transactions and throwaway accounts.
 *
 * Usage: pnpm markets:demo
 *
 * 1. A small swap PTSI to USDC and back: each pays exactly the router's quote.
 * 2. A large sale of PTSI moves the price more than 1%, and peg:check fails.
 * 3. An arbitrageur buys the cheap PTSI with USDC and redeems it at the vault
 *    for bonds worth 1 each, less the fee. The price returns towards 1.
 *
 * The accounts are created for the run, funded by Friendbot and kept in a
 * temporary CLI config directory that is deleted on exit. The exit status is 0
 * only if every expectation holds. It needs the pool (pnpm markets:setup), the
 * `stellar` CLI and a fresh test price, for which it waits.
 *
 * Testnet only. USDC is Soroswap's test token, taken here to be worth 1.
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  account,
  amountOf,
  balance,
  BOND,
  health,
  PRICE,
  PTSI,
  send,
  VAULT,
  view,
  type Signer,
} from "./lib/break-it-net.ts";
import { borrow, ensureBonds, waitForTerms } from "./lib/markets-borrow.ts";
import {
  assertSoroswap,
  mintUsdc,
  quote,
  recordedMarket,
  reserves,
  swap,
  USDC,
  usdcBalance,
} from "./lib/markets-net.ts";
import {
  amountOut,
  arbitrageFloor,
  deviationBps,
  offPeg,
  price,
  ptsiToSellFor,
  usdcToBuyFor,
} from "../lib/potosi/pool.ts";
import { ONE, redeemedBonds, show } from "./lib/peg.ts";

const SMALL = 2n * ONE;
/** The smallest amount accepted below the quote of the small swap: 0.5%. */
const SLIPPAGE_BPS = 50n;

function check(ok: boolean, what: string): void {
  if (!ok) throw new Error(`unexpected result: ${what}`);
  console.log(`  ok: ${what}`);
}

/** Runs `pnpm peg:check --json` and returns its report and exit status. */
function pegCheck() {
  const script = fileURLToPath(new URL("peg-check.ts", import.meta.url));
  const run = spawnSync(process.execPath, [script, "--json"], {
    encoding: "utf8",
    timeout: 300_000,
  });
  if (run.status !== 0 && run.status !== 1) throw new Error(`peg:check failed:\n${run.stderr}`);
  console.log(`  peg:check (exit ${run.status}) ${run.stdout.trim()}`);
  return run.status;
}

/** Swaps at the quote, then compares what arrived with it. */
function swapAsQuoted(
  pair: string,
  who: string,
  signer: Signer,
  from: string,
  amountIn: bigint,
): bigint {
  const to = from === PTSI ? USDC : PTSI;
  const names = from === PTSI ? ["PTSI", "USDC"] : ["USDC", "PTSI"];
  const held = () => (to === USDC ? usdcBalance(signer.address) : balance(PTSI, signer.address));
  const pool = reserves(pair);
  const expected = quote(amountIn, from, to);
  const [reserveIn, reserveOut] = from === PTSI ? [pool.ptsi, pool.usdc] : [pool.usdc, pool.ptsi];
  check(amountOut(amountIn, reserveIn, reserveOut) === expected, "our math gives the router's quote");
  const minimum = (expected * (10_000n - SLIPPAGE_BPS)) / 10_000n;
  const before = held();
  const label = `${who}: swap ${show(amountIn)} ${names[0]} for ${names[1]}`;
  swap(label, signer, from, to, amountIn, minimum);
  const received = held() - before;
  console.log(
    `    expected ${show(expected)}, minimum ${show(minimum)}, received ${show(received)} ${names[1]}`,
  );
  check(received >= minimum && received === expected, "received the quoted amount");
  return received;
}

function showPool(label: string, pair: string) {
  const pool = reserves(pair);
  console.log(
    `  ${label}: ${show(pool.ptsi)} PTSI, ${show(pool.usdc)} USDC, ` +
      `price ${show(price(pool))}, deviation ${deviationBps(pool)} bps`,
  );
  return pool;
}

/** `redeem` pays from the bonds the vault holds in reserve. */
async function ensureReserve(needed: bigint): Promise<void> {
  const reserve = () => BigInt((view(VAULT, "totals") as { reserve: string }).reserve);
  const found = reserve();
  console.log(`  vault reserve ${show(found)} bonds, redemption needs ${show(needed)}`);
  if (found >= needed) {
    console.log("  earlier sales left enough in the reserve: plain redeem works, no sale needed");
    return;
  }
  console.log("  not enough: another account sells bonds to the vault first (docs/vault.md)");
  await waitForTerms();
  const supplier = account("supplier");
  const amount = needed - found + ONE;
  ensureBonds("supplier", supplier, amount);
  send(`supplier: sell ${show(amount)} bonds to the vault`, VAULT, supplier, [
    ...["sell", "--user", supplier.address, "--bond_amount", `${amount}`],
  ]);
  check(reserve() >= needed, "the reserve now covers the redemption");
}

async function main(): Promise<void> {
  assertSoroswap();
  const market = recordedMarket();
  if (!market?.pair || market.ptsi !== PTSI) throw new Error("no pool: run pnpm markets:setup");
  const { pair } = market;
  console.log(`pool ${pair}`);
  const healthBefore = health();
  check(!healthBefore.frozen && healthBefore.shortfall === "0", "the vault is healthy");
  showPool("at the start", pair);

  console.log("\n1. A small swap, there and back");
  const trader = account("trader");
  await borrow("trader", trader, SMALL);
  const usdc = swapAsQuoted(pair, "trader", trader, PTSI, SMALL);
  const returned = swapAsQuoted(pair, "trader", trader, USDC, usdc);
  check(returned < SMALL, `the round trip cost ${show(SMALL - returned)} PTSI in fees`);

  console.log("\n2. A large sale of PTSI");
  const before = showPool("before", pair);
  // 5% below 1, or below the price if it is already under 1.
  const low = ((price(before) < ONE ? price(before) : ONE) * 95n) / 100n;
  const size = ptsiToSellFor(low, before);
  const seller = account("seller");
  await borrow("seller", seller, size);
  swapAsQuoted(pair, "seller", seller, PTSI, size);
  const sold = showPool("after the sale", pair);
  check(offPeg(sold) && deviationBps(sold) < 0n, "PTSI is more than 100 bps below 1");
  check(pegCheck() === 1, "peg:check flags it");

  console.log("\n3. The arbitrage: buy in the pool, redeem at the vault");
  const { redeem_fee_bps } = view(VAULT, "config") as { redeem_fee_bps: number };
  const feeBps = BigInt(redeem_fee_bps);
  const floor = arbitrageFloor(feeBps);
  const pay = usdcToBuyFor(floor, sold);
  console.log(`  buying pays until the pool price is ${show(floor)}: spend ${show(pay)} USDC`);
  const arbitrageur = account("arbitrageur");
  await mintUsdc(arbitrageur.address);
  check(usdcBalance(arbitrageur.address) >= pay, "the faucet gave enough USDC");
  const nav = () => amountOf(PRICE, "nav_accrued");
  // What the vault counts a bond at when it gives one for PTSI: never under the official value (docs/vault.md).
  const redeemPrice = () => amountOf(PRICE, "redeem_price");
  const planned = redeemedBonds(amountOut(pay, sold.usdc, sold.ptsi), nav(), feeBps);
  await ensureReserve(planned.gross);
  const usdcBefore = usdcBalance(arbitrageur.address);
  const bought = swapAsQuoted(pair, "arbitrageur", arbitrageur, USDC, pay);
  const spent = usdcBefore - usdcBalance(arbitrageur.address);

  const priceBefore = redeemPrice();
  const bondsBefore = balance(BOND, arbitrageur.address);
  send(`arbitrageur: redeem ${show(bought)} PTSI for bonds`, VAULT, arbitrageur, [
    ...["redeem", "--caller", arbitrageur.address, "--ptsi_amount", `${bought}`],
  ]);
  const priceAfter = redeemPrice();
  const navAfter = nav();
  const bonds = balance(BOND, arbitrageur.address) - bondsBefore;
  // The official value accrues by the second, so the payout is bounded by both.
  const most = redeemedBonds(bought, priceBefore, feeBps).out;
  const least = redeemedBonds(bought, priceAfter, feeBps).out;
  check(bonds >= least && bonds <= most, `redeem paid ${show(bonds)} bonds, as docs/vault.md says`);
  check(balance(PTSI, arbitrageur.address) === 0n, "the PTSI bought was burned");

  const value = (bonds * navAfter) / ONE;
  console.log(`  value in   ${show(spent)} USDC`);
  console.log(`  value out  ${show(value)} (${show(bonds)} bonds at ${show(navAfter)})`);
  console.log(`  gain       ${show(value - spent)}`);
  check(value > spent, "the arbitrage paid");

  const after = showPool("after the arbitrage", pair);
  check(deviationBps(after) > deviationBps(sold), "the price moved back towards 1");
  check(!offPeg(after), "PTSI is within 100 bps of 1 again");
  check(pegCheck() === 0, "peg:check passes");
  check(health().shortfall === "0", "the vault is still healthy");
  console.log("\nEvery expectation held.");
}

main().catch((error: unknown) => {
  console.error(`markets:demo: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
