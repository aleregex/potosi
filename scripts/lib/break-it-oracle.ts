/**
 * Lying oracle: one of the three stand-in oracles reports a price 5% above the
 * others. The feed is shared, so the lie lasts only as long as the reads and
 * one simulation, and the honest reading is written back and read again.
 *
 * Everything between the lie and its restore is synchronous, so an interrupt
 * cannot skip the restore.
 */
import { maxDebt, ONE, show } from "./break-it.ts";
import {
  account,
  amountOf,
  deployment,
  PRICE,
  Run,
  send,
  simulate,
  sleep,
  VAULT,
  view,
  type Signer,
} from "./break-it-net.ts";
import {
  accrualTolerance,
  counted,
  lyingPrice,
  normalize,
  oracleTable,
  type PriceParams,
  type Reading,
} from "./break-it-oracle-rules.ts";
import { deposit, mintCall } from "./break-it-terms.ts";

/**
 * The lowest of the three stand-ins. With it dropped, the lower of the two
 * left is the same reading as the honest median, so the price does not move.
 */
const LIAR = "Reflector";
const COLLATERAL = 100n * ONE;

const oracles = deployment.testOracles;
const liar = oracles.find((oracle) => oracle.standsFor === LIAR)!;

function read(oracle: (typeof oracles)[number]): Reading {
  const asset = JSON.stringify(view(PRICE, "asset"));
  const last = view(oracle.contractId, "lastprice", "--asset", asset) as {
    price: string;
    timestamp: number | string;
  };
  return {
    name: oracle.standsFor,
    decimals: oracle.decimals,
    price: BigInt(last.price),
    timestamp: Number(last.timestamp),
  };
}

/** One side of the oracle table, as `--record` keeps it. */
function rows(seen: Observed, now: number, params: PriceParams) {
  return seen.readings.map((reading) => ({
    name: reading.name,
    price: `${normalize(reading.price, reading.decimals)}`,
    counted: counted(reading, seen.accrued, now, params),
  }));
}

const lastReport = () =>
  view(PRICE, "last_report") as { nav: string; timestamp: number | string };

function setPrice(label: string, admin: Signer, reading: Reading): string {
  const call = ["set_price", "--price", `${reading.price}`, "--timestamp", `${reading.timestamp}`];
  return send(label, liar.contractId, admin, call);
}

const same = (a: Reading, b: Reading) => a.price === b.price && a.timestamp === b.timestamp;

/**
 * Writes the honest reading back over the lie and reads it again. A reading
 * that is neither was written by the price reporter and is left alone.
 */
function restore(run: Run, admin: Signer, honest: Reading, lie: Reading): void {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const current = read(liar);
      if (current.price !== lie.price) {
        const what = same(current, honest) ? "restored and read back" : "rewritten by the reporter";
        console.log(`  ${LIAR} stand-in is honest again (${what}): ${current.price}`);
        return;
      }
      setPrice(`restore the ${LIAR} stand-in`, admin, honest);
    } catch (error) {
      console.log(`  restore attempt failed: ${(error as Error).message.split("\n")[0]}`);
      sleep(5_000);
    }
  }
  run.check(false, `the ${LIAR} stand-in may still lie: run node scripts/report-nav.ts --once`);
}

interface Observed {
  readings: Reading[];
  accrued: bigint;
  median: bigint;
  price: bigint;
}

function observe(): Observed {
  return {
    readings: oracles.map(read),
    accrued: amountOf(PRICE, "nav_accrued"),
    median: amountOf(PRICE, "oracle_median"),
    price: amountOf(PRICE, "mint_price"),
  };
}

const age = () => Number(amountOf(PRICE, "staleness_secs"));

