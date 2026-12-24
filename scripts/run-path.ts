/**
 * Runs the whole user path against the deployed vault on Stellar testnet, with
 * real transactions, then the rejections that must happen.
 *
 * Usage: node scripts/run-path.ts
 *
 * Every run creates and funds a new test account (potosi-path-<random>), so it
 * starts from an empty position. potosi-bob receives the payment and
 * potosi-alice is the account somebody else tries to act for. Contract IDs come
 * from deployments/testnet.json (scripts/deploy-vault.sh).
 *
 * For each transaction it prints the hash, the values read back, the fee
 * charged and the authorization entries it carried. Exits non-zero as soon as
 * a step gives an unexpected result.
 *
 * Testnet only. Signing is done by the `stellar` CLI with its own identities;
 * no secret passes through this script.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

const NETWORK = "testnet";
const HORIZON = "https://horizon-testnet.stellar.org";
const BOB = "potosi-bob";
const ALICE = "potosi-alice";
const CALL_TIMEOUT_MS = 180_000;

/** One unit of an amount with 7 decimals. */
const ONE = 10_000_000n;
const BPS = 10_000n;

interface Deployment {
  network: string;
  bond: { contractId: string };
  price: { contractId: string };
  ptsi: { contractId: string };
  vault: { contractId: string };
}

interface Position {
  collateral: bigint;
  debt: bigint;
}

const deployment = JSON.parse(
  readFileSync(new URL("../deployments/testnet.json", import.meta.url), "utf8"),
) as Deployment;
if (deployment.network !== NETWORK) {
  throw new Error(`deployments/testnet.json is for "${deployment.network}", not testnet`);
}
for (const name of ["bond", "price", "ptsi", "vault"] as const) {
  if (!deployment[name]?.contractId) {
    throw new Error(`deployments/testnet.json has no ${name}: run scripts/deploy-vault.sh`);
  }
}
const BOND = deployment.bond.contractId;
const PRICE = deployment.price.contractId;
const PTSI = deployment.ptsi.contractId;
const VAULT = deployment.vault.contractId;
const NAMES: Record<string, string> = {
  [BOND]: "bond",
  [PRICE]: "price",
  [PTSI]: "ptsi",
  [VAULT]: "vault",
};

/** Runs the `stellar` CLI. */
function cli(args: string[]) {
  const env = { ...process.env };
  // Testnet only. Drop any environment override that could point elsewhere.
  for (const name of Object.keys(env)) {
    if (name.startsWith("STELLAR_")) delete env[name];
  }
  const result = spawnSync("stellar", args, { env, encoding: "utf8", timeout: CALL_TIMEOUT_MS });
  if (result.error) {
    throw new Error(
      `stellar ${args.slice(0, 2).join(" ")} did not finish (is testnet answering?): ` +
        result.error.message,
    );
  }
  return { ok: result.status === 0, stdout: result.stdout.trim(), stderr: result.stderr.trim() };
}

function must(args: string[]) {
  const result = cli(args);
  if (!result.ok) throw new Error(`stellar ${args.join(" ")} failed:\n${result.stderr}`);
  return result;
}

function invocation(id: string, source: string, call: string[], options: string[] = []) {
  const args = ["contract", "invoke", "--id", id, "--source-account", source];
  return [...args, "--network", NETWORK, ...options, "--", ...call];
}

function addressOf(identity: string): string {
  return must(["keys", "public-key", identity]).stdout;
}

/** Simulates a read and returns the value. */
function view(id: string, ...call: string[]): unknown {
  return JSON.parse(must(invocation(id, BOB, call, ["--send=no"])).stdout);
}

const amountOf = (id: string, ...call: string[]) => BigInt(view(id, ...call) as string | number);

function position(user: string): Position {
  const raw = view(VAULT, "position", "--user", user) as { collateral: string; debt: string };
  return { collateral: BigInt(raw.collateral), debt: BigInt(raw.debt) };
}

const balance = (token: string, account: string) =>
  amountOf(token, "balance", "--account", account);
const bondBalance = (account: string) => balance(BOND, account);

function show(amount: bigint): string {
  const sign = amount < 0n ? "-" : "";
  const abs = amount < 0n ? -amount : amount;
  return `${sign}${abs / ONE}.${String(abs % ONE).padStart(7, "0")}`;
}

function check(condition: boolean, what: string): void {
  if (!condition) throw new Error(`unexpected result: ${what}`);
}

