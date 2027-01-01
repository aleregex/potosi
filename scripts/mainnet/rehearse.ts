/**
 * Dress rehearsal of the small mainnet run, with real transactions on Stellar
 * TESTNET: the ordered list of scripts/mainnet/steps.ts, with the same limits,
 * the same amounts and a 2-of-3 admin. It refuses every other network.
 *
 * Usage: pnpm mainnet:rehearse [--record | --one-key]
 *
 *   --record   also write docs/evidence/mainnet-rehearsal.txt and .json; the
 *              second one is where pnpm mainnet:plan takes its estimates from
 *   --one-key  one account is both the admin and the price reporter. After the
 *              2-of-3 is set, what it signs as reporter needs two signatures
 *              too. Not recorded: the run of docs/mainnet.md has two accounts
 *
 * It deploys its own contracts and touches none of deployments/testnet.json.
 * Its accounts are created for the run, live in a directory under .potosi/ and
 * are deleted with it at the end.
 *
 * What stands in for what:
 * - USDC and the bond that is bought are classic assets issued by a throwaway
 *   account. The bond has the real one's flags: revocable and clawback.
 * - The two price feeds are contracts/test-oracle, holding the values and times
 *   that RedStone and Reflector have on mainnet at that moment (read only).
 * The vault holds that classic asset itself, not contracts/bond.
 *
 * Needs the stellar CLI and Rust. Exit status: 0 when every step gave the
 * expected result; 1 otherwise.
 */
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { rpc } from "@stellar/stellar-sdk";
import { feeds, purchase } from "./network.ts";
import type { Rehearsal } from "./plan.ts";
import { measure, type Measured } from "./rent.ts";
import { AMOUNTS, ONE, PRICE_PARAMS, STEPS, VAULT_CONFIG } from "./steps.ts";

const NETWORK = "testnet";
const PASSPHRASE = "Test SDF Network ; September 2015";
const RPC = "https://soroban-testnet.stellar.org";
/** github.com/soroswap/core, public/testnet.contracts.json */
const ROUTER = "CCJUD55AG6W5HAI5LRVNKAE5WDP5XGZBUDS5WNTIVDU7O264UZZE7BRD";
const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const CONFIG = join(ROOT, ".potosi", `mainnet-rehearsal-${randomBytes(4).toString("hex")}`);
const CALL_TIMEOUT_MS = 180_000;

const lines: string[] = [];
function say(line = ""): void {
  console.log(line);
  lines.push(line);
}

const show = (amount: bigint) => `${amount / ONE}.${String(amount % ONE).padStart(7, "0")}`;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function check(condition: boolean, what: string): void {
  if (!condition) throw new Error(`unexpected result: ${what}`);
}

function cli(args: string[], input?: string) {
  const env = { ...process.env };
  // Testnet only. Drop any environment override that could point elsewhere.
  for (const name of Object.keys(env)) {
    if (name.startsWith("STELLAR_")) delete env[name];
  }
  const result = spawnSync("stellar", ["--config-dir", CONFIG, ...args], {
    ...{ env, input, encoding: "utf8", timeout: CALL_TIMEOUT_MS },
  });
  if (result.error) throw new Error(`stellar ${args.slice(0, 2).join(" ")} did not finish: ${result.error.message}`);
  return { ok: result.status === 0, stdout: result.stdout.trim(), stderr: result.stderr.trim() };
}

function must(args: string[], input?: string) {
  const result = cli(args, input);
  if (!result.ok) throw new Error(`stellar ${args.join(" ")} failed:\n${result.stderr}`);
  return result;
}

const net = ["--network", NETWORK];
const server = new rpc.Server(RPC);
const steps: Record<string, Measured> = {};
let position = 0;

/** Takes the next step of the list, which has to be this one. */
function next(id: string): void {
  const step = STEPS[position++];
  check(step?.id === id, `step ${position} is ${step?.id}, not ${id}`);
  say(`\n${position}. ${step.does} (${step.signer})`);
}

function hashOf(stderr: string): string {
  const hash = stderr.match(/Signing transaction: ([0-9a-f]{64})/)?.[1];
  if (!hash) throw new Error(`the CLI printed no transaction hash:\n${stderr}`);
  return hash;
}

/** Waits for the transaction and keeps what it cost. */
async function settle(id: string, hash: string): Promise<void> {
  for (let attempt = 0; attempt < 30; attempt++) {
    const found = await server.getTransaction(hash);
    if (found.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      const measured = measure(found.resultMetaXdr, found.resultXdr.feeCharged, found.ledger);
      steps[id] = measured;
      say(`   tx ${hash}, fee ${measured.feeCharged} stroops`);
      return;
    }
    check(found.status !== rpc.Api.GetTransactionStatus.FAILED, `${id}: transaction ${hash} failed`);
    await sleep(2_000);
  }
  throw new Error(`${id}: testnet does not show transaction ${hash}`);
}