/** One try. False when the price reporter published meanwhile. */
function once(run: Run, admin: Signer, user: Signer): boolean {
  const params = view(PRICE, "params") as PriceParams;
  const report = lastReport();
  const now = () => Number(report.timestamp) + age();

  const startAge = age();
  const before = observe();
  const startNow = Number(report.timestamp) + startAge;
  console.log(`  before: mint_price ${show(before.price)}`);
  console.log(oracleTable(before.readings, before.accrued, startNow, params));
  for (const reading of before.readings) {
    if (!counted(reading, before.accrued, startNow, params)) {
      throw new Error(`the ${reading.name} stand-in is already not counted: run report-nav first`);
    }
    if (startNow - reading.timestamp > params.oracle_max_age_secs - 300) {
      throw new Error("the oracle readings are about to expire: run report-nav first");
    }
  }

  const honest = before.readings.find((reading) => reading.name === LIAR)!;
  const others = before.readings.filter((reading) => reading !== honest);
  const lie = { ...honest, price: lyingPrice(others, before.accrued, liar.decimals) };

  let after: Observed;
  let afterNow: number;
  let endAge: number;
  let allowedByLie: bigint;
  let honestLimit: bigint;
  let found: number | null;
  let stillLying: boolean;
  const lied = Date.now();
  try {
    run.attempt(`make the ${LIAR} stand-in report 5% above the others`);
    setPrice(`the ${LIAR} stand-in lies`, admin, lie);
    after = observe();
    endAge = age();
    afterNow = now();
    const ltv = Number(amountOf(PRICE, "max_ltv_bps"));
    const lieAt7 = lie.price / 10n ** BigInt(liar.decimals - 7);
    allowedByLie = maxDebt(COLLATERAL, lieAt7, ltv);
    honestLimit = maxDebt(COLLATERAL, after.price, ltv);
    found = simulate(VAULT, user, mintCall(user.address, allowedByLie));
    stillLying = after.readings.some((reading) => reading.name === LIAR && same(reading, lie));
  } finally {
    restore(run, admin, honest, lie);
    console.log(`  the lie was live for about ${Math.round((Date.now() - lied) / 1000)} s`);
  }

  if (!stillLying || lastReport().timestamp !== report.timestamp) return false;

  console.log(`  during the lie: mint_price ${show(after.price)}`);
  console.log(oracleTable(after.readings, after.accrued, afterNow, params, LIAR));
  console.log("    (the contract does not report who counted: this column applies its rule)");
  const told = after.readings.find((reading) => reading.name === LIAR)!;
  run.check(!counted(told, after.accrued, afterNow, params), "the lying reading was not dropped");

  const elapsed = endAge - startAge;
  const tolerance = accrualTolerance(BigInt(report.nav), elapsed, params);
  const moved = after.price - before.price;
  console.log(
    `  mint_price ${show(before.price)} -> ${show(after.price)}: moved ${show(moved)}; ` +
      `accrual in ${elapsed} s allows at most ${show(tolerance)}`,
  );
  run.check(moved >= 0n && moved <= tolerance, "the lie moved the mint price");
  console.log(`  oracle_median ${show(before.median)} -> ${show(after.median)}`);
  run.check(after.median === before.median, "the lie moved the oracle median");

  console.log(
    `  honest limit ${show(honestLimit)} PTSI; the lying price would allow ${show(allowedByLie)}`,
  );
  run.attempt(`mint ${show(allowedByLie)} PTSI while the oracle lies`);
  run.outcome("mint what the lying price would allow", 4, found);
  run.oracles = {
    before: rows(before, startNow, params),
    during: rows(after, afterNow, params),
    mintPriceBefore: `${before.price}`,
    mintPriceDuring: `${after.price}`,
    medianBefore: `${before.median}`,
    medianDuring: `${after.median}`,
    honestLimit: `${honestLimit}`,
    lieAllowed: `${allowedByLie}`,
  };
  return true;
}

export function lyingOracle(run: Run, admin: Signer | null): void {
  if (!admin) throw new Error("needs the issuer identity");
  const listed = view(PRICE, "oracles") as string[];
  if (listed.join() !== oracles.map((oracle) => oracle.contractId).join()) {
    throw new Error("the price contract does not read the recorded stand-in oracles");
  }
  const user = account("attacker");
  deposit(user, COLLATERAL);
  for (let attempt = 0; attempt < 2; attempt++) {
    if (once(run, admin, user)) return;
    console.log("  the price reporter published during the attack: trying again");
  }
  run.check(false, "the price reporter published during both tries");
}

/** Whether all three stand-ins are counted now, as read after the attacks. */
export function oraclesHonest(): boolean {
  const params = view(PRICE, "params") as PriceParams;
  const accrued = amountOf(PRICE, "nav_accrued");
  const now = Number(lastReport().timestamp) + age();
  const readings = oracles.map(read);
  console.log("stand-in oracles now:");
  console.log(oracleTable(readings, accrued, now, params));
  return readings.every((reading) => counted(reading, accrued, now, params));
}
