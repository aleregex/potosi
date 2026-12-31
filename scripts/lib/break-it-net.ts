/**
 * How scripts/break-it.ts talks to testnet: the `stellar` CLI for every read,
 * signature and submission, Horizon only to confirm what was recorded.
 *
 * Throwaway accounts live in a temporary CLI config directory that is deleted
 * on exit. The issuer signs with the identity of your own CLI config. No secret
 * passes through this code.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RecordedOracles, RecordedStep } from "../../lib/potosi/break-it-record.ts";
import { sleep, untilTaken } from "./busy.ts";
import { isSilent } from "./attack-run.ts";
import { contractErrorCode, describeRejection, plainLabel, REJECTIONS, type Check } from "./break-it.ts";

const NETWORK = "testnet";
const HORIZON = "https://horizon-testnet.stellar.org";
/** Issuer of the test bond and admin of the vault. */
export const ISSUER = "potosi-issuer";
/** Admin of the stand-in oracles. */
const SOURCES = "potosi-sources";
const CALL_TIMEOUT_MS = 180_000;

interface Deployment {
  network: string;
  accounts: { admin: string; sources?: string };
  bond: { contractId: string };
  price: { contractId: string };
  testOracles: { standsFor: string; contractId: string; decimals: number }[];
  ptsi: { contractId: string };
  vault: { contractId: string };
}

export const deployment = JSON.parse(
  readFileSync(new URL("../../deployments/testnet.json", import.meta.url), "utf8"),
) as Deployment;
if (deployment.network !== NETWORK) {
  throw new Error(`deployments/testnet.json is for "${deployment.network}", not testnet`);
}

export const BOND = deployment.bond.contractId;
export const PRICE = deployment.price.contractId;
export const PTSI = deployment.ptsi.contractId;
export const VAULT = deployment.vault.contractId;

/** A key the CLI can sign with: a throwaway one, or the issuer's. */
export interface Signer {
  name: string;
  address: string;
  /** Options that tell the CLI where the identity is kept. */
  options: string[];
}

let throwaway: string | undefined;

function configDir(): string {
  if (!throwaway) {
    const dir = mkdtempSync(join(tmpdir(), "potosi-break-it-"));
    process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
    throwaway = dir;
  }
  return throwaway;
}

export { sleep };