async function horizon(path: string): Promise<Response> {
  return fetch(`${HORIZON}${path}`, { signal: AbortSignal.timeout(30_000) }).catch(
    (error: Error) => {
      throw new Error(`testnet Horizon did not answer: ${error.message}`);
    },
  );
}

interface Recorded {
  successful: boolean;
  fee_charged: string;
  envelope_xdr: string;
  result_xdr: string;
}

/** The transaction as the network recorded it. Horizon can lag a few seconds. */
async function recorded(hash: string): Promise<Recorded> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const response = await horizon(`/transactions/${hash}`);
    if (response.ok) return (await response.json()) as Recorded;
    if (response.status !== 404) throw new Error(`testnet Horizon answered ${response.status}`);
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  throw new Error(`transaction ${hash} is not on testnet`);
}

interface Invocation {
  function: { contract_fn?: { contract_address: string; function_name: string } };
  sub_invocations: Invocation[];
}

interface AuthEntry {
  credentials: unknown;
  root_invocation: Invocation;
}

function tree(node: Invocation): string {
  const call = node.function.contract_fn;
  const name = call
    ? `${NAMES[call.contract_address] ?? call.contract_address}.${call.function_name}`
    : "other";
  const inner = node.sub_invocations.map(tree).join(", ");
  return inner ? `${name} [ ${inner} ]` : name;
}

/** The authorization entries of a transaction, as one line. */
function authorizations(envelopeXdr: string): string {
  const decoded = JSON.parse(must(["tx", "decode", envelopeXdr]).stdout) as {
    tx: {
      tx: { operations: { body: { invoke_host_function: { auth: AuthEntry[] } } }[] };
    };
  };
  const entries = decoded.tx.tx.operations[0].body.invoke_host_function.auth;
  if (entries.length === 0) return "none";
  return entries
    .map((entry) => {
      const signer = entry.credentials === "source_account" ? "source account" : "address";
      return `${signer}: ${tree(entry.root_invocation)}`;
    })
    .join("; ");
}

async function report(label: string, hash: string, successful = true): Promise<Recorded> {
  const found = await recorded(hash);
  console.log(`\n== ${label}`);
  console.log(`   tx ${hash}`);
  check(found.successful === successful, `${label}: successful=${found.successful}`);
  console.log(`   successful ${found.successful}, fee charged ${found.fee_charged} stroops`);
  console.log(`   authorization: ${authorizations(found.envelope_xdr)}`);
  return found;
}

/** Sends a call signed by `source` and reports it. */
async function send(label: string, id: string, source: string, call: string[]): Promise<void> {
  const { stderr } = must(invocation(id, source, call));
  const hash = stderr.match(/Signing transaction: ([0-9a-f]{64})/)?.[1];
  if (!hash) throw new Error(`${call[0]} returned no transaction hash:\n${stderr}`);
  await report(label, hash);
}

function values(entries: Record<string, bigint>): void {
  for (const [name, value] of Object.entries(entries)) {
    console.log(`   ${name} ${show(value)}`);
  }
}

