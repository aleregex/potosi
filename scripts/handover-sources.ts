/**
 * Gives the three stand-in price sources on testnet an admin of their own, so
 * that the key that refreshes them can do nothing else.
 *
 * Usage: node scripts/handover-sources.ts --new-admin <G...> [--send]
 *        ... --rehearse <folder>
 *
 *   (nothing)   checks everything and says what would be sent. Sends nothing
 *   --send      does it, and records it in deployments/testnet.json,
 *               docs/claims.json and docs/running.md
 *   --rehearse  the same on the throwaway contracts of `pnpm prices:rehearse
 *               create`: reads testnet.json in the folder, signs with the
 *               identities in its `stellar` folder and touches no other file
 *
 * A source's admin cannot be changed, so this creates three new sources from
 * the same Wasm, copies into each the reading its old one holds, and points the
 * price contract at them with `set_oracles`. The price contract, the vault,
 * PTSI and the bond are not deployed again, and there is a price all along: the
 * old sources count until that one transaction. Stopped before it, nothing has
 * changed but a few unused contracts, and it can be run again. Run again with
 * another address it replaces the key.
 *
 * Signed by name by two identities of the `stellar` CLI: `potosi-issuer`, the
 * admin of the price contract, and `potosi-sources`, the new admin. No secret
 * passes through this script. Testnet only.
 *
 * Only for the contracts deployed before docs/release.md. Later ones take new
 * sources through `propose_rules`, five days after they are announced.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import "./lib/keeper-resolve.ts";
import type { Source } from "./lib/report-nav.ts";

// After the hook above, which lets lib/potosi load.
const { problems, recordHandover, renameSources } = await import("./lib/handover-sources.ts");

const NETWORK = ["--network", "testnet"];
const HORIZON = "https://horizon-testnet.stellar.org";
const RPC = "https://soroban-testnet.stellar.org";
const ISSUER = "potosi-issuer";
const SOURCES = "potosi-sources";
const TIMEOUT_MS = 180_000;

const { values } = parseArgs({
  options: { "new-admin": { type: "string" }, send: { type: "boolean" }, rehearse: { type: "string" } },
});
const root = new URL("../", import.meta.url).pathname;
const folder = values.rehearse === undefined ? null : resolve(values.rehearse);
const record = folder === null ? join(root, "deployments/testnet.json") : join(folder, "testnet.json");
const config = folder === null ? [] : ["--config-dir", join(folder, "stellar")];

const deployment = JSON.parse(readFileSync(record, "utf8")) as {
  network: string;
  release?: string;
  accounts: { admin: string };
  testOracles: Source[];
} & Record<"price" | "vault", { contractId: string }>;
if (deployment.network !== "testnet") throw new Error("the deployment file is not for testnet");
if (deployment.release !== undefined) {
  throw new Error("these contracts have no set_oracles: new sources are proposed with propose_rules and take effect five days later (docs/price.md)");
}

function cli(args: string[]) {
  const env = { ...process.env };
  // Testnet only. Drop any environment override that could point elsewhere.
  for (const name of Object.keys(env)) if (name.startsWith("STELLAR_")) delete env[name];
  const result = spawnSync("stellar", args, { env, encoding: "utf8", timeout: TIMEOUT_MS });
  if (result.error) throw new Error(`stellar did not finish: ${result.error.message}`);
  return { ok: result.status === 0, stdout: result.stdout.trim(), stderr: result.stderr.trim() };
}

const sleep = (ms: number) => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Whether testnet applied the transaction, asked for up to a minute: the CLI can give up waiting on one that is applied all the same. */
function applied(hash: string): boolean {
  for (let asked = 0; asked < 6; asked += 1) {
    const { stdout } = spawnSync("curl", ["-s", "--max-time", "20", `${HORIZON}/transactions/${hash}`], { encoding: "utf8" });
    if (/"successful":\s*true/.test(stdout ?? "")) return true;
    if (/"successful":\s*false/.test(stdout ?? "")) return false;
    sleep(10_000);
  }
  return false;
}

/**
 * Runs it. Again when another transaction of the same account took its place:
 * then nothing was applied. When the CLI stops waiting for testnet, the
 * transaction is looked up: applied, a call is done; a contract whose address
 * the CLI did not print, or a transaction that never arrived, is sent again.
 */
function must(args: string[]) {
  for (let attempt = 1; ; attempt += 1) {
    const result = cli(args);
    if (result.ok) return result;
    const late = /submission timeout/i.test(result.stderr);
    if (late) {
      const hash = result.stderr.match(/Signing transaction: ([0-9a-f]{64})/)?.[1];
      if (hash && applied(hash) && args[1] === "invoke") return { ...result, ok: true };
      console.error(`testnet did not confirm in time (attempt ${attempt} of 5); sending again`);
    }
    if (attempt === 5 || !(late || /TxBadSeq/i.test(result.stderr))) throw new Error(`stellar ${args.slice(0, 2).join(" ")} failed:\n${result.stderr}`);
    sleep(7_000);
  }
}

const invoke = (id: string, signer: string, send: "yes" | "no", call: string[]) =>
  must(["contract", "invoke", "--id", id, "--source-account", signer, ...NETWORK, ...config, `--send=${send}`, "--", ...call]);