/** Runs the `stellar` CLI. */
export function cli(args: string[]) {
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

export function must(args: string[]) {
  const result = cli(args);
  if (!result.ok) throw new Error(`stellar ${args.join(" ")} failed:\n${result.stderr}`);
  return result;
}

function invocation(id: string, source: string, call: string[], options: string[]) {
  const args = ["contract", "invoke", "--id", id, "--source-account", source];
  return [...args, "--network", NETWORK, ...options, "--", ...call];
}

/** Simulates a read and returns the value. Needs no key: nothing is signed. */
export function view(id: string, ...call: string[]): unknown {
  const source = deployment.accounts.admin;
  return JSON.parse(must(invocation(id, source, call, ["--send=no"])).stdout);
}

export const amountOf = (id: string, ...call: string[]) =>
  BigInt(view(id, ...call) as string | number);

export const balance = (token: string, account: string) =>
  amountOf(token, "balance", "--account", account);

export function position(user: string): { collateral: bigint; debt: bigint; state: number } {
  const raw = view(VAULT, "position", "--user", user) as {
    collateral: string;
    debt: string;
    state: number;
  };
  return { collateral: BigInt(raw.collateral), debt: BigInt(raw.debt), state: raw.state };
}

export interface Health {
  bonds_expected: string;
  bonds_held: string;
  shortfall: string;
  frozen: boolean;
}

export const health = () => view(VAULT, "health") as Health;

/** What the funder starts each throwaway account with, in stroops: 20 XLM. */
const STARTING_BALANCE = "200000000";

let funding: Signer | null | undefined;
/** The accounts the funder created in this process, to be merged back into it. */
const funded: Signer[] = [];

/**
 * The project's account that creates the throwaway ones, when
 * POTOSI_ATTACK_FUNDER names its identity of your CLI config; null otherwise.
 * A transaction then ties each of them to the project, but only if the account
 * is on our list, so one that is not is refused before anything is sent.
 */
export function funder(): Signer | null {
  if (funding !== undefined) return funding;
  const name = process.env.POTOSI_ATTACK_FUNDER;
  if (!name) return (funding = null);
  const found = cli(["keys", "public-key", name]);
  if (!found.ok) throw new Error(`the CLI has no identity ${name}, which POTOSI_ATTACK_FUNDER names`);
  const list = JSON.parse(readFileSync(new URL("../../docs/evidence/our-accounts.json", import.meta.url), "utf8")) as { address: string }[];
  if (!list.some(({ address }) => address === found.stdout)) {
    throw new Error(`the funding account ${found.stdout} is not in docs/evidence/our-accounts.json: write it there first`);
  }
  return (funding = { name, address: found.stdout, options: [] });
}

/** The network answered and applied nothing: another transaction took the sequence number, or fees rose above ours. */
const NOT_TAKEN = /TxBadSeq|TxInsufficientFee/i;

/** Sends a classic operation, again while the network does not take it. */
function operation(args: string[]) {
  let result = cli(args);
  for (let attempt = 1; attempt < 6 && !result.ok && NOT_TAKEN.test(result.stderr); attempt++) {
    sleep(7_000);
    result = cli(args);
  }
  return result;
}

/** Creates an account with a random name, funded by the funder or else by Friendbot. */
export function account(role: string): Signer {
  const name = `potosi-${role}-${randomBytes(3).toString("hex")}`;
  const options = ["--config-dir", configDir()];
  const from = funder();
  const fund = from ? [] : ["--fund"];
  must(["keys", "generate", name, ...fund, "--network", NETWORK, ...options]);
  const address = must(["keys", "public-key", name, ...options]).stdout;
  if (from) {
    const create = ["tx", "new", "create-account", "--source-account", from.name, "--destination", address];
    const result = operation([...create, "--starting-balance", STARTING_BALANCE, "--network", NETWORK]);
    if (!result.ok) throw new Error(`the funder could not create an account:\n${result.stderr}`);
    funded.push({ name, address, options });
  }
  console.log(`  account ${role}: ${address}`);
  return { name, address, options };
}

/** Merges what the funder created back into it. A failure only leaves test XLM behind. */
export function returnFunds(): void {
  for (const { name, address, options } of funded.splice(0)) {
    try {
      const merge = ["tx", "new", "account-merge", "--source-account", name, "--account", funder()!.address];
      if (!operation([...merge, "--network", NETWORK, ...options]).ok) console.error(`  ${address} was not merged back into the funder`);
    } catch (error) {
      console.error(`  ${address} was not merged back into the funder: ${(error as Error).message}`);
    }
  }
}

/** The issuer, if the CLI has its identity and it is the recorded admin. */
export function issuer(): Signer | string {
  const found = cli(["keys", "public-key", ISSUER]);
  if (!found.ok) return `the CLI has no identity ${ISSUER}`;
  if (found.stdout !== deployment.accounts.admin || found.stdout !== view(VAULT, "admin")) {
    return `the identity ${ISSUER} is not the recorded admin of the vault`;
  }
  return { name: ISSUER, address: found.stdout, options: [] };
}

/** Who can write the stand-in oracles' prices: `admin`, until they have an admin of their own. */
export function sourcesSigner(admin: Signer): Signer {
  const { sources } = deployment.accounts;
  if (sources === undefined) return admin;
  const found = cli(["keys", "public-key", SOURCES]);
  if (!found.ok || found.stdout !== sources) throw new Error(`the CLI's identity ${SOURCES} is not the recorded admin of the stand-in oracles`);
  return { name: SOURCES, address: sources, options: [] };
}

/** Waits for a submitted transaction and says whether it succeeded. */
function applied(hash: string): boolean {
  for (let attempt = 0; attempt < 12; attempt++) {
    const found = cli(["tx", "fetch", "result", "--hash", hash, "--network", NETWORK]);
    if (found.ok) return found.stdout.includes('"tx_success"');
    sleep(5_000);
  }
  return false;
}

/** Sends a call signed by `signer` and returns the transaction hash, which `print` reports. */
export function send(
  label: string,
  id: string,
  signer: Signer,
  call: string[],
  print: (line: string) => void = console.log,
): string {
  const args = invocation(id, signer.name, call, signer.options);
  // The price reporter may sign with the issuer too, and testnet's fees rise
  // when it is busy. Nothing was applied then, so the call is sent again.
  const result = operation(args);
  const hash = result.stderr.match(/Signing transaction: ([0-9a-f]{64})/)?.[1];
  // The CLI can give up waiting on a transaction that is applied all the same.
  const late = !result.ok && /submission timeout/i.test(result.stderr) && hash && applied(hash);
  if (!result.ok && !late) {
    throw new Error(`${call[0]} by ${signer.name} failed:\n${result.stderr}`);
  }
  if (!hash) throw new Error(`${call[0]} returned no transaction hash:\n${result.stderr}`);
  print(`  ${label}\n    tx ${hash}`);
  current?.push({ label: plainLabel(label), kind: "tx", hash });
  return hash;
}

/** Simulates a call. Returns the contract error it ends in, `null` if it succeeds. */
export function simulate(id: string, signer: Signer, call: string[]): number | null {
  const result = cli(invocation(id, signer.name, call, [...signer.options, "--send=no"]));
  if (result.ok) return null;
  const code = contractErrorCode(result.stderr);
  if (code === null) throw new Error(`${call[0]} failed without a contract error:\n${result.stderr}`);
  return code;
}

/** The steps of the attack now running: what `send` submits is one of them. */
let current: RecordedStep[] | undefined;

/** What one attack verified, and the steps it took, for `--record`. */
export class Run {
  checks: Check[] = [];
  steps: RecordedStep[] = [];
  oracles?: RecordedOracles;

  constructor() {
    current = this.steps;
  }

  keep(step: RecordedStep): void {
    this.steps.push({ ...step, label: plainLabel(step.label) });
  }

  check(ok: boolean, what: string): void {
    this.checks.push({ ok, what });
    if (!ok) console.log(`  UNEXPECTED: ${what}`);
  }

  attempt(what: string): void {
    console.log(`  attempt: ${what}`);
  }

  /** Records how a simulated attack ended against how it had to end. */
  outcome(what: string, expected: number, found: number | null): void {
    const result = found === null ? "it SUCCEEDED" : describeRejection(found);
    console.log(`    rejected in simulation, not submitted -> ${result}`);
    if (found !== null) {
      const errorName = REJECTIONS[found]?.name ?? `Error(Contract, #${found})`;
      this.keep({ label: what, kind: "simulation", errorCode: found, errorName });
    }
    this.check(
      found === expected,
      `${what}: expected error ${expected}, got ${found === null ? "success" : `error ${found}`}`,
    );
  }

  rejected(what: string, expected: number, signer: Signer, call: string[]): void {
    this.attempt(what);
    this.outcome(what, expected, simulate(VAULT, signer, call));
  }
}

async function horizonTransaction(hash: string): Promise<{ successful: boolean }> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const response = await fetch(`${HORIZON}/transactions/${hash}`, {
      signal: AbortSignal.timeout(30_000),
    }).catch((error: Error) => {
      throw new Error(`testnet Horizon did not answer: ${error.message}`);
    });
    if (response.ok) return (await response.json()) as { successful: boolean };
    if (response.status !== 404) throw new Error(`testnet Horizon answered ${response.status}`);
    sleep(2_000);
  }
  throw new Error(`transaction ${hash} is not on testnet`);
}

