/**
 * Runs the whole user path against the deployed vault on Stellar testnet, with
 * real transactions, then the rejections that must happen.
 *
 * Usage: node scripts/run-path.ts
 *
 * It also checks that the deployed vault closes above 92% of the bonds' value,
 * and that `close` on a new position at the largest debt starts no clock.
 *
 * Every run creates and funds a new test account (potosi-path-<random>), so it
 * starts from an empty position. potosi-bob receives the payment and
 * potosi-alice is the account somebody else tries to act for. Contract IDs come
 * from deployments/testnet.json (scripts/deploy-vault.sh).
 *
 * A second section, "agent and freeze", uses its own new accounts: the agent
 * permission, a freeze and a clawback by the bond issuer, and the exit-only
 * mode. The issuer and the admin of the vault sign as potosi-issuer, so it only
 * runs when the CLI has that identity, and says so when it does not. That
 * account needs two signatures since 2026-12-31 and this script gives one, so
 * with the identity the section fails: docs/running.md, "What stops working".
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
import { untilTaken } from "./lib/busy.ts";

const NETWORK = "testnet";
const HORIZON = "https://horizon-testnet.stellar.org";
const BOB = "potosi-bob";
const ALICE = "potosi-alice";
/** Issuer of the test bond and admin of the vault. */
const ISSUER = "potosi-issuer";
/** About a day of ledgers, for the bond allowance. */
const ALLOWANCE_LEDGERS = 17_280;
const CALL_TIMEOUT_MS = 180_000;

/** One unit of an amount with 7 decimals. */
const ONE = 10_000_000n;
const BPS = 10_000n;
/** The close line of the deployed vault (scripts/deploy-vault.sh). */
const CLOSE_LTV_BPS = 9_200;

interface Deployment {
  network: string;
  accounts: { admin: string };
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
  return untilTaken(() => {
    const result = spawnSync("stellar", args, { env, encoding: "utf8", timeout: CALL_TIMEOUT_MS });
    if (result.error) {
      throw new Error(
        `stellar ${args.slice(0, 2).join(" ")} did not finish (is testnet answering?): ` +
          result.error.message,
      );
    }
    return { ok: result.status === 0, stdout: result.stdout.trim(), stderr: result.stderr.trim() };
  });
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
  const args = invocation(id, source, call);
  let result = cli(args);
  // The price reporter may sign with the issuer too. A rejected sequence number
  // means nothing was applied, so the call is sent again.
  for (let attempt = 1; attempt < 4 && !result.ok && /TxBadSeq/i.test(result.stderr); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 7_000));
    result = cli(args);
  }
  if (!result.ok) throw new Error(`stellar ${args.join(" ")} failed:\n${result.stderr}`);
  const { stderr } = result;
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
 * Sends a call on the vault with no signature but the sender's. The CLI refuses
 * to do that by itself, so the transaction is built, simulated, signed and sent
 * step by step, and must fail on chain.
 */
async function unsigned(label: string, what: string, source: string, call: string[]) {
  const built = must(invocation(VAULT, source, call, ["--build-only"])).stdout;
  const network = ["--network", NETWORK];
  const simulated = must(["tx", "simulate", "--source-account", source, ...network, built]).stdout;
  const signed = must(["tx", "sign", "--sign-with-key", source, ...network, simulated]).stdout;
  const hash = must(["tx", "hash", ...network, signed]).stdout;
  const sent = cli(["tx", "send", ...network, signed]);
  check(!sent.ok || !/"status":\s*"SUCCESS"/.test(sent.stdout), `${what} succeeded`);

  const found = await report(label, hash, false);
  const result = must(["xdr", "decode", "--type", "TransactionResult", found.result_xdr]).stdout;
  console.log(`   result: ${result}`);
  check(result.includes('"trapped"'), `${what} did not trap`);
}

