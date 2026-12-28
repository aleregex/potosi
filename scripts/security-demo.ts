/**
 * Exercises on testnet the report limits (S-1 of docs/security.md), `settle`
 * (S-3) and the close line, on contracts of its own.
 *
 * Usage: pnpm security:demo [--skip-hour]
 *
 * It creates throwaway accounts funded by Friendbot and, from the Wasm of the
 * recorded deployment, three stand-in oracles, a price contract, a bond, PTSI
 * and a vault, as the app's Break It does (lib/potosi/soroban/scenario). One
 * account is the admin, the issuer and the reporter. The shared contracts are
 * never called, and no key is stored: they are gone when the script ends.
 *
 * ONE THING IS SHORTENED: this vault is created with a close delay of 60
 * seconds. The shared vault has 24 hours.
 *
 * Only for the contracts deployed before docs/release.md: later ones have no
 * `set_params` and refuse a close delay under a day. `pnpm release:rehearse` is
 * the demonstration for those.
 *
 * A report is compared with the hour between reports before its size, so a jump
 * above 1% is refused for its size only once the price contract is an hour old.
 * The script waits for that hour at the end; --skip-hour leaves that part out.
 *
 * A call that a contract refuses is simulated, so it has no transaction hash.
 * Exits non-zero as soon as a step gives an unexpected result. Testnet only.
 */
import "./lib/keeper-resolve.ts";
import "./lib/json-modules.ts";
import { Keypair, nativeToScVal, type xdr } from "@stellar/stellar-sdk";
import type { ScenarioContract, SetupStepId } from "../lib/potosi/break-it-live.ts";

// After the hooks above, which let lib/potosi load.
const { SorobanNetwork, sleep } = await import("../lib/potosi/soroban/network.ts");
const { ScenarioContext } = await import("../lib/potosi/soroban/scenario/context.ts");
const { runSetupStep } = await import("../lib/potosi/soroban/scenario/setup.ts");
const plan = await import("../lib/potosi/soroban/scenario/plan.ts");
const { encodeAddress, encodeAmount, readTotals, contractError } = await import("../lib/potosi/soroban/codec.ts");
const { TESTNET_DEPLOYMENT, TESTNET_URLS, transactionUrl, contractUrl } = await import("../lib/potosi/soroban/deployment.ts");
const { DEFAULT_PARAMS } = await import("../lib/potosi/params.ts");
const { maxDebt } = await import("../lib/potosi/pricing.ts");
const { ErrorCode } = await import("../lib/potosi/errors.ts");
const { SCALE, formatAmount } = await import("../lib/potosi/units.ts");

type ErrorName = keyof typeof ErrorCode;

const ONE = SCALE;
/** The one thing that is not as on the shared vault, where it is 86,400. */
const CLOSE_DELAY_SECS = 60;
/** The deviation the scenario's admin allows before moving its oracles. */
const WIDE_DEVIATION_BPS = 500;
/** What the scenario's oracles fall by: 4%, inside their 5% range. */
const FALL_PERCENT = 4n;

const network = new SorobanNetwork();
const owner = Keypair.random();
const contracts: Partial<Record<ScenarioContract, string>> = {};
const context = new ScenarioContext(network, owner, owner, contracts);

const show = (amount: bigint) => formatAmount(amount, { maxDecimals: 7 });
const title = (text: string) => console.log(`\n## ${text}`);

function check(ok: boolean, what: string): void {
  if (!ok) throw new Error(`unexpected result: ${what}`);
}

function hashLine(label: string, hash: string): void {
  console.log(`${label}\n  tx ${hash}\n  ${transactionUrl(hash)}`);
}

async function account(role: string): Promise<Keypair> {
  const key = Keypair.random();
  const response = await fetch(`${TESTNET_URLS.friendbot}?addr=${key.publicKey()}`, {
    signal: AbortSignal.timeout(90_000),
  });
  check(response.ok, `Friendbot answered ${response.status}`);
  await network.waitForAccount(key.publicKey());
  console.log(`account ${role}: ${key.publicKey()}`);
  return key;
}

const call = (contract: ScenarioContract, method: string, args: xdr.ScVal[]) => ({
  contractId: context.id(contract),
  method,
  args,
});

async function send(label: string, signer: Keypair, contract: ScenarioContract, method: string, args: xdr.ScVal[]) {
  const done = await network.invoke(signer, call(contract, method, args));
  hashLine(label, done.hash);
  return done;
}

