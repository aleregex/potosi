/**
 * Creates the Blend v2 lending pool for PTSI and Blend's test USDC on Stellar
 * testnet. It is the second part of `pnpm markets:setup`.
 *
 * In order, each step only if testnet does not show it done:
 *
 * 1. A price of 1 for the pool, from our own instance of contracts/test-oracle.
 * 2. The pool, from Blend's pool factory.
 * 3. The PTSI and USDC reserves.
 * 4. The backstop: BLND and USDC from Blend's testnet faucet become BLND:USDC
 *    LP tokens, deposited for the pool until Blend's threshold is met. The
 *    faucet pays an account once, so each claim is made by a new throwaway
 *    account that passes what it gets to the market maker.
 * 5. Activation.
 * 6. PTSI and USDC to lend.
 *
 * It signs with the market maker of the Soroswap part (.potosi/stellar). With
 * everything in place it sends nothing and needs no key, except that the test
 * price is renewed when it is more than 12 hours old, because the pool refuses
 * one older than a day.
 *
 * Testnet only. Every token here is a test token without value.
 */
import { account, balance, PTSI, send, sleep, view, type Signer } from "./lib/break-it-net.ts";
import {
  backingOf,
  claimDecision,
  claimsMade,
  collectClaims,
  MAX_CLAIMS,
  meetsThreshold,
  ONE,
  plannedLp,
  REQUEST,
  requests,
  thresholdLp,
} from "./lib/blend.ts";
import {
  assertBlend,
  BACKSTOP,
  backstopData,
  BLEND_USDC,
  blendFaucet,
  BLND,
  comet,
  COMET,
  deploymentFile,
  ensureOracle,
  ensureTrustline,
  held,
  isPool,
  knownOracle,
  lpBalance,
  marketMaker,
  oracleAge,
  POOL_FACTORY,
  poolAdmin,
  poolConfig,
  positionIn,
  record,
  recordedBlend,
  REFRESH_AFTER_SECS,
  reserveList,
  reserveState,
  saltOf,
  setPrice,
  testOracleWasm,
} from "./lib/blend-net.ts";
import { borrow } from "./lib/markets-borrow.ts";
import { show } from "./lib/peg.ts";

const POOL_NAME = "Potosi PTSI-USDC test";
/** 20% of borrowers' interest goes to the backstop. */
const TAKE_RATE = 2_000_000;
/** Two assets, each as collateral and as debt, is the most this pool can hold. */
const MAX_POSITIONS = 4;
/** A borrower needs collateral worth at least 1, in the oracle's decimals. */
const MIN_COLLATERAL = ONE;
/** What the market maker lends to the pool. */
const LIQUIDITY = { PTSI: 200n * ONE, USDC: 500n * ONE };
/** The backstop is filled 2% over the threshold: the BLND:USDC ratio moves. */
const MARGIN_PERCENT = 102n;
const CLAIM_PAUSE_MS = 4_000;
/** What one claim of Blend's faucet paid on 24 December 2026, to plan with. */
const FAUCET_PAYS = { blnd: 5_000n * ONE, usdc: 1_000n * ONE };

/**
 * Both reserves. PTSI counts for 75% as collateral and USDC borrowing needs a
 * margin of 10%, so at most 67.5 USDC can be owed against 100 PTSI. No reserve
 * can be borrowed beyond 90% of what it holds, or hold more than 10,000.
 * Interest a year: 1% with nothing borrowed, 6% at the target utilization,
 * then steeply more.
 */
const COMMON = {
  decimals: 7,
  enabled: true,
  index: 0, // The pool gives each reserve its index; this is not used.
  max_util: 9_000_000,
  r_base: 100_000,
  r_one: 500_000,
  r_two: 5_000_000,
  r_three: 15_000_000,
  reactivity: 100, // The slowest of the usual speeds: rates move little.
  supply_cap: `${10_000n * ONE}`,
};
const RESERVES = {
  PTSI: { ...COMMON, c_factor: 7_500_000, l_factor: 7_500_000, util: 5_000_000 },
  USDC: { ...COMMON, c_factor: 9_000_000, l_factor: 9_000_000, util: 7_500_000 },
};
const ASSETS = { PTSI, USDC: BLEND_USDC };
const CODES = ["PTSI", "USDC"] as const;