/** Bob sends a deposit for Alice and signs only his own transaction. */
async function forged(bob: string): Promise<void> {
  const alice = addressOf(ALICE);
  if (bondBalance(alice) < ONE) {
    const call = ["faucet", "--to", alice, "--amount", `${ONE}`];
    await send("faucet 1 TBOND to potosi-alice", BOND, ALICE, call);
  }
  const before = position(alice).collateral;
  const call = ["deposit", "--user", alice, "--amount", `${ONE}`];
  const label = `Rejected: deposit for potosi-alice signed by potosi-bob (${bob.slice(0, 4)}…)`;
  await unsigned(label, "the forged deposit", BOB, call);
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

/** The close line, and `close` on a healthy position that borrowed all it could. */
async function closeLine(bob: string): Promise<void> {
  console.log("\n### close line");
  const config = view(VAULT, "config") as { close_ltv_bps?: number };
  console.log(`   config close_ltv_bps ${config.close_ltv_bps}`);
  check(config.close_ltv_bps === CLOSE_LTV_BPS, `close_ltv_bps is not ${CLOSE_LTV_BPS}`);

  const user = await account("close-user");
  const collateral = 100n * ONE;
  const { price, ltv } = terms();
  const debt = maxDebt(collateral, price, ltv);
  await open("user", user, collateral, debt);
  const close = ["close", "--caller", bob, "--user", user.address];
  await send("potosi-bob: close the healthy position", VAULT, BOB, close);
  const since = view(VAULT, "over_limit_since", "--user", user.address);
  console.log(`   over_limit_since ${JSON.stringify(since)}`);
  check(since === null, "close started a clock on a healthy position");
  check(position(user.address).debt === debt, "close changed the debt");
  check(position(user.address).collateral === collateral, "close changed the collateral");

  // Left empty: nothing at its limit stays behind.
  await send("user: repay everything", VAULT, user.name, userCall("repay", user.address, debt));
  const withdraw = userCall("withdraw", user.address, collateral);
  await send("user: withdraw everything", VAULT, user.name, withdraw);
  showPosition("user", user.address);
}

// ---- Second section: agent and freeze ----

/** Creates a test account with a random name and funds it with Friendbot. */
async function account(role: string): Promise<{ name: string; address: string }> {
  const name = `potosi-${role}-${randomBytes(3).toString("hex")}`;
  must(["keys", "generate", name, "--fund", "--network", NETWORK]);
  const address = addressOf(name);
  const funded = await horizon(`/accounts/${address}`);
  check(funded.ok, `Friendbot did not fund ${name}`);
  console.log(`${role} ${name} ${address}`);
  return { name, address };
}

/** 0 is active, 1 is frozen. */
function state(user: string): number {
  return (view(VAULT, "position", "--user", user) as { state: number }).state;
}

interface Health {
  bonds_expected: string;
  bonds_held: string;
  shortfall: string;
  frozen: boolean;
}

const health = () => view(VAULT, "health") as Health;

function showPosition(label: string, user: string): void {
  const { collateral, debt } = position(user);
  console.log(`   ${label}: collateral ${show(collateral)}, debt ${show(debt)}, state ${state(user)}`);
}

const userCall = (name: string, user: string, value: bigint) => [
  ...[name, "--user", user, "--amount", `${value}`],
];

/** Faucet, deposit and, if asked for, mint: a position to work with. */
async function open(
  who: string,
  user: { name: string; address: string },
  collateral: bigint,
  debt: bigint,
): Promise<void> {
  const { name, address } = user;
  const faucet = ["faucet", "--to", address, "--amount", `${collateral + 100n * ONE}`];
  await send(`${who}: faucet ${show(collateral + 100n * ONE)} TBOND`, BOND, name, faucet);
  const deposit = userCall("deposit", address, collateral);
  await send(`${who}: deposit ${show(collateral)} bonds`, VAULT, name, deposit);
  if (debt > 0n) {
    await send(`${who}: mint ${show(debt)} PTSI`, VAULT, name, userCall("mint", address, debt));
  }
  showPosition(who, address);
  check(position(address).collateral === collateral && position(address).debt === debt, who);
}

async function agentSection(): Promise<void> {
  const user = await account("agent-user");
  const agent = await account("agent");
  const me = user.address;
  terms();
  await open("user", user, 200n * ONE, 150n * ONE);

  const expires = Math.floor(Date.now() / 1000) + 3_600;
  const limits = JSON.stringify({
    max_per_op: `${100n * ONE}`,
    max_per_day: `${150n * ONE}`,
    expires_at: expires,
  });
  await send("user: set_agent, 100 per operation, 150 per day, one hour", VAULT, user.name, [
    ...["set_agent", "--user", me, "--agent", agent.address, "--limits", limits],
  ]);

  const root = (await (await horizon("/")).json()) as { history_latest_ledger: number };
  const until = `${root.history_latest_ledger + ALLOWANCE_LEDGERS}`;
  await send("user: allow the vault 200 TBOND at the bond", BOND, user.name, [
    ...["approve", "--owner", me, "--spender", VAULT],
    ...["--amount", `${200n * ONE}`, "--live_until_ledger", until],
  ]);

  const topup = ["agent_topup", "--agent", agent.address, "--user", me, "--amount", `${100n * ONE}`];
  await send("agent: agent_topup 100 bonds", VAULT, agent.name, topup);
  showPosition("user", me);
  check(position(me).collateral === 300n * ONE, "collateral after agent_topup");
  rejected("agent_topup 100 again, above 150 per day", 15, agent.name, topup);

  const repayment = (value: bigint) => [
    ...["agent_repay", "--agent", agent.address, "--user", me, "--amount", `${value}`],
  ];
  await send("agent: agent_repay 100 PTSI", VAULT, agent.name, repayment(100n * ONE));
  showPosition("user", me);
  check(position(me).debt === 50n * ONE && balance(PTSI, me) === 50n * ONE, "agent_repay");

  const before = position(me);
  for (const name of ["mint", "withdraw"]) {
    const label = `Rejected: the agent calls ${name} for the user`;
    await unsigned(label, `${name} by the agent`, agent.name, userCall(name, me, ONE));
  }
  const after = position(me);
  check(after.collateral === before.collateral && after.debt === before.debt, "position changed");
  console.log("   the user's position did not change");

  await send("user: revoke_agent", VAULT, user.name, ["revoke_agent", "--user", me]);
  rejected("agent_repay after revoke_agent", 1, agent.name, repayment(ONE));
}

async function freezeSection(): Promise<void> {
  const start = health();
  check(
    start.shortfall === "0" && start.bonds_held === start.bonds_expected,
    `the vault already misses bonds: ${JSON.stringify(start)}`,
  );
  const frozen = await account("frozen");
  const healthy = await account("healthy");
  const stranger = await account("stranger");
  terms();
  await open("frozen", frozen, 400n * ONE, 100n * ONE);
  await open("healthy", healthy, 200n * ONE, 50n * ONE);

  const sync = ["sync_freeze", "--user", frozen.address];
  let halted = true;
  try {
    await send("issuer: freeze the user", BOND, ISSUER, ["freeze", "--addr", frozen.address]);
    await send("stranger: sync_freeze the frozen user", VAULT, stranger.name, sync);
    showPosition("frozen", frozen.address);
    check(state(frozen.address) === 1, "the position is not frozen");
    rejected("mint by the frozen user", 8, frozen.name, userCall("mint", frozen.address, ONE));
    const repay = userCall("repay", frozen.address, 10n * ONE);
    await send("frozen: repay 10 PTSI", VAULT, frozen.name, repay);
    check(position(frozen.address).debt === 90n * ONE, "repay while frozen");

    const taken = 50n * ONE;
    const clawback = ["clawback", "--from", VAULT, "--amount", `${taken}`];
    await send("issuer: clawback 50 bonds from the vault", BOND, ISSUER, clawback);
    const missing = health();
    console.log(`   health ${JSON.stringify(missing)}`);
    check(BigInt(missing.bonds_expected) - BigInt(missing.bonds_held) === taken, "clawback");

    const untouched = position(healthy.address).collateral;
    const withdraw = userCall("withdraw", healthy.address, 10n * ONE);
    rejected("withdraw by the healthy user with a loss unbooked", 309, healthy.name, withdraw);

    await send("stranger: sync_freeze books the loss", VAULT, stranger.name, sync);
    showPosition("frozen", frozen.address);
    showPosition("healthy", healthy.address);
    check(position(frozen.address).collateral === 350n * ONE, "the loss on the frozen user");
    check(position(healthy.address).collateral === untouched, "the healthy user paid");

    await send("healthy: withdraw 10 bonds", VAULT, healthy.name, withdraw);
    showPosition("healthy", healthy.address);
    check(position(healthy.address).collateral === untouched - 10n * ONE, "withdraw after sync");

    await send("issuer: unfreeze the user", BOND, ISSUER, ["unfreeze", "--addr", frozen.address]);
    const release = ["release_position", "--user", frozen.address];
    await send("admin: release_position", VAULT, ISSUER, release);
    halted = false;
    showPosition("frozen", frozen.address);
    check(state(frozen.address) === 0, "the position is still frozen");
    const end = health();
    console.log(`   health ${JSON.stringify(end)}`);
    check(end.shortfall === "0" && end.bonds_held === end.bonds_expected, "health after release");
  } finally {
    // An unbooked loss stops every exit of the vault: never leave one behind.
    if (halted) await restore(frozen.address);
  }

  await exitOnlySection(healthy);
}

/** After a failure: books a pending loss on the frozen user and reopens them. */
async function restore(user: string): Promise<void> {
  console.log("\nA step failed: restoring the frozen account and the books.");
  const steps: [string, string, string[]][] = [
    [VAULT, "sync_freeze", ["sync_freeze", "--user", user]],
    [BOND, "unfreeze", ["unfreeze", "--addr", user]],
    [VAULT, "release_position", ["release_position", "--user", user]],
  ];
  for (const [id, label, call] of steps) {
    await send(`restore: ${label}`, id, ISSUER, call).catch((error: Error) => {
      console.error(`restore: ${label} failed: ${error.message}`);
    });
  }
}

async function exitOnlySection(user: { name: string; address: string }): Promise<void> {
  const exitOnly = (on: boolean) => ["set_exit_only", "--on", `${on}`];
  try {
    await send("admin: set_exit_only true", VAULT, ISSUER, exitOnly(true));
    check(view(VAULT, "exit_only") === true, "exit_only is not on");
    rejected("deposit in exit-only mode", 308, user.name, userCall("deposit", user.address, ONE));
    const before = position(user.address).debt;
    const repay = userCall("repay", user.address, 10n * ONE);
    await send("repay 10 PTSI in exit-only mode", VAULT, user.name, repay);
    check(position(user.address).debt === before - 10n * ONE, "repay in exit-only mode");
  } finally {
    await send("admin: set_exit_only false", VAULT, ISSUER, exitOnly(false));
  }
  check(view(VAULT, "exit_only") === false, "exit_only is still on");
}

/** Why the second section cannot run here, or `null` when it can. */
function noAdmin(): string | null {
  const found = cli(["keys", "public-key", ISSUER]);
  if (!found.ok) return `the CLI has no identity ${ISSUER}`;
  if (found.stdout !== deployment.accounts.admin || found.stdout !== view(VAULT, "admin")) {
    return `the identity ${ISSUER} is not the recorded admin of the vault`;
  }
  return null;
}

async function agentAndFreeze(): Promise<void> {
  const why = noAdmin();
  if (why !== null) {
    console.log(`\nSection "agent and freeze" skipped: ${why}.`);
    return;
  }
  console.log("\n### agent and freeze");
  await agentSection();
  await freezeSection();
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
  await closeLine(bob);
  await agentAndFreeze();
  console.log("\nEvery step gave the expected result.");
}

main().catch((error: unknown) => {
  console.error(`run-path: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