/** Simulates a call that the contract must refuse. Nothing is ever submitted. */
function contractError(id: string, source: string, call: string[]): number | null {
  const result = cli(invocation(id, source, call, ["--send=no"]));
  if (result.ok) return null;
  const code = result.stderr.match(/Error\(Contract, #(\d+)\)/)?.[1];
  if (!code) throw new Error(`${call[0]} failed without a contract error:\n${result.stderr}`);
  return Number(code);
}

function rejected(label: string, code: number, source: string, call: string[]): void {
  const found = contractError(VAULT, source, call);
  check(found === code, `${label}: expected error ${code}, got ${found ?? "success"}`);
  console.log(`\n== Rejected: ${label}`);
  console.log(`   Error(Contract, #${found}), in simulation, so not submitted`);
}

/** Mint terms. Reports a value first if the stand-in oracles are stale. */
function terms(): { price: bigint; ltv: bigint } {
  const code = contractError(PRICE, BOB, ["mint_price"]);
  if (code === 7) {
    console.log("The oracle readings are stale: running report-nav.ts --once");
    const run = spawnSync(process.execPath, ["scripts/report-nav.ts", "--once"], {
      cwd: new URL("..", import.meta.url),
      stdio: "inherit",
      timeout: 10 * CALL_TIMEOUT_MS,
    });
    check(run.status === 0, "report-nav.ts failed");
  } else {
    check(code === null, `price.mint_price fails with error ${code}`);
  }
  return { price: amountOf(PRICE, "mint_price"), ltv: amountOf(PRICE, "max_ltv_bps") };
}

const maxDebt = (collateral: bigint, price: bigint, ltv: bigint) =>
  (collateral * price * ltv) / (ONE * BPS);

async function path(user: string, me: string, bob: string): Promise<void> {
  const start = terms();
  console.log(`mint price ${show(start.price)}, limit ${start.ltv} bps`);
  const amount = (value: bigint) => `${value}`;
  const call = (name: string, value: bigint) => [name, "--user", me, "--amount", amount(value)];

  const faucet = 1_100n * ONE;
  await send("faucet 1,100 TBOND", BOND, user, ["faucet", "--to", me, "--amount", `${faucet}`]);
  values({ "wallet bonds": bondBalance(me) });
  check(bondBalance(me) === faucet, "faucet amount");

  await send("deposit 1,000 bonds", VAULT, user, call("deposit", 1_000n * ONE));
  values({ "wallet bonds": bondBalance(me), collateral: position(me).collateral });
  check(position(me).collateral === 1_000n * ONE, "collateral after deposit");

  await send("mint 500 PTSI", VAULT, user, call("mint", 500n * ONE));
  values({ "wallet PTSI": balance(PTSI, me), debt: position(me).debt });
  check(position(me).debt === 500n * ONE && balance(PTSI, me) === 500n * ONE, "mint");

  const bobBefore = balance(PTSI, bob);
  await send("pay 100 PTSI to potosi-bob", VAULT, user, [
    ...["pay", "--user", me, "--to", bob, "--amount", `${100n * ONE}`],
  ]);
  const received = balance(PTSI, bob) - bobBefore;
  values({ "potosi-bob received": received, debt: position(me).debt });
  check(received === 100n * ONE && position(me).debt === 600n * ONE, "pay");

  const beforeSale = balance(PTSI, me);
  await send("sell 50 bonds", VAULT, user, [
    ...["sell", "--user", me, "--bond_amount", `${50n * ONE}`],
  ]);
  const paid = balance(PTSI, me) - beforeSale;
  values({ "PTSI paid to the seller": paid, "wallet bonds": bondBalance(me) });
  check(paid > 0n && bondBalance(me) === 50n * ONE, "sell");

  const beforeRedeem = { ptsi: balance(PTSI, me), bonds: bondBalance(me) };
  await send("redeem 20 PTSI", VAULT, user, [
    ...["redeem", "--caller", me, "--ptsi_amount", `${20n * ONE}`],
  ]);
  const bonds = bondBalance(me) - beforeRedeem.bonds;
  values({ "PTSI burned": beforeRedeem.ptsi - balance(PTSI, me), "bonds received": bonds });
  check(bonds > 0n && beforeRedeem.ptsi - balance(PTSI, me) === 20n * ONE, "redeem");

  const held = balance(PTSI, me);
  const owed = position(me).debt;
  const repay = held < owed ? held : owed;
  await send(`repay ${show(repay)} PTSI`, VAULT, user, call("repay", repay));
  values({ "wallet PTSI": balance(PTSI, me), debt: position(me).debt });
  check(position(me).debt === owed - repay, "repay");

  const { collateral, debt } = position(me);
  const now = terms();
  // Smallest collateral whose limit covers the debt, rounded up.
  const divisor = now.price * now.ltv;
  const needed = (debt * ONE * BPS + divisor - 1n) / divisor;
  // One bond of margin, then down to whole bonds.
  const withdraw = ((collateral - needed - ONE) / ONE) * ONE;
  console.log(`\nThe remaining debt needs ${show(needed)} bonds at ${show(now.price)}.`);
  await send(`withdraw ${show(withdraw)} bonds`, VAULT, user, call("withdraw", withdraw));
  values({ "wallet bonds": bondBalance(me), ...position(me) });
  check(position(me).collateral === collateral - withdraw, "withdraw");
}

function rejections(user: string, me: string, bob: string): void {
  const call = (name: string, value: bigint) => [name, "--user", me, "--amount", `${value}`];
  const { collateral, debt } = position(me);

  // The price can move between the read and the simulation: read again then.
  let above: number | null = null;
  for (let attempt = 0; attempt < 3 && above === null; attempt++) {
    const { price, ltv } = terms();
    const unit = maxDebt(collateral, price, ltv) - debt + 1n;
    above = contractError(VAULT, user, call("mint", unit));
    if (above !== null) console.log(`\nLargest mint left: ${show(unit - 1n)} PTSI.`);
  }
  check(above === 4, `mint above the limit: expected error 4, got ${above ?? "success"}`);
  console.log("\n== Rejected: mint one unit above the limit");
  console.log("   Error(Contract, #4), in simulation, so not submitted");

  rejected("repay more than the debt", 11, user, call("repay", debt + 1n));
  rejected("withdraw more than the collateral", 10, user, call("withdraw", collateral + 1n));
  rejected("deposit of zero", 2, user, call("deposit", 0n));
  rejected("redeem_from while the reserve covers the amount", 307, BOB, [
    ...["redeem_from", "--caller", bob, "--ptsi_amount", `${ONE}`, "--target", me],
  ]);
}

/**
 * Bob sends a deposit for Alice and signs only his own transaction. The CLI
 * refuses to send that by itself, so the transaction is built, simulated,
 * signed and sent step by step, and fails on chain.
 */
async function forged(bob: string): Promise<void> {
  const alice = addressOf(ALICE);
  if (bondBalance(alice) < ONE) {
    const call = ["faucet", "--to", alice, "--amount", `${ONE}`];
    await send("faucet 1 TBOND to potosi-alice", BOND, ALICE, call);
  }
  const before = position(alice).collateral;
  const call = ["deposit", "--user", alice, "--amount", `${ONE}`];
  const built = must(invocation(VAULT, BOB, call, ["--build-only"])).stdout;
  const network = ["--network", NETWORK];
  const simulated = must(["tx", "simulate", "--source-account", BOB, ...network, built]).stdout;
  const signed = must(["tx", "sign", "--sign-with-key", BOB, ...network, simulated]).stdout;
  const hash = must(["tx", "hash", ...network, signed]).stdout;
  const sent = cli(["tx", "send", ...network, signed]);
  check(!sent.ok || !/"status":\s*"SUCCESS"/.test(sent.stdout), "the forged deposit succeeded");

  const label = `Rejected: deposit for potosi-alice signed by potosi-bob (${bob.slice(0, 4)}…)`;
  const found = await report(label, hash, false);
  const result = must(["xdr", "decode", "--type", "TransactionResult", found.result_xdr]).stdout;
  console.log(`   result: ${result}`);
  check(result.includes('"trapped"'), "the forged deposit did not trap");
  check(position(alice).collateral === before, "potosi-alice's position changed");
  console.log("   potosi-alice's position did not change");
}

function invariants(): void {
  const totals = view(VAULT, "totals") as Record<string, string>;
  const health = view(VAULT, "health") as {
    bonds_expected: string;
    bonds_held: string;
    shortfall: string;
    frozen: boolean;
  };
  const supply = amountOf(PTSI, "total_supply");
  const [debt, sold, surplus] = [totals.debt, totals.sold, totals.surplus].map(BigInt);
  console.log("\n== Totals after the path");
  console.log(`   totals ${JSON.stringify(totals)}`);
  console.log(`   health ${JSON.stringify(health)}`);
  console.log(`   total_supply ${supply}`);
  check(supply + surplus === debt + sold, "supply + surplus == debt + sold");
  check(health.bonds_held === health.bonds_expected, "bonds_held == bonds_expected");
  console.log(`   supply + surplus == debt + sold: ${supply + surplus} == ${debt + sold}`);
  console.log(`   bonds_held == bonds_expected: ${health.bonds_held}`);
}

async function main(): Promise<void> {
  const user = `potosi-path-${randomBytes(3).toString("hex")}`;
  must(["keys", "generate", user, "--fund", "--network", NETWORK]);
  const me = addressOf(user);
  const bob = addressOf(BOB);
  const account = await horizon(`/accounts/${me}`);
  check(account.ok, `Friendbot did not fund ${user}`);
  console.log(`user ${user} ${me}`);
  console.log(`vault ${VAULT}`);

  await path(user, me, bob);
  rejections(user, me, bob);
  await forged(bob);
  invariants();
  console.log("\nEvery step gave the expected result.");
}

main().catch((error: unknown) => {
  console.error(`run-path: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