/** Set once the first step that needs a signature runs. */
let signer: Signer | undefined;
let sent = 0;

function maker(step: string): Signer {
  if (!signer) {
    const found = marketMaker();
    if (typeof found === "string") throw new Error(`to ${step}, ${found}. Nothing was sent.`);
    signer = found;
  }
  return signer;
}

function step(name: string, hash: string): void {
  sent++;
  record({ transactions: { [name]: hash } });
}

/** 1. The pool's price feed, with a price the pool accepts. */
function ensurePrice(): string {
  let oracle = knownOracle();
  if (!oracle) {
    const deployed = ensureOracle(maker("deploy the pool's test oracle"));
    oracle = deployed.id;
    if (deployed.hash) step("oracle", deployed.hash);
  }
  record({ oracle, oracleWasmHash: testOracleWasm() });
  const age = oracleAge(oracle);
  if (age === null || age > REFRESH_AFTER_SECS) {
    step("price", setPrice(oracle, maker("renew the pool's test price")));
  }
  return oracle;
}

/** 2. The pool itself. */
function ensurePool(oracle: string): string {
  const recorded = recordedBlend();
  if (recorded?.ptsi === PTSI && recorded.pool && isPool(recorded.pool) === true) {
    return recorded.pool;
  }
  const admin = maker("create the pool");
  const call = [
    ...["deploy", "--admin", admin.address, "--name", POOL_NAME, "--salt", saltOf("pool")],
    ...["--oracle", oracle, "--backstop_take_rate", `${TAKE_RATE}`],
    ...["--max_positions", `${MAX_POSITIONS}`, "--min_collateral", `${MIN_COLLATERAL}`],
  ];
  // The address depends only on the admin and the salt: a simulation gives it.
  const pool = view(POOL_FACTORY, ...call) as string;
  record({ pool });
  step("deployPool", send(`market maker: create the pool ${pool}`, POOL_FACTORY, admin, call));
  return pool;
}

/** 3. PTSI and USDC as reserves. A pool in setup needs no waiting time. */
function ensureReserves(pool: string): void {
  for (const code of CODES) {
    const asset = ASSETS[code];
    if (reserveList(pool).includes(asset)) continue;
    const admin = maker(`add the ${code} reserve`);
    // A reserve queued by an earlier run that stopped here is only applied.
    if (!queuedAlready(pool, asset)) {
      step(
        `queue${code}`,
        send(`market maker: queue the ${code} reserve`, pool, admin, [
          ...["queue_set_reserve", "--asset", asset, "--metadata", JSON.stringify(RESERVES[code])],
        ]),
      );
    }
    step(
      `set${code}`,
      send(`market maker: add the ${code} reserve`, pool, admin, ["set_reserve", "--asset", asset]),
    );
  }
}

