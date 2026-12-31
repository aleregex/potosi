/**
 * Deploys the desk that sells test bonds for test USDC, on testnet.
 *
 * Usage: pnpm desk:deploy [--send] [--bonds <whole number>] [--fresh]
 *        ... --rehearse <folder>
 *
 *   (nothing)   checks everything and says what would be sent. Sends nothing
 *   --send      does it, and records it in deployments/testnet.json. The app
 *               offers to buy bonds from its next build on
 *   --bonds     how many test bonds the desk opens with, 100000 by default
 *   --fresh     replaces a desk that is already recorded
 *   --rehearse  the same on throwaway contracts: reads testnet.json in the
 *               folder, signs with the identity `rehearsal-owner` of its
 *               `stellar` folder and touches no other file (pnpm desk:rehearse)
 *
 * Four things are sent, all signed by name by `potosi-issuer`, an identity of
 * the `stellar` CLI: a test USDC (the bond's code already on testnet, under
 * another name), the desk's code, the desk, and the bonds it sells, which the
 * bond's issuer creates in the desk's own balance. No secret passes through
 * this script. The bond, the price contract, PTSI and the vault stay as they
 * are. Nothing is recorded until every check at the end has passed: stopped
 * before that it leaves a few unused contracts, and can be run again.
 *
 * That account needs two signatures since 2026-12-31 and this script gives one,
 * so --send fails: docs/running.md, "What stops working". --rehearse does not.
 *
 * Testnet only.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import "./lib/keeper-resolve.ts";
import "./lib/json-modules.ts";

// After the hooks above, which let lib/potosi load.
const { DEFAULT_BONDS, OWNER, REHEARSAL_OWNER, USDC, hasDesk, problems, recordDesk } = await import("./lib/deploy-desk.ts");
const { bondsFor } = await import("../lib/potosi/desk.ts");
const { SCALE } = await import("../lib/potosi/units.ts");

const NETWORK = ["--network", "testnet"];
const HORIZON = "https://horizon-testnet.stellar.org";
const TIMEOUT_MS = 180_000;

const { values } = parseArgs({
  options: { send: { type: "boolean" }, bonds: { type: "string" }, fresh: { type: "boolean" }, rehearse: { type: "string" } },
});
const root = new URL("../", import.meta.url).pathname;
const folder = values.rehearse === undefined ? null : resolve(values.rehearse);
const record = folder === null ? join(root, "deployments/testnet.json") : join(folder, "testnet.json");
const config = folder === null ? [] : ["--config-dir", join(folder, "stellar")];
const signer = folder === null ? OWNER : REHEARSAL_OWNER;
const bonds = Number(values.bonds ?? DEFAULT_BONDS);

const deployment = JSON.parse(readFileSync(record, "utf8")) as {
  network: string;
  accounts: { admin: string };
  bond: { contractId: string; wasmSha256: string };
  price: { contractId: string };
};
const { bond, price } = deployment;
const issuer = deployment.accounts.admin;

function run(name: string, args: string[], timeout = TIMEOUT_MS) {
  const env = { ...process.env };
  // Testnet only. Drop any environment override that could point elsewhere.
  for (const key of Object.keys(env)) if (key.startsWith("STELLAR_")) delete env[key];
  const result = spawnSync(name, args, { cwd: join(root, "contracts/desk"), env, encoding: "utf8", timeout });
  if (result.error) throw new Error(`${name} did not finish: ${result.error.message}`);
  return { ok: result.status === 0, stdout: result.stdout.trim(), stderr: result.stderr.trim() };
}

const sleep = (ms: number) => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const signed = (stderr: string) => stderr.match(/Signing transaction: ([0-9a-f]{64})/)?.[1];

/** Whether testnet applied the transaction, asked for up to a minute: the CLI can give up waiting on one that is applied all the same. */
function applied(hash: string): boolean {
  for (let asked = 0; asked < 6; asked += 1) {
    const { stdout } = run("curl", ["-s", "--max-time", "20", `${HORIZON}/transactions/${hash}`]);
    if (/"successful":\s*true/.test(stdout)) return true;
    if (/"successful":\s*false/.test(stdout)) return false;
    sleep(10_000);
  }
  return false;
}

/**
 * Runs it. Again when another transaction of the same account took its place:
 * then nothing was applied. When the CLI stops waiting for testnet, a call is
 * looked up and not repeated if it was applied, so that no bond is created
 * twice. A deployment is repeated: a contract without its address is no use.
 */
function must(args: string[]) {
  for (let attempt = 1; ; attempt += 1) {
    const result = run("stellar", args);
    if (result.ok) return result;
    const late = /submission timeout/i.test(result.stderr);
    if (late) {
      const hash = signed(result.stderr);
      if (hash && args[1] === "invoke" && applied(hash)) return { ...result, ok: true };
      console.error(`testnet did not confirm in time (attempt ${attempt} of 5); sending again`);
    }
    if (attempt === 5 || !(late || /TxBadSeq/i.test(result.stderr))) throw new Error(`stellar ${args.slice(0, 2).join(" ")} failed:\n${result.stderr}`);
    sleep(7_000);
  }
}