/** A read, simulated from a public address: nothing is signed. */
const view = <T>(id: string, ...call: string[]) => JSON.parse(invoke(id, deployment.accounts.admin, "no", call).stdout) as T;

function hashOf(stderr: string): string {
  const hash = stderr.match(/Signing transaction: ([0-9a-f]{64})/)?.[1];
  if (!hash) throw new Error(`the CLI gave no transaction hash:\n${stderr}`);
  return hash;
}

const identity = (name: string) => {
  const found = cli(["keys", "public-key", name, ...config]);
  return found.ok ? found.stdout : null;
};

interface LastPrice {
  price: string;
  timestamp: string | number;
}

const { price, vault } = deployment;
const asset = JSON.stringify(view(price.contractId, "asset"));
const readingOf = (id: string) => view<LastPrice>(id, "lastprice", "--asset", asset);

/** Asks Horizon, and the RPC server when Horizon fails: only a clear "not found" from one of them counts as missing. */
async function exists(account: string): Promise<boolean> {
  const horizon = await fetch(`${HORIZON}/accounts/${account}`, { signal: AbortSignal.timeout(30_000) }).catch(() => null);
  if (horizon?.ok) return true;
  if (horizon?.status === 404) return false;
  const { rpc } = await import("@stellar/stellar-sdk");
  return new rpc.Server(RPC).getAccount(account).then(() => true, (error: unknown) => {
    if (/not found/i.test(String(error))) return false;
    throw new Error(`testnet did not say whether ${account} exists: ${String(error)}`);
  });
}

async function main(): Promise<void> {
  const newAdmin = values["new-admin"];
  if (newAdmin === undefined) throw new Error("usage: node scripts/handover-sources.ts --new-admin <G...> [--send]");
  const recorded = deployment.testOracles.map(({ contractId }) => contractId);
  const report = view<{ timestamp: string }>(price.contractId, "last_report");
  const now = Number(report.timestamp) + Number(view(price.contractId, "staleness_secs"));
  const before = recorded.map(readingOf);
  const valid = /^G[A-Z2-7]{55}$/.test(newAdmin);
  const found = problems({
    newAdmin,
    funded: valid && (await exists(newAdmin)),
    productAdmins: {
      price: view(price.contractId, "admin"),
      vault: view(vault.contractId, "admin"),
      // These two have no function that tells it: the recorded one.
      PTSI: deployment.accounts.admin,
      bond: deployment.accounts.admin,
    },
    reporter: view(price.contractId, "reporter"),
    issuerIdentity: identity(ISSUER),
    sourcesIdentity: identity(SOURCES),
    reads: view(price.contractId, "oracles"),
    recorded,
    oldestReadingSecs: now - Math.min(...before.map(({ timestamp }) => Number(timestamp))),
    maxAgeSecs: Number(view<{ oracle_max_age_secs: string }>(price.contractId, "params").oracle_max_age_secs),
  });
  if (found.length > 0) throw new Error(`nothing was sent:\n- ${found.join("\n- ")}`);

  const wasm = must(["contract", "info", "hash", "--id", recorded[0], ...NETWORK]).stdout;
  console.log(`Price contract ${price.contractId}\nNew admin of its three sources: ${newAdmin}`);
  if (!values.send) {
    console.log(`Would create three contracts of Wasm ${wasm}, copy into each the reading of the source it replaces, and call set_oracles.`);
    console.log("Every check passed. Nothing was sent. Run again with --send to do it.");
    return;
  }

  const contractIds = deployment.testOracles.map((source) => {
    const args = ["contract", "deploy", "--wasm-hash", wasm, "--source-account", ISSUER, ...NETWORK, ...config];
    const id = must([...args, "--", "--admin", newAdmin, "--decimals", `${source.decimals}`]).stdout;
    // Read again: the reporter may have written a newer one meanwhile.
    const reading = readingOf(source.contractId);
    const call = ["set_price", "--price", `${reading.price}`, "--timestamp", `${reading.timestamp}`];
    const { stderr } = invoke(id, SOURCES, "yes", call);
    console.log(`${source.standsFor} stand-in ${id}\n  first reading ${reading.price}, tx ${hashOf(stderr)}`);
    return id;
  });

  const { stderr } = invoke(price.contractId, ISSUER, "yes", ["set_oracles", "--oracles", JSON.stringify(contractIds), "--asset", asset]);
  const setOracles = hashOf(stderr);
  console.log(`set_oracles tx ${setOracles}`);

  // Recorded before the last checks: from here on these are the sources.
  const save = (file: string, text: string) => {
    writeFileSync(`${file}.tmp`, text);
    renameSync(`${file}.tmp`, file);
    console.log(`updated ${file}`);
  };
  save(record, recordHandover(readFileSync(record, "utf8"), { newAdmin, contractIds, setOracles }));
  if (folder === null) {
    for (const name of ["docs/claims.json", "docs/running.md"]) {
      const file = join(root, name);
      save(file, renameSources(readFileSync(file, "utf8"), recorded, contractIds));
    }
  }
  if (view<string[]>(price.contractId, "oracles").join() !== contractIds.join()) throw new Error("the price contract does not read the new sources");
  console.log(`The price contract reads the new sources. mint_price ${view(price.contractId, "mint_price")}`);
}

main().catch((error: unknown) => {
  console.error(`handover-sources: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