/** Whether `set_reserve` would succeed already, asked by simulating it. */
function queuedAlready(pool: string, asset: string): boolean {
  try {
    view(pool, "set_reserve", "--asset", asset);
    return true;
  } catch (error) {
    if (error instanceof Error && /Error\(/.test(error.message)) return false;
    throw error;
  }
}

/** What the market maker still has to lend of each asset. */
function toLend(pool: string) {
  const supplied = positionIn(pool, poolAdmin(pool));
  const left = (lent: bigint, goal: bigint) => (lent * 100n >= goal * 99n ? 0n : goal - lent);
  return {
    PTSI: left(supplied.ptsi.supplied, LIQUIDITY.PTSI),
    USDC: left(supplied.usdc.supplied, LIQUIDITY.USDC),
  };
}

/**
 * Claims made for the pool being set up. The limit is per pool: a new PTSI needs
 * a new pool with a backstop of its own, and the old deposit stays queued for 17 days.
 */
const claimsForThisPool = () => recordedBlend()?.claims?.length ?? 0;

/** One faucet claim by a new account, passed on to the market maker. */
async function claimOnce(admin: Signer): Promise<void> {
  const number = claimsForThisPool() + 1;
  console.log(`  faucet claim ${number} of at most ${MAX_CLAIMS} for this pool`);
  const claimer = account("claimer");
  const paid = await blendFaucet(claimer);
  sent++;
  const before = recordedBlend()?.claims ?? [];
  record({ claims: [...before, { account: claimer.address, tx: paid.hash }] });
  for (const [code, token, amount] of [
    ["USDC", BLEND_USDC, paid.usdc],
    ["BLND", BLND, paid.blnd],
  ] as const) {
    send(`claimer: pass ${show(amount)} ${code} to the market maker`, token, claimer, [
      ...["transfer", "--from", claimer.address, "--to", admin.address, "--amount", `${amount}`],
    ]);
  }
}

/** 4. Enough BLND:USDC LP tokens behind the pool, and the USDC to lend left over. */
async function ensureBackstop(pool: string): Promise<void> {
  if (meetsThreshold(backstopData(pool)) && toLend(pool).USDC === 0n) return;
  const admin = maker("fund the pool's backstop");
  ensureTrustline(admin, "USDC");
  ensureTrustline(admin, "BLND");
  const threshold = thresholdLp(comet());
  const target = (threshold * MARGIN_PERCENT) / 100n;
  const data = backstopData(pool);
  const met = meetsThreshold(data);
  const missing = () => (met ? 0n : target - data.tokens - lpBalance(admin.address));
  const usdcToLend = toLend(pool).USDC;
  // What is held beyond the USDC kept to lend.
  const spare = () => {
    const usdc = held(BLEND_USDC, admin.address);
    return usdc > usdcToLend ? usdc - usdcToLend : 0n;
  };
  if (!met) {
    console.log(
      `  backstop: the threshold is about ${show(threshold)} LP tokens; aiming at ${show(target)}`,
    );
  }
  await collectClaims({
    next: () =>
      claimDecision({
        made: claimsForThisPool(),
        planned: plannedLp(held(BLND, admin.address), spare(), comet()).total,
        missing: missing(),
        usdc: held(BLEND_USDC, admin.address),
        usdcToLend,
        perClaim: plannedLp(FAUCET_PAYS.blnd, FAUCET_PAYS.usdc, comet()).total,
      }),
    claim: () => claimOnce(admin),
    pause: () => sleep(CLAIM_PAUSE_MS),
  });
  if (met) return;

  if (missing() > 0n) {
    const now = comet();
    const plan = plannedLp(held(BLND, admin.address), spare(), now);
    // Take in proportion what the BLND allows, a little less so that rounding fits.
    const out = (plan.joined * 999n) / 1000n;
    if (out > 0n) {
      const most = JSON.stringify([`${held(BLND, admin.address)}`, `${spare()}`]);
      step(
        "joinComet",
        send(`market maker: join the BLND:USDC pool for ${show(out)} LP`, COMET, admin, [
          ...["join_pool", "--pool_amount_out", `${out}`, "--max_amounts_in", most],
          ...["--user", admin.address],
        ]),
      );
    }
    const left = spare();
    if (missing() > 0n && left > 0n) {
      const estimate = plannedLp(0n, left, comet()).total;
      step(
        "depositComet",
        send(`market maker: add ${show(left)} USDC to the BLND:USDC pool`, COMET, admin, [
          ...["dep_tokn_amt_in_get_lp_tokns_out", "--token_in", BLEND_USDC],
          ...["--token_amount_in", `${left}`, "--min_pool_amount_out", `${(estimate * 98n) / 100n}`],
          ...["--user", admin.address],
        ]),
      );
    }
    if (missing() > 0n) throw new Error(`still ${show(missing())} LP short: run the setup again`);
  }

  const lp = lpBalance(admin.address);
  step(
    "backstop",
    send(`market maker: deposit ${show(lp)} LP in the pool's backstop`, BACKSTOP, admin, [
      ...["deposit", "--from", admin.address, "--pool_address", pool, "--amount", `${lp}`],
    ]),
  );
  if (!meetsThreshold(backstopData(pool))) {
    throw new Error("the deposit does not meet Blend's threshold: run the setup again");
  }
}

/** 5. A status in which the pool lends: 0 or 1. */
function ensureActive(pool: string): void {
  if (poolConfig(pool).status <= 1) return;
  const admin = maker("activate the pool");
  step(
    "activate",
    send("market maker: set the pool's status to active", pool, admin, [
      ...["set_status", "--pool_status", "0"],
    ]),
  );
}

/** 6. Something to borrow. The PTSI comes from the vault, the USDC from the faucet. */
async function ensureLiquidity(pool: string): Promise<void> {
  for (const code of ["USDC", "PTSI"] as const) {
    const amount = toLend(pool)[code];
    if (amount === 0n) continue;
    const admin = maker(`lend ${code} to the pool`);
    if (code === "PTSI") {
      const have = balance(PTSI, admin.address);
      if (have < amount) {
        const hashes = await borrow("market maker", admin, amount - have);
        for (const [name, hash] of Object.entries(hashes)) step(`ptsi-${name}`, hash);
      }
    } else if (held(BLEND_USDC, admin.address) < amount) {
      throw new Error(`the market maker holds less than ${show(amount)} Blend USDC`);
    }
    step(
      `supply${code}`,
      send(`market maker: supply ${show(amount)} ${code} to lend`, pool, admin, [
        ...["submit", "--from", admin.address, "--spender", admin.address, "--to", admin.address],
        ...["--requests", requests([REQUEST.supply, ASSETS[code], amount])],
      ]),
    );
  }
}

async function main(): Promise<void> {
  console.log("\nBlend lending pool");
  assertBlend();
  const oracle = ensurePrice();
  const pool = ensurePool(oracle);
  ensureReserves(pool);
  await ensureBackstop(pool);
  ensureActive(pool);
  await ensureLiquidity(pool);

  // Recorded as testnet has it, not as it was asked for.
  const data = backstopData(pool);
  const { status, oracle: priced } = poolConfig(pool);
  const reserves = Object.fromEntries(CODES.map((c) => [c, reserveState(pool, ASSETS[c]).config]));
  record({
    oracle: priced,
    admin: poolAdmin(pool),
    reserves,
    backstopLp: show(data.tokens),
  });
  console.log(
    sent
      ? "Recorded under markets.blend in deployments/testnet.json."
      : "Nothing to change: the Blend pool is set up and recorded.",
  );
  // The LP tokens' own share of the two, not rounded as the pool rounds it.
  const backing = backingOf(data.tokens, comet());
  const lent = positionIn(pool, poolAdmin(pool));
  console.log(
    JSON.stringify(
      {
        pool,
        status,
        oracle: priced,
        backstopLpRequired: show(thresholdLp(comet())),
        backstopLpHeld: show(data.tokens),
        backstopBlnd: show(backing.blnd),
        backstopUsdc: show(backing.usdc),
        thresholdMet: meetsThreshold(data),
        faucetClaims: claimsMade(deploymentFile()),
        lentByMarketMaker: { ptsi: show(lent.ptsi.supplied), usdc: show(lent.usdc.supplied) },
      },
      null,
      2,
    ),
  );
}

main().catch((error: unknown) => {
  console.error(`markets:setup (Blend): ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
