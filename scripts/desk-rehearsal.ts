/**
 * Rehearses scripts/deploy-desk.ts on testnet, and then a visitor's purchase
 * with the app's own code, on contracts and accounts of its own.
 *
 * Usage: pnpm desk:rehearse --dir <folder>
 *
 * It creates what `pnpm prices:rehearse create` does (four stand-ins and a
 * vault, with throwaway accounts), deploys a desk with the command the owner
 * runs, and compares each answer of the contract with the rule the simulated
 * app uses. It ends with every refusal.
 *
 * The folder must be outside the repository. It holds the keys of the
 * throwaway accounts, readable by its owner only: delete it afterwards. No key
 * is printed. Exit status: 0 when every check passed, 1 otherwise. Testnet only.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import "./lib/keeper-resolve.ts";
import "./lib/json-modules.ts";
import { Address, Keypair } from "@stellar/stellar-sdk";
import type { RecordedDesk } from "./lib/deploy-desk.ts";

// After the hooks above, which let lib/potosi load.
const { SorobanNetwork } = await import("../lib/potosi/soroban/network.ts");
const { SorobanClient } = await import("../lib/potosi/soroban/client.ts");
const { SessionStore, memoryStore } = await import("../lib/potosi/soroban/store.ts");
const { TESTNET_DEPLOYMENT, TESTNET_URLS, recordedDesk } = await import("../lib/potosi/soroban/deployment.ts");
const plan = await import("../lib/potosi/soroban/scenario/plan.ts");
const { encodeAddress, encodeAmount } = await import("../lib/potosi/soroban/codec.ts");
const { bondsFor, leastBonds, TEST_USDC, TEST_USDC_CAP } = await import("../lib/potosi/desk.ts");
const { toInputValue } = await import("../lib/potosi/units.ts");
const { REHEARSAL_OWNER } = await import("./lib/deploy-desk.ts");
type AccountSigner = import("../lib/potosi/soroban/signer.ts").AccountSigner;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SCALE = 10_000_000n;
const STOCK = 2_000;

const { values } = parseArgs({ options: { dir: { type: "string" } } });
if (values.dir === undefined) throw new Error("usage: pnpm desk:rehearse --dir <folder>");
const dir = resolve(values.dir);
if (!relative(ROOT, dir).startsWith("..")) throw new Error("--dir must be outside the repository: it will hold keys");

let failed = 0;
function check(what: string, good: boolean, detail = ""): void {
  if (!good) failed += 1;
  console.log(`${good ? "ok    " : "FAILED"}  ${what}${detail && `\n        ${detail}`}`);
}

function script(name: string, args: string[]): void {
  const flags = ["--experimental-transform-types", "--disable-warning=ExperimentalWarning", "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON"];
  const { status, stdout } = spawnSync(process.execPath, [...flags, join(ROOT, "scripts", name), ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  // Where the folder is says something about this machine and nothing about the contracts.
  console.log(stdout.trim().replaceAll(dir, "<folder>"));
  if (status !== 0) throw new Error(`${name} failed`);
}

console.log(`Rehearsal of the desk on Stellar testnet, ${new Date().toISOString()}\nContracts and accounts of this run only.\n\n## Contracts to sell bonds of`);
script("prices-rehearsal.ts", ["create", "--dir", dir]);
const keys = JSON.parse(readFileSync(join(dir, "keys.json"), "utf8")) as Record<string, string>;
const owner = Keypair.fromSecret(keys.owner);
mkdirSync(join(dir, "stellar/identity"), { recursive: true, mode: 0o700 });
writeFileSync(join(dir, `stellar/identity/${REHEARSAL_OWNER}.toml`), `secret_key = "${keys.owner}"\n`, { mode: 0o600 });

console.log("\n## pnpm desk:deploy, which only checks");
script("deploy-desk.ts", ["--rehearse", dir, "--bonds", `${STOCK}`]);
console.log("\n## pnpm desk:deploy --send");
script("deploy-desk.ts", ["--rehearse", dir, "--bonds", `${STOCK}`, "--send"]);

console.log("\n## A visitor, with the code of the app");
const record = JSON.parse(readFileSync(join(dir, "testnet.json"), "utf8"));
const entry = record.desk as RecordedDesk;
const contracts = { bond: record.bond.contractId, price: record.price.contractId, ptsi: record.ptsi.contractId, vault: record.vault.contractId };
const network = new SorobanNetwork({ deployment: { ...TESTNET_DEPLOYMENT, ...contracts, desk: recordedDesk(record), market: null, lending: null } });
const visitor = Keypair.random();
const me = visitor.publicKey();
const funded = await fetch(`${TESTNET_URLS.friendbot}?addr=${me}`, { signal: AbortSignal.timeout(90_000) });
if (!funded.ok) throw new Error(`Friendbot answered ${funded.status}`);
await network.waitForAccount(me);
console.log(`account visitor: ${me}`);

const signing: AccountSigner = {
  address: me,
  dryRun: (invocation) => network.dryRun(me, invocation),
  send: (invocation, beforeSending) => network.invoke(visitor, invocation, beforeSending),
};
const client = new SorobanClient(network, new SessionStore(memoryStore(), contracts.vault), me, undefined, (address) => (address === me ? signing : null));
const read = async () => {
  const desk = await client.desk(me);
  if (!desk.available || desk.price === null) throw new Error("the desk does not sell");
  return { ...desk, price: desk.price };
};
const bondsOf = async (address: string) => BigInt((await network.view(contracts.bond, "balance", [encodeAddress(address)])) as string);
const nameOf = async (attempt: Promise<unknown>) => attempt.then(() => "accepted", (error: { errorName?: string; message: string }) => error.errorName ?? error.message);

const opened = await read();
check("the visitor starts with no USDC, and the desk with its bonds", opened.usdc === 0n && opened.stock === BigInt(STOCK) * SCALE, `one bond is worth $${toInputValue(opened.price)}`);
await client.takeTestUsdc(me, TEST_USDC);
check("the visitor takes 1,000 test USDC, signed by nobody else", (await read()).usdc === TEST_USDC);

for (const usdc of [100n * SCALE, 333_333_333n, 1n * SCALE + 1n]) {
  const before = { desk: await read(), bonds: await bondsOf(me) };
  const quote = (await network.view(entry.contractId, "quote", [encodeAmount(usdc)])) as { bonds: bigint; price: bigint };
  check(`the quote for ${toInputValue(usdc)} USDC is what the app works out`, BigInt(quote.bonds) === bondsFor(usdc, BigInt(quote.price)));
  const bought = await client.buyBonds(me, usdc, leastBonds(bondsFor(usdc, before.desk.price)));
  const after = { desk: await read(), bonds: await bondsOf(me) };
  const moved = after.bonds - before.bonds === bought.bonds && before.desk.stock - after.desk.stock === bought.bonds && before.desk.usdc - after.desk.usdc === usdc;
  check(`paid ${toInputValue(usdc)} USDC, received ${toInputValue(bought.bonds)} bonds, and both balances moved by that`, moved, `tx ${bought.hash}`);
  check("never more bonds than what was paid is worth", bought.bonds * before.desk.price <= usdc * SCALE);
}
const { items } = await client.activityOf(me);
check("the three purchases are in the visitor's activity", items.filter(({ kind }) => kind === "buy").length === 3);

console.log("\n## What the desk refuses");
const now = await read();
check("nothing", (await nameOf(client.buyBonds(me, 0n, 0n))) === "InvalidAmount", "InvalidAmount");
check("so little that it buys no bond", (await nameOf(client.buyBonds(me, 1n, 0n))) === "AmountTooSmall", "AmountTooSmall");
check("fewer bonds than the least accepted", (await nameOf(client.buyBonds(me, 10n * SCALE, 10n * SCALE))) === "BelowMinimum", "BelowMinimum");
check("more USDC than the visitor has", (await nameOf(client.buyBonds(me, now.usdc + SCALE, 0n))) === "InsufficientBalance", "InsufficientBalance");
check("more bonds than the desk has", (await nameOf(client.buyBonds(me, 5_000n * SCALE, 0n))) === "DeskShort", "DeskShort");
check("more test USDC than one account can have", (await nameOf(client.takeTestUsdc(me, TEST_USDC_CAP + SCALE))) === "FaucetCapReached", "FaucetCapReached");
// The admin gets a bond, or a top up would fail for the lack of one and not of a signature.
await network.invoke(owner, { contractId: contracts.bond, method: "mint", args: [encodeAddress(owner.publicKey()), encodeAmount(SCALE)] });
// A dry run only notes whose signature is missing, so the visitor really tries, and the note says whose it is.
for (const method of ["top_up", "withdraw_bonds", "withdraw_usdc"]) {
  const call = { contractId: entry.contractId, method, args: [encodeAmount(SCALE)] };
  const { auth } = await network.record(call);
  const signers = auth.map(({ credentials }) => {
    if (credentials.type === "sorobanCredentialsAddress") return Address.fromScAddress(credentials.address.address).toString();
    if (credentials.type === "sorobanCredentialsAddressV2") return Address.fromScAddress(credentials.addressV2.address).toString();
    return credentials.type;
  });
  const answer = await nameOf(network.invoke(visitor, call));
  check(`${method} by the visitor: it takes the admin's signature`, answer !== "accepted" && signers.length === 1 && signers[0] === owner.publicKey(), `${answer}; needs ${signers.join(", ")}`);
}
check("and none of the three moved anything", (await read()).stock === now.stock && (await read()).usdc === now.usdc);

console.log("\n## What the admin can do");
const takings = BigInt((await network.view(entry.usdc.contractId, "balance", [encodeAddress(entry.contractId)])) as string);
const out = await network.invoke(owner, { contractId: entry.contractId, method: "withdraw_usdc", args: [encodeAmount(takings)] });
check("take out the USDC that the desk was paid", BigInt((await network.view(entry.usdc.contractId, "balance", [encodeAddress(owner.publicKey())])) as string) === takings, `tx ${out.hash}`);
const some = 100n * SCALE;
const left = await network.invoke(owner, { contractId: entry.contractId, method: "withdraw_bonds", args: [encodeAmount(some)] });
const back = await network.invoke(owner, { contractId: entry.contractId, method: "top_up", args: [encodeAmount(some)] });
check("take out bonds and put them back", (await read()).stock === now.stock && (await bondsOf(owner.publicKey())) === SCALE, `tx ${left.hash}\n        tx ${back.hash}`);

console.log("\n## A desk whose official value is ten days old");
const time = await network.ledgerTime();
const constructor = plan.constructorArgs("price", {
  owner: owner.publicKey(),
  contracts: Object.fromEntries(plan.ORACLES.map(({ contract }, index) => [contract, record.testOracles[index].contractId])),
  now: time - 10 * 86_400,
});
const stale = await network.create(owner, { wasmHash: plan.wasmOf("price"), args: constructor });
const closed = await network.create(owner, { wasmHash: entry.wasmSha256, args: [owner.publicKey(), contracts.bond, entry.usdc.contractId, stale.contractId].map(encodeAddress) });
await network.invoke(owner, { contractId: contracts.bond, method: "mint", args: [encodeAddress(closed.contractId), encodeAmount(some)] });
const old = await network.refusal(me, { contractId: closed.contractId, method: "buy", args: [encodeAddress(me), encodeAmount(SCALE), encodeAmount(0n)] });
check("sells nothing", old !== null && /Error\(Contract, #5\)/.test(old), "error 5, StalePrice");

console.log(failed === 0 ? "\nEvery check passed." : `\n${failed} checks failed.`);
process.exitCode = failed === 0 ? 0 : 1;
