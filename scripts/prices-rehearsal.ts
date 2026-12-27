/**
 * Rehearses the app's own price refresh on testnet, on contracts of its own, so
 * that nothing has to stop refreshing the shared ones.
 *
 * Usage: pnpm prices:rehearse create --dir <folder> [--age <minutes>]
 *        pnpm prices:rehearse age --dir <folder> --age <minutes>
 *        pnpm prices:rehearse run --dir <folder> [--no-keys]
 *
 *   create  makes four throwaway accounts and, from the Wasm of the recorded
 *           deployment, three stand-in sources, a price contract, a bond, PTSI
 *           and a vault. The sources get an admin of their own and the price
 *           contract a reporter of its own, as docs/running.md asks for
 *   --age   how old the sources' readings are written to be, in minutes. 0 by
 *           default: then the readings age by themselves until `run`
 *   age     writes the same readings again, dated that many minutes ago, to
 *           repeat a run
 *   run     copies this tree into the folder, points the copy at those
 *           contracts, builds it and runs tests/e2e/prices.spec.ts there. No
 *           other process refreshes anything
 *   --no-keys  the same with the refresh switched off
 *
 * The price contract holds a real value of USTRY, the last but one, read from
 * mainnet without a key. Every parameter is the shared deployment's.
 *
 * The folder must be outside the repository. It holds the keys of the
 * throwaway accounts, readable by its owner only: delete it afterwards. No key
 * is printed. Testnet only.
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import "./lib/keeper-resolve.ts";
import "./lib/json-modules.ts";
import { Keypair, type xdr } from "@stellar/stellar-sdk";
import type { ScenarioContract } from "../lib/potosi/break-it-live.ts";

// After the hooks above, which let lib/potosi load.
const { SorobanNetwork } = await import("../lib/potosi/soroban/network.ts");
const plan = await import("../lib/potosi/soroban/scenario/plan.ts");
const { encodeAddress, encodeAmount } = await import("../lib/potosi/soroban/codec.ts");
const { TESTNET_URLS } = await import("../lib/potosi/soroban/deployment.ts");
const { liveValues } = await import("./lib/accrual-source.ts");
const { toNav } = await import("./lib/accrual.ts");

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ROLES = ["owner", "sources", "reporter"] as const;
type Role = (typeof ROLES)[number];

const network = new SorobanNetwork();

async function funded(role: string): Promise<Keypair> {
  const key = Keypair.random();
  const response = await fetch(`${TESTNET_URLS.friendbot}?addr=${key.publicKey()}`, { signal: AbortSignal.timeout(90_000) });
  if (!response.ok) throw new Error(`Friendbot answered ${response.status}`);
  await network.waitForAccount(key.publicKey());
  console.log(`account ${role}: ${key.publicKey()}`);
  return key;
}

/** The last value but one, so that the app finds a newer one to copy. */
async function olderValue() {
  const { values } = await liveValues();
  const found = values.at(-2);
  if (found === undefined) throw new Error("the feed holds fewer than two values");
  return { nav: toNav(found.value), timestamp: found.timestamp };
}

async function writeReading(key: Keypair, contractId: string, oracle: (typeof plan.ORACLES)[number], nav: bigint, ageSecs: number) {
  const time = (await network.ledgerTime()) - ageSecs;
  const args = [encodeAmount(plan.oraclePrice(nav, oracle)), plan.u64(time)];
  const { hash } = await network.invoke(key, { contractId, method: "set_price", args });
  console.log(`${oracle.name} reading dated ${new Date(time * 1000).toISOString()}\n  tx ${hash}`);
}

async function age(dir: string, ageSecs: number): Promise<void> {
  const { sources } = JSON.parse(readFileSync(join(dir, "keys.json"), "utf8")) as Record<Role, string>;
  const { price, testOracles } = JSON.parse(readFileSync(join(dir, "testnet.json"), "utf8"));
  const { nav } = (await network.view(price.contractId, "last_report")) as { nav: bigint };
  for (const [index, oracle] of plan.ORACLES.entries()) {
    await writeReading(Keypair.fromSecret(sources), testOracles[index].contractId, oracle, nav, ageSecs);
  }
}