async function refused(
  label: string,
  expected: ErrorName,
  signer: Keypair,
  contract: ScenarioContract,
  method: string,
  args: xdr.ScVal[],
): Promise<void> {
  const found = await network.refusal(signer.publicKey(), call(contract, method, args));
  const code = Number(found?.match(/Error\(Contract, #(\d+)\)/)?.[1] ?? NaN);
  check(code === ErrorCode[expected], `${label}: expected ${expected}, got ${found ?? "success"}`);
  console.log(`${label}\n  refused: Error(Contract, #${code}) ${contractError(code).errorName}, in simulation, not sent`);
}

const amounts = (user: Keypair, amount: bigint) => [encodeAddress(user.publicKey()), encodeAmount(amount)];
const report = (nav: bigint, timestamp: number) => [encodeAmount(nav), plan.u64(timestamp)];
const balance = (token: "bond" | "ptsi", user: Keypair) => context.amount(token, "balance", user.publicKey());
const position = (user: Keypair) => context.position(user.publicKey());
const totals = async () => readTotals(await context.view("vault", "totals"));

/** Takes `bonds` from the faucet, locks them and, if asked, gets PTSI. */
async function open(who: string, user: Keypair, bonds: bigint, debt: bigint): Promise<void> {
  await send(`${who} takes ${show(bonds)} test bonds`, user, "bond", "faucet", amounts(user, bonds));
  await send(`${who} locks ${show(bonds)} bonds`, user, "vault", "deposit", amounts(user, bonds));
  if (debt > 0n) await send(`${who} gets ${show(debt)} PTSI`, user, "vault", "mint", amounts(user, debt));
}

/** The vault of the recorded deployment, with a short close delay. */
function vaultConfig(): xdr.ScVal {
  const fields: [string, bigint | number, "u32" | "u64" | "i128"][] = [
    ["account_cap", 100_000n * ONE, "i128"],
    ["total_cap", 10_000_000n * ONE, "i128"],
    ["sell_fee_bps", DEFAULT_PARAMS.sellFeeBps, "u32"],
    ["redeem_fee_bps", DEFAULT_PARAMS.redeemFeeBps, "u32"],
    ["redeem_from_min_ltv_bps", DEFAULT_PARAMS.redeemFromMinLtvBps, "u32"],
    ["close_ltv_bps", DEFAULT_PARAMS.closeLtvBps, "u32"],
    ["close_bonus_bps", 200, "u32"],
    ["close_delay_secs", CLOSE_DELAY_SECS, "u64"],
  ];
  return nativeToScVal(Object.fromEntries(fields.map(([name, value]) => [name, value])), {
    type: Object.fromEntries(fields.map(([name, , type]) => [name, ["symbol", type]])),
  });
}

/** Creates the contracts. Returns when the ledger applied the price contract. */
async function setUp(): Promise<number> {
  title("Contracts of this run");
  const steps: Exclude<SetupStepId, "accounts">[] = [
    "code",
    ...plan.ORACLES.flatMap(({ contract }) => [`deploy-${contract}`, `publish-${contract}`] as const),
    "deploy-price",
    "deploy-bond",
    "deploy-ptsi",
  ];
  let priceApplied = 0;
  for (const step of steps) {
    const { hash, created } = await runSetupStep(step, context, contracts);
    if (created) contracts[created.contract] = created.address;
    if (hash) hashLine(created ? `${step}: ${created.address}` : step, hash);
    if (step === "deploy-price") priceApplied = (await context.report()).timestamp + (await context.age());
  }
  const args = plan.constructorArgs("vault", { owner: owner.publicKey(), contracts, now: 0 });
  args[args.length - 1] = vaultConfig();
  const vault = await network.create(owner, { wasmHash: plan.WASM.vault, args });
  contracts.vault = vault.contractId;
  hashLine(`deploy-vault, close delay ${CLOSE_DELAY_SECS} s: ${vault.contractId}`, vault.hash);
  for (const step of ["wire", "verify"] as const) {
    const { hash } = await runSetupStep(step, context, contracts);
    if (hash) hashLine(step, hash);
  }
  for (const [name, id] of Object.entries(contracts)) console.log(`${name}: ${id}  ${contractUrl(id)}`);
  return priceApplied;
}

async function tooSoon(): Promise<void> {
  title("S-1, a second report right after the first");
  const first = await context.report();
  console.log(`last report: ${first.nav} at ${first.timestamp}`);
  await refused("the same value dated one second later", "ReportTooSoon", owner, "price", "report_nav", report(first.nav, first.timestamp + 1));
  const low = first.nav - (first.nav * 2n) / 100n;
  await refused("2% lower, dated one second later (the hour is checked before the size)", "ReportTooSoon", owner, "price", "report_nav", report(low, first.timestamp + 1));
}

async function settle(): Promise<void> {
  title("S-3, the last borrower with issuance stopped");
  const borrower = await account("borrower");
  const seller = await account("seller");
  await open("borrower", borrower, 2_000n * ONE, 500n * ONE);

  await send("seller takes 1000 test bonds", seller, "bond", "faucet", amounts(seller, 1_000n * ONE));
  await send("seller sells 1000 bonds to the vault", seller, "vault", "sell", amounts(seller, 1_000n * ONE));
  const paid = await balance("ptsi", seller);
  const missing = 21_700_000n;
  const lent = 3n * ONE;
  const to = (from: Keypair, target: Keypair, amount: bigint) => [
    encodeAddress(from.publicKey()),
    encodeAddress(target.publicKey()),
    encodeAmount(amount),
  ];
  await send("borrower sends the seller 3 PTSI", borrower, "ptsi", "transfer", to(borrower, seller, lent));
  await send(`seller redeems ${show(paid + missing)} PTSI`, seller, "vault", "redeem", amounts(seller, paid + missing));
  const rest = await balance("ptsi", seller);
  await send(`seller gives back ${show(rest)} PTSI`, seller, "ptsi", "transfer", to(seller, borrower, rest));
  await send("admin turns exit-only on", owner, "vault", "set_exit_only", [nativeToScVal(true)]);

  const held = await balance("ptsi", borrower);
  await send(`borrower repays all the PTSI that exists, ${show(held)}`, borrower, "vault", "repay", amounts(borrower, held));
  const stuck = await position(borrower);
  const books = await totals();
  const supply = await context.amount("ptsi", "total_supply");
  console.log(`still owed ${show(stuck.debt)}; PTSI in existence ${show(supply)}; surplus ${show(books.surplus)}, sold ${show(books.sold)}`);
  check(supply === 0n && stuck.debt === missing && books.surplus - books.sold === missing, "the S-3 situation was not reached");
  await refused("borrower tries to sell bonds for the missing PTSI", "ExitOnly", borrower, "vault", "sell", amounts(borrower, 10n * ONE));
  await refused("borrower tries to take every bond out", "AboveLimit", borrower, "vault", "withdraw", amounts(borrower, stuck.collateral));

  await send(`borrower calls settle(${show(missing)})`, borrower, "vault", "settle", amounts(borrower, missing));
  const settled = await position(borrower);
  console.log(`debt ${show(settled.debt)}; bonds taken for it ${show(stuck.collateral - settled.collateral)}`);
  check(settled.debt === 0n, "settle left a debt");
  await send(`borrower takes out the other ${show(settled.collateral)} bonds`, borrower, "vault", "withdraw", amounts(borrower, settled.collateral));
  check((await position(borrower)).collateral === 0n, "bonds were left locked");
  await send("admin turns exit-only off", owner, "vault", "set_exit_only", [nativeToScVal(false)]);
}

async function close(): Promise<void> {
  title(`Close line at 92%, with a delay of ${CLOSE_DELAY_SECS} s instead of 24 h`);
  const debtor = await account("debtor");
  const closer = await account("closer");
  const collateral = 1_000n * ONE;
  const terms = await context.terms();
  const debt = maxDebt(collateral, terms.price, terms.ltvBps);
  await open("debtor", debtor, collateral, debt);
  await open("closer", closer, 2_000n * ONE, debt);
  const args = [encodeAddress(closer.publicKey()), encodeAddress(debtor.publicKey())];
  const since = () => context.view("vault", "over_limit_since", debtor.publicKey());

  await send("closer calls close at the borrowing limit", closer, "vault", "close", args);
  check((await since()) == null && (await position(debtor)).debt === debt, "close acted on a healthy position");
  console.log("  no clock started: the position is under the line");

  // The official value cannot move within an hour of the deployment (S-1), so
  // what falls is the oracles, once the admin lets the price follow them.
  console.log("The official value stays: no report is accepted within an hour of the last.");
  const params = { ...DEFAULT_PARAMS, maxDeviationBps: WIDE_DEVIATION_BPS };
  await send(`admin widens max_deviation_bps from 50 to ${WIDE_DEVIATION_BPS}`, owner, "price", "set_params", [plan.encodePriceParams(params)]);
  const fallen = (plan.FIRST_NAV * (100n - FALL_PERCENT)) / 100n;
  const now = await network.ledgerTime();
  for (const oracle of plan.ORACLES) {
    const price = plan.oraclePrice(fallen, oracle);
    await send(`${oracle.name} stand-in falls ${FALL_PERCENT}%`, owner, oracle.contract, "set_price", [encodeAmount(price), plan.u64(now)]);
  }
  const low = await context.terms();
  const value = (collateral * low.price) / ONE;
  const ratio = (debt * 10_000n) / value;
  console.log(`mint_price ${show(low.price)}; debt ${show(debt)} is ${ratio} bps of the bonds' ${show(value)}`);
  check(ratio > BigInt(DEFAULT_PARAMS.closeLtvBps), "the position is not over the line");

  await send("closer calls close: the clock starts", closer, "vault", "close", args);
  const started = Number(await since());
  check(started > 0 && (await position(debtor)).debt === debt, "the first close did not only start the clock");
  await refused("closer calls close again at once", "NotClosable", closer, "vault", "close", args);

  console.log(`waiting ${CLOSE_DELAY_SECS} s`);
  while ((await network.ledgerTime()) < started + CLOSE_DELAY_SECS + 5) await sleep(5_000);
  const bonds = await balance("bond", closer);
  const price = (await context.terms()).price;
  await send("closer calls close after the delay", closer, "vault", "close", args);
  const after = await position(debtor);
  const seized = (await balance("bond", closer)) - bonds;
  const worth = (seized * price) / ONE;
  console.log(
    `closer repaid ${show(debt)} PTSI and received ${show(seized)} bonds, worth ${show(worth)}: ` +
      `a bonus of ${show(worth - debt)} (${((worth - debt) * 10_000n + debt / 2n) / debt} bps)`,
  );
  console.log(`debtor keeps ${show(after.collateral)} bonds and owes ${show(after.debt)}`);
  check(after.debt === 0n && after.collateral === collateral - seized && worth > debt, "the close did not pay the bonus");
}

async function afterAnHour(priceApplied: number): Promise<void> {
  title("S-1, an hour after the price contract was created");
  const ready = priceApplied + DEFAULT_PARAMS.minReportGapSecs + 30;
  console.log(`waiting until the price contract is an hour old`);
  while ((await network.ledgerTime()) < ready) await sleep(60_000);
  const last = await context.report();
  const now = await network.ledgerTime();
  const two = last.nav - (last.nav * 2n) / 100n;
  const one = last.nav - last.nav / 100n;
  await refused("2% lower, dated now", "InvalidReport", owner, "price", "report_nav", report(two, now));
  await refused("2% higher, dated now", "InvalidReport", owner, "price", "report_nav", report(last.nav + (last.nav * 2n) / 100n, now));
  await send(`1% lower, dated now: accepted (${last.nav} to ${one})`, owner, "price", "report_nav", report(one, now));
  check((await context.report()).nav === one, "the report was not taken");
  await refused("another 1% lower, dated one second later", "ReportTooSoon", owner, "price", "report_nav", report(one - one / 100n, now + 1));
}

async function main(): Promise<void> {
  if (TESTNET_DEPLOYMENT.marketPrices) throw new Error("the recorded contracts are of a later release: run pnpm release:rehearse");
  const skipHour = process.argv.includes("--skip-hour");
  console.log(`Potosí security demo, Stellar testnet, ${new Date().toISOString()}`);
  console.log(`Contracts of its own, from the recorded Wasm. Close delay shortened to ${CLOSE_DELAY_SECS} s (24 h on the shared vault).`);
  const response = await fetch(`${TESTNET_URLS.friendbot}?addr=${owner.publicKey()}`, { signal: AbortSignal.timeout(90_000) });
  check(response.ok, `Friendbot answered ${response.status}`);
  await network.waitForAccount(owner.publicKey());
  console.log(`account admin, issuer and reporter: ${owner.publicKey()}`);

  const priceApplied = await setUp();
  await tooSoon();
  await settle();
  await close();
  if (skipHour) console.log("\nThe part that needs an hour was skipped (--skip-hour).");
  else await afterAnHour(priceApplied);
  console.log("\nEvery step gave the expected result.");
}

main().catch((error: unknown) => {
  console.error(`security-demo: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