async function send(id: string, args: string[]): Promise<string> {
  next(id);
  const { stdout, stderr } = must(args);
  await settle(id, hashOf(stderr));
  return stdout;
}

const invocation = (contract: string, source: string, call: string[], options: string[] = []) => [
  ...["contract", "invoke", "--id", contract, "--source-account", source, ...net, ...options, "--", ...call],
];
const invoke = (id: string, contract: string, source: string, call: string[]) =>
  send(id, invocation(contract, source, call));

function view(contract: string, ...call: string[]): unknown {
  return JSON.parse(must(invocation(contract, "user", call, ["--send=no"])).stdout);
}

/** Simulates a call that must be refused with this contract error. */
function refused(what: string, code: number, contract: string, source: string, call: string[]): void {
  const result = cli(invocation(contract, source, call, ["--send=no"]));
  const found = result.stderr.match(/Error\(Contract, #(\d+)\)/)?.[1];
  check(!result.ok && Number(found) === code, `${what}: expected error ${code}, got ${found ?? (result.ok ? "success" : result.stderr)}`);
  say(`   refused: ${what} -> Error(Contract, #${code}), simulated`);
}

/** A call by the admin account that needs two of its three signers. */
async function signedByTwo(id: string, contract: string, call: string[]): Promise<void> {
  next(id);
  const source = ["--source-account", "admin", ...net];
  const built = must(invocation(contract, "admin", call, ["--build-only"])).stdout;
  const simulated = must(["tx", "simulate", ...source, built]).stdout;
  const once = must(["tx", "sign", "--sign-with-key", "admin", ...net, simulated]).stdout;
  if (id === "pause") {
    const alone = cli(["tx", "send", ...net, once]);
    check(!alone.ok && /bad_?auth/i.test(alone.stderr + alone.stdout), `one signature was enough: ${alone.stderr}`);
    say("   refused: the same transaction with one signature -> bad auth");
  }
  const twice = must(["tx", "sign", "--sign-with-key", "signer-2", ...net, once]).stdout;
  const hash = must(["tx", "hash", ...net, twice]).stdout;
  must(["tx", "send", ...net, twice]);
  await settle(id, hash);
}

const address = (name: string) => must(["keys", "public-key", name]).stdout;

function wasm(crate: string): { file: string; hash: string } {
  const directory = join(ROOT, "contracts", crate);
  const built = spawnSync("stellar", ["contract", "build"], { cwd: directory, encoding: "utf8" });
  if (built.status !== 0) throw new Error(`contracts/${crate} did not build:\n${built.stderr}`);
  const file = join(directory, "target/wasm32v1-none/release", `potosi_${crate.replaceAll("-", "_")}.wasm`);
  return { file, hash: createHash("sha256").update(readFileSync(file)).digest("hex") };
}

const deploy = (file: string, source: string, args: string[]) =>
  must(["contract", "deploy", "--wasm", file, "--optimize=false", "--source-account", source, ...net, "--", ...args]).stdout;

async function upload(id: string, file: string, hash: string): Promise<void> {
  next(id);
  const args = ["contract", "upload", "--wasm", file, "--optimize=false", "--source-account", "admin", ...net];
  const { stdout, stderr } = must(args);
  check(stdout === hash, `${id}: the network gave another hash, ${stdout}`);
  if (/Signing transaction/.test(stderr)) await settle(id, hashOf(stderr));
  else say("   already on testnet, so nothing was sent. The plan simulates this step on mainnet");
}

async function run(oneKey: boolean): Promise<Rehearsal> {
  const { passphrase } = await server.getNetwork();
  check(passphrase === PASSPHRASE, "the RPC server is not testnet's");
  const ranAt = new Date().toISOString();
  say(`Rehearsal of the mainnet run on Stellar testnet, ${ranAt}`);
  say(`caps: ${show(BigInt(VAULT_CONFIG.account_cap))} PTSI per account, ${show(BigInt(VAULT_CONFIG.total_cap))} in total`);

  say("\nPREPARATION (not part of the list)");
  const built = Object.fromEntries(["price", "ptsi", "test-oracle", "vault"].map((crate) => [crate, wasm(crate)]));
  mkdirSync(CONFIG, { recursive: true });
  const reporterName = oneKey ? "admin" : "reporter";
  for (const name of new Set(["issuer", "admin", "signer-2", "signer-3", "user", reporterName])) {
    must(["keys", "generate", name, "--fund", ...net]);
    say(`   ${name.padEnd(8)} ${address(name)}`);
  }
  const [issuer, admin, me, reporter] = ["issuer", "admin", "user", reporterName].map(address);
  if (oneKey) say("   one key: the admin is also the reporter");
  const usdc = `USDC:${issuer}`;
  const bondAsset = `TBOND:${issuer}`;
  const fromIssuer = ["--source-account", "issuer", ...net];
  must(["tx", "new", "set-options", "--set-revocable", "--set-clawback-enabled", ...fromIssuer]);
  const usdcId = must(["contract", "asset", "deploy", "--asset", usdc, ...fromIssuer]).stdout;
  const bond = must(["contract", "asset", "deploy", "--asset", bondAsset, ...fromIssuer]).stdout;

  const live = await feeds();
  const now = Math.floor(Date.now() / 1000);
  const oracles = live.map(({ name, price, ageSecs }, i) => {
    const decimals = [8, 14][i];
    const id = deploy(built["test-oracle"].file, "issuer", ["--admin", issuer, "--decimals", `${decimals}`]);
    const value = `${price * 10n ** BigInt(decimals - 7)}`;
    must(invocation(id, "issuer", ["set_price", "--price", value, "--timestamp", `${now - ageSecs}`]));
    say(`   ${name} stand-in ${id}: ${show(price)}, ${(ageSecs / 3600).toFixed(1)} h old, as on mainnet`);
    return id;
  });
  const official = { nav: live[0].price, timestamp: now - live[0].ageSecs };

  say("\nTHE LIST");
  await upload("upload-price", built.price.file, built.price.hash);
  await upload("upload-ptsi", built.ptsi.file, built.ptsi.hash);
  await upload("upload-vault", built.vault.file, built.vault.hash);
  const create = (id: string, crate: string, args: string[]) =>
    send(id, ["contract", "deploy", "--wasm-hash", built[crate].hash, "--source-account", "admin", ...net, "--", ...args]);
  const price = await create("deploy-price", "price", [
    ...["--admin", admin, "--reporter", reporter, "--params", JSON.stringify(PRICE_PARAMS)],
    ...["--oracles", JSON.stringify(oracles), "--asset", JSON.stringify({ Stellar: bond })],
    ...["--nav", `${official.nav}`, "--timestamp", `${official.timestamp}`],
  ]);
  say(`   price ${price}: mint price ${show(BigInt(view(price, "mint_price") as string))}, limit ${String(view(price, "max_ltv_bps"))} bps`);
  const ptsi = await create("deploy-ptsi", "ptsi", ["--admin", admin]);
  const vault = await create("deploy-vault", "vault", [
    ...["--admin", admin, "--bond", bond, "--ptsi", ptsi, "--price", price],
    ...["--config", JSON.stringify(VAULT_CONFIG)],
  ]);
  check(JSON.stringify(view(vault, "config")) !== "{}", "the vault has no configuration");
  const config = view(vault, "config") as Record<string, unknown>;
  for (const [name, value] of Object.entries(VAULT_CONFIG)) check(String(config[name]) === String(value), `config ${name}`);
  await invoke("set-vault", ptsi, "admin", ["set_vault", "--vault", vault]);

  next("multisig");
  const setOptions = ["--source-account", "admin", ...net, "--build-only", "--signer-weight", "1"];
  const first = must(["tx", "new", "set-options", ...setOptions, "--fee", "200", "--signer", address("signer-2")]).stdout;
  const second = must(
    [
      ...["tx", "op", "add", "set-options", "--signer", address("signer-3"), "--signer-weight", "1"],
      ...["--low-threshold", "2", "--med-threshold", "2", "--high-threshold", "2", "--source-account", "admin", ...net],
    ],
    first,
  ).stdout;
  const signed = must(["tx", "sign", "--sign-with-key", "admin", ...net, second]).stdout;
  must(["tx", "send", ...net, signed]);
  await settle("multisig", must(["tx", "hash", ...net, signed]).stdout);

  const mine = ["--source-account", "user", ...net];
  await send("trust-usdc", ["tx", "new", "change-trust", "--line", usdc, ...mine]);
  const budget = AMOUNTS.spendUsdc + AMOUNTS.poolUsdc;
  must(["tx", "new", "payment", "--destination", me, "--asset", usdc, "--amount", `${budget}`, ...fromIssuer]);
  await send("trust-bond", ["tx", "new", "change-trust", "--line", bondAsset, ...mine]);

  // The issuer sells at the price mainnet's exchange gives for this amount.
  const quoted = (await purchase(AMOUNTS.spendUsdc)).exchange;
  must([
    ...["tx", "new", "manage-sell-offer", "--selling", bondAsset, "--buying", usdc, "--amount", `${1_000n * ONE}`],
    ...["--price", `${AMOUNTS.spendUsdc}:${quoted}`, ...fromIssuer],
  ]);
  const swap = (from: string, to: string, amount: bigint, least: bigint) => [
    ...["tx", "new", "path-payment-strict-send", "--send-asset", from, "--send-amount", `${amount}`],
    ...["--destination", me, "--dest-asset", to, "--dest-min", `${least}`, ...mine],
  ];
  await send("buy-bond", swap(usdc, bondAsset, AMOUNTS.spendUsdc, (quoted * 995n) / 1000n));
  const bought = BigInt(view(bond, "balance", "--id", me) as string);
  say(`   bought ${show(bought)} bonds`);

  const mineAt = (name: string, amount: bigint) => [name, "--user", me, "--amount", `${amount}`];
  const debt = () => BigInt((view(vault, "position", "--user", me) as { debt: string }).debt);
  await invoke("deposit-first", vault, "user", mineAt("deposit", AMOUNTS.firstDeposit));
  await invoke("deposit", vault, "user", mineAt("deposit", AMOUNTS.secondDeposit));
  await invoke("sell", vault, "user", ["sell", "--user", me, "--bond_amount", `${AMOUNTS.sellBonds}`]);
  await invoke("mint", vault, "user", mineAt("mint", AMOUNTS.mint));
  await invoke("pay", vault, "user", ["pay", "--user", me, "--to", reporter, "--amount", `${AMOUNTS.pay}`]);
  // The caps, with a position big enough that the borrowing limit cannot refuse
  // first: the issuer's, who has any number of bonds. Not part of the list, and
  // taken back at once.
  const theirs = (name: string, amount: bigint) => [name, "--user", issuer, "--amount", `${amount}`];
  const totalCap = BigInt(VAULT_CONFIG.total_cap);
  const issued = () => {
    const { debt: owed, sold } = view(vault, "totals") as Record<string, string>;
    return BigInt(owed) + BigInt(sold);
  };
  must(invocation(vault, "issuer", theirs("deposit", totalCap)));
  refused("minting past the cap per account", 301, vault, "issuer", theirs("mint", BigInt(VAULT_CONFIG.account_cap) + 1n));
  refused("minting past the total cap", 302, vault, "issuer", theirs("mint", totalCap - issued() + 1n));
  must(invocation(vault, "issuer", theirs("withdraw", totalCap)));

  const pair = ["--token_a", ptsi, "--token_b", usdcId];
  const deadline = () => ["--to", me, "--deadline", `${Math.floor(Date.now() / 1000) + 600}`];
  await invoke("seed-pool", ROUTER, "user", [
    ...["add_liquidity", ...pair, "--amount_a_desired", `${AMOUNTS.poolPtsi}`, "--amount_b_desired", `${AMOUNTS.poolUsdc}`],
    ...["--amount_a_min", `${AMOUNTS.poolPtsi}`, "--amount_b_min", `${AMOUNTS.poolUsdc}`, ...deadline()],
  ]);
  const pool = view(ROUTER, "router_pair_for", ...pair) as string;
  say(`   pool ${pool}`);

  const held = (account: string) => BigInt(view(ptsi, "balance", "--account", account) as string);
  const dollars = () => BigInt(view(usdcId, "balance", "--id", me) as string);
  const path = JSON.stringify([ptsi, usdcId]);
  const quoteIn = view(ROUTER, "router_get_amounts_in", "--amount_out", `${AMOUNTS.swapUsdc}`, "--path", path) as string[];
  const [ptsiBefore, usdcBefore] = [held(me), dollars()];
  await invoke("swap", ROUTER, "user", [
    ...["swap_tokens_for_exact_tokens", "--amount_out", `${AMOUNTS.swapUsdc}`],
    ...["--amount_in_max", `${(BigInt(quoteIn[0]) * 1005n) / 1000n}`, "--path", path, ...deadline()],
  ]);
  const swapCost = ptsiBefore - held(me);
  check(dollars() - usdcBefore === AMOUNTS.swapUsdc, "the swap did not pay exactly what was asked");
  const overPar = ((swapCost - AMOUNTS.swapUsdc) * 10_000n) / AMOUNTS.swapUsdc;
  say(`   ${show(swapCost)} PTSI for ${show(AMOUNTS.swapUsdc)} USDC: ${overPar / 100n}.${String(overPar % 100n).padStart(2, "0")}% over one for one, the pool's fee and price move`);

  await invoke("redeem", vault, "user", ["redeem", "--caller", me, "--ptsi_amount", `${AMOUNTS.redeem}`]);

  await signedByTwo("pause", vault, ["pause"]);
  refused("minting while paused", 300, vault, "user", mineAt("mint", ONE));
  await signedByTwo("unpause", vault, ["unpause"]);
  await signedByTwo("exit-only", vault, ["set_exit_only", "--on", "true"]);
  refused("depositing in exit-only", 308, vault, "user", mineAt("deposit", ONE / 10n));
  await signedByTwo("exit-only-off", vault, ["set_exit_only", "--on", "false"]);
  check(view(vault, "exit_only") === false, "the vault stayed in exit-only");

  const shares = BigInt(view(pool, "balance", "--id", me) as string);
  await invoke("empty-pool", ROUTER, "user", [
    ...["remove_liquidity", ...pair, "--liquidity", `${shares}`],
    ...["--amount_a_min", `${(AMOUNTS.poolPtsi * 99n) / 100n}`, "--amount_b_min", `${((AMOUNTS.poolUsdc - AMOUNTS.swapUsdc) * 99n) / 100n}`, ...deadline()],
  ]);
  const back = ["transfer", "--from", reporter, "--to", me, "--amount", `${AMOUNTS.pay}`];
  // With one key the reporter is the 2-of-3 account, so one signature is not enough.
  if (oneKey) await signedByTwo("return-ptsi", ptsi, back);
  else await invoke("return-ptsi", ptsi, "reporter", back);
  await invoke("repay", vault, "user", mineAt("repay", debt()));
  await invoke("withdraw", vault, "user", mineAt("withdraw", AMOUNTS.firstDeposit + AMOUNTS.secondDeposit));
  const rest = held(me);
  await invoke("redeem-rest", vault, "user", ["redeem", "--caller", me, "--ptsi_amount", `${rest}`]);

  must([
    ...["tx", "new", "manage-buy-offer", "--selling", usdc, "--buying", bondAsset, "--amount", `${1_000n * ONE}`],
    ...["--price", `${(AMOUNTS.spendUsdc * 999n) / 1000n}:${quoted}`, ...fromIssuer],
  ]);
  const kept = BigInt(view(bond, "balance", "--id", me) as string);
  await send("sell-back", swap(bondAsset, usdc, kept, (AMOUNTS.spendUsdc * 99n) / 100n));
  check(position === STEPS.length, "the list was not finished");

  const totals = view(vault, "totals") as Record<string, string>;
  const supply = BigInt(view(ptsi, "total_supply") as string);
  say("\nWHAT IS LEFT");
  say(`   bonds back ${show(kept)} of ${show(bought)}; ${show(bought - kept)} stay in the vault as fees`);
  say(`   USDC back ${show(dollars())} of ${show(budget)}`);
  say(`   PTSI in existence ${show(supply)}, locked in the pool for good`);
  say(`   vault ${JSON.stringify(totals)}`);
  check(totals.debt === "0" && totals.collateral === "0", "the vault is not empty");
  check(supply + BigInt(totals.surplus) === BigInt(totals.sold), "supply + surplus == debt + sold");
  check(view(vault, "exit_only") === false, "the vault did not end open");
  say("\nEvery step gave the expected result, with a classic asset like USTRY as the bond.");
  return {
    ranAt,
    bond: "classic asset",
    wasm: Object.fromEntries(["price", "ptsi", "vault"].map((crate) => [crate, built[crate].hash])),
    steps: Object.fromEntries(STEPS.filter(({ kind }) => kind === "contract").map(({ id }) => [id, steps[id]])),
  };
}

try {
  const { values } = parseArgs({ options: { record: { type: "boolean" }, "one-key": { type: "boolean" } } });
  const oneKey = values["one-key"] ?? false;
  if (oneKey && values.record) throw new Error("--one-key is not recorded: run it without --record");
  const result = await run(oneKey);
  if (values.record) {
    const evidence = join(ROOT, "docs/evidence/mainnet-rehearsal");
    writeFileSync(`${evidence}.txt`, `${lines.join("\n")}\n`);
    writeFileSync(`${evidence}.json`, `${JSON.stringify(result, null, 2)}\n`);
    console.log("recorded in docs/evidence/mainnet-rehearsal.txt and .json");
  }
} catch (error) {
  console.error(`mainnet-rehearse: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  rmSync(CONFIG, { recursive: true, force: true });
}