/** The authorization error in the diagnostic events of a failed transaction. */
function authError(hash: string): string | null {
  const meta = must(["tx", "fetch", "meta", "--hash", hash, "--network", NETWORK]).stdout;
  const error = meta.match(/\{"error":\{"auth":"([a-z_]+)"\}\}/)?.[1];
  const reason = meta.match(/"string":"(failed account authentication[^"]*)"/)?.[1];
  return error ? `Error(Auth, ${error})${reason ? `: ${reason}` : ""}` : null;
}

/**
 * Sends a call on the vault signed only by the sender, so that it is missing
 * the signature of the user it acts for. The CLI refuses to do that by itself,
 * so the transaction is built, simulated, signed and sent step by step, and
 * must be recorded as failed for lack of authorization.
 */
export async function unsigned(run: Run, what: string, signer: Signer, call: string[]) {
  run.attempt(what);
  const network = ["--network", NETWORK, ...signer.options];
  const build = invocation(VAULT, signer.name, call, [...signer.options, "--build-only"]);
  const built = must(build).stdout;
  const source = ["--source-account", signer.name];
  const simulated = must(["tx", "simulate", ...source, ...network, built]).stdout;
  const signed = must(["tx", "sign", "--sign-with-key", signer.name, ...network, simulated]).stdout;
  const hash = must(["tx", "hash", "--network", NETWORK, signed]).stdout;
  const sent = cli(["tx", "send", ...network, signed]);
  const { successful } = await horizonTransaction(hash).catch((error: Error) => {
    // A transaction that never arrived is not on Horizon: say why it did not.
    throw isSilent(sent.stderr) ? new Error(`${error.message}\n${sent.stderr}`) : error;
  });
  console.log(`    tx ${hash}`);
  run.check(
    successful === false && !/"status":\s*"SUCCESS"/.test(sent.stdout),
    `${what}: the transaction succeeded`,
  );
  const error = authError(hash);
  console.log(`    failed on chain -> ${error ?? "no authorization error in its diagnostics"}`);
  if (error) console.log("    why: the call needs the user's signature, and only the agent signed.");
  run.check(error !== null, `${what}: failed, but not for lack of authorization`);
  if (error) run.keep({ label: what, kind: "failed-tx", hash, errorName: error.split(": ")[0] });
}