const invoke = (id: string, source: string, send: "yes" | "no", call: string[]) =>
  must(["contract", "invoke", "--id", id, "--source-account", source, ...NETWORK, ...config, `--send=${send}`, "--", ...call]);

/** A read, simulated from a public address: nothing is signed. */
const view = <T>(id: string, ...call: string[]) => JSON.parse(invoke(id, issuer, "no", call).stdout) as T;

function deploy(wasm: string, args: string[]): string {
  return must(["contract", "deploy", "--wasm-hash", wasm, "--source-account", signer, ...NETWORK, ...config, "--", ...args]).stdout;
}

/** Compiles contracts/desk and gives the path of its Wasm and its hash. */
function build(): { file: string; sha256: string } {
  const built = run("stellar", ["contract", "build"], 900_000);
  if (!built.ok) throw new Error(`contracts/desk did not build:\n${built.stderr}`);
  const file = join(root, "contracts/desk/target/wasm32v1-none/release/potosi_desk.wasm");
  return { file, sha256: createHash("sha256").update(readFileSync(file)).digest("hex") };
}

function expect(what: string, found: unknown, wanted: unknown): void {
  if (`${found}` !== `${wanted}`) throw new Error(`${what} is ${found}, not ${wanted}. Nothing was recorded`);
}

function main(): void {
  const identity = run("stellar", ["keys", "public-key", signer, ...config]);
  const found = problems({
    network: deployment.network,
    issuer,
    identity: identity.ok ? identity.stdout : null,
    hasDesk: hasDesk(readFileSync(record, "utf8")),
    fresh: values.fresh === true,
    maxLtvBps: view<number>(price.contractId, "max_ltv_bps"),
    bonds,
  });
  if (found.length > 0) throw new Error(`nothing was sent:\n- ${found.join("\n- ")}`);

  const { file, sha256 } = build();
  console.log(`Bond ${bond.contractId}\nPrice contract ${price.contractId}\nDesk's code ${sha256}`);
  if (!values.send) {
    console.log(`Would create ${USDC.name} (${USDC.symbol}) from the bond's code ${bond.wasmSha256}, the desk, and ${bonds} test bonds in the desk's balance.`);
    console.log("Every check passed. Nothing was sent. Run again with --send to do it.");
    return;
  }

  const units = (whole: number) => BigInt(whole) * SCALE;
  const usdc = deploy(bond.wasmSha256, [
    ...["--issuer", issuer, "--name", USDC.name, "--symbol", USDC.symbol],
    ...["--auth_required", "false", "--testnet", "true", "--faucet_cap", `${units(USDC.faucetCap)}`],
  ]);
  console.log(`${USDC.name} ${usdc}`);
  // The build already optimizes, so this uploads exactly the file hashed above.
  const uploaded = must(["contract", "upload", "--wasm", file, "--optimize=false", "--source-account", signer, ...NETWORK, ...config]).stdout;
  expect("the hash of the uploaded code", uploaded, sha256);
  const desk = deploy(sha256, ["--admin", issuer, "--bond", bond.contractId, "--usdc", usdc, "--price", price.contractId]);
  console.log(`Desk ${desk}`);
  const { stderr } = invoke(bond.contractId, signer, "yes", ["mint", "--to", desk, "--amount", `${units(bonds)}`]);
  console.log(`${bonds} test bonds for the desk, tx ${signed(stderr) ?? "not shown by the CLI"}`);

  const setup = view<Record<string, string>>(desk, "setup");
  for (const [name, wanted] of Object.entries({ admin: issuer, bond: bond.contractId, usdc, price: price.contractId })) expect(`the desk's ${name}`, setup[name], wanted);
  expect("the desk's stock", view(bond.contractId, "balance", "--account", desk), units(bonds));
  expect("the USDC's symbol", view(usdc, "symbol"), USDC.symbol);
  const quote = view<{ bonds: string; price: string }>(desk, "quote", "--usdc_amount", `${units(100)}`);
  expect("what 100 USDC buys", quote.bonds, bondsFor(units(100), BigInt(quote.price)));

  const entry = { contractId: desk, wasmSha256: sha256, bond: bond.contractId, price: price.contractId, usdc: { contractId: usdc, wasmSha256: bond.wasmSha256, ...USDC } };
  // Read again: something else may have been recorded meanwhile.
  writeFileSync(`${record}.tmp`, recordDesk(readFileSync(record, "utf8"), entry));
  renameSync(`${record}.tmp`, record);
  console.log(`updated ${record}\nThe desk sells. 100 USDC buys ${Number(quote.bonds) / Number(SCALE)} bonds now.`);
}

try {
  main();
} catch (error) {
  console.error(`deploy-desk: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