async function create(dir: string, ageSecs: number): Promise<void> {
  if (existsSync(join(dir, "keys.json"))) throw new Error(`${dir} already holds a rehearsal`);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const keys = {} as Record<Role, Keypair>;
  for (const role of ROLES) keys[role] = await funded(role);
  const secrets = Object.fromEntries(ROLES.map((role) => [role, keys[role].secret()]));
  writeFileSync(join(dir, "keys.json"), JSON.stringify(secrets), { mode: 0o600 });

  const official = await olderValue();
  const contracts: Partial<Record<ScenarioContract, string>> = {};
  const address = (role: Role) => encodeAddress(keys[role].publicKey());
  async function make(contract: ScenarioContract, change: (args: xdr.ScVal[]) => xdr.ScVal[] = (args) => args) {
    const now = await network.ledgerTime();
    const args = change(plan.constructorArgs(contract, { owner: keys.owner.publicKey(), contracts, now }));
    const { contractId, hash } = await network.create(keys.owner, { wasmHash: plan.wasmOf(contract), args });
    contracts[contract] = contractId;
    console.log(`${contract} ${contractId}\n  tx ${hash}`);
  }

  for (const oracle of plan.ORACLES) {
    await make(oracle.contract, ([, decimals]) => [address("sources"), decimals]);
    await writeReading(keys.sources, plan.need(contracts, oracle.contract), oracle, official.nav, ageSecs);
  }
  await make("price", ([admin, , params, sources, asset]) => [
    admin,
    address("reporter"),
    params,
    sources,
    asset,
    encodeAmount(official.nav),
    plan.u64(official.timestamp),
  ]);
  for (const contract of ["bond", "ptsi", "vault"] as const) await make(contract);
  await network.invoke(keys.owner, {
    contractId: plan.need(contracts, "ptsi"),
    method: "set_vault",
    args: [encodeAddress(plan.need(contracts, "vault"))],
  });

  const recorded = JSON.parse(readFileSync(join(ROOT, "deployments/testnet.json"), "utf8"));
  const id = (contract: ScenarioContract) => ({ contractId: plan.need(contracts, contract) });
  const deployment = {
    ...recorded,
    accounts: Object.fromEntries(ROLES.map((role) => [role === "owner" ? "admin" : role, keys[role].publicKey()])),
    ...Object.fromEntries((["bond", "price", "ptsi", "vault"] as const).map((name) => [name, { ...recorded[name], ...id(name) }])),
    testOracles: recorded.testOracles.map((oracle: { standsFor: string }, index: number) => ({ ...oracle, ...id(plan.ORACLES[index].contract) })),
  };
  writeFileSync(join(dir, "testnet.json"), `${JSON.stringify(deployment, null, 2)}\n`);
  console.log(`\nReady at ${new Date().toISOString()}. Next: pnpm prices:rehearse run --dir ${dir}`);
}

function command(name: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = process.env): string {
  const result = spawnSync(name, args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(`${name} ${args[0]} failed`);
  return result.stdout;
}

function run(dir: string, withKeys: boolean): void {
  const app = join(dir, "app");
  rmSync(app, { recursive: true, force: true });
  const files = command("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], ROOT).split("\0").filter(Boolean);
  for (const file of files) {
    if (existsSync(join(ROOT, file))) cpSync(join(ROOT, file), join(app, file));
  }
  cpSync(join(dir, "testnet.json"), join(app, "deployments/testnet.json"));
  command("pnpm", ["install", "--frozen-lockfile", "--prefer-offline"], app);

  const secrets = JSON.parse(readFileSync(join(dir, "keys.json"), "utf8")) as Record<Role, string>;
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    E2E_MODE: "testnet",
    E2E_SPONSOR: "in-app",
    E2E_PORT: process.env.E2E_PORT ?? "3290",
    E2E_PRICES: withKeys ? "on" : "off",
    POTOSI_SOURCES_SECRET: withKeys ? secrets.sources : "",
    POTOSI_REPORTER_SECRET: withKeys ? secrets.reporter : "",
  };
  const test = spawnSync("pnpm", ["exec", "playwright", "test", "prices.spec.ts", "--project", "phone"], { cwd: app, env, stdio: "inherit" });
  process.exitCode = test.status ?? 1;
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { dir: { type: "string" }, age: { type: "string" }, "no-keys": { type: "boolean" } },
});
const [what] = positionals;
if (positionals.length !== 1 || !["create", "age", "run"].includes(what) || values.dir === undefined) {
  throw new Error("usage: pnpm prices:rehearse create|age|run --dir <folder> [--age <minutes>] [--no-keys]");
}
const dir = resolve(values.dir);
if (!relative(ROOT, dir).startsWith("..")) throw new Error("--dir must be outside the repository: it will hold keys");
const minutes = Number(values.age ?? 0);
if (!(minutes >= 0)) throw new Error("--age needs a number of minutes");
if (what === "create") await create(dir, Math.round(minutes * 60));
else if (what === "age") await age(dir, Math.round(minutes * 60));
else run(dir, !values["no-keys"]);
