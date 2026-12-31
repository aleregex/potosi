/**
 * What the rehearsals on testnet share: throwaway accounts, contracts created
 * from the Wasm this tree built, and a report of every transaction. The keys are
 * only in memory. No identity of the `stellar` CLI is used.
 */
import "./keeper-resolve.ts";
import "./json-modules.ts";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair, Networks, Operation, TransactionBuilder, rpc, xdr } from "@stellar/stellar-sdk";
import { recordedHashes } from "./wasm-hashes.ts";

// After the hooks above, which let lib/potosi load.
const { SorobanNetwork } = await import("../../lib/potosi/soroban/network.ts");
const { contractError, encodeAddress, encodeAmount } = await import("../../lib/potosi/soroban/codec.ts");
const { TESTNET_URLS, transactionUrl } = await import("../../lib/potosi/soroban/deployment.ts");
const { formatAmount } = await import("../../lib/potosi/units.ts");

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

export const network = new SorobanNetwork();
const server = new rpc.Server(TESTNET_URLS.rpc, { timeout: 30_000 });
const lines: string[] = [];

export const say = (text: string) => {
  console.log(text);
  lines.push(text);
};
export const title = (text: string) => say(`\n## ${text}`);
export const show = (amount: bigint) => formatAmount(amount, { maxDecimals: 7 });

export function check(ok: boolean, what: string): void {
  if (!ok) throw new Error(`unexpected result: ${what}`);
}

/** A map with its names in order, as the contracts expect a struct. */
export const struct = (fields: Record<string, xdr.ScVal>) =>
  xdr.ScVal.scvMap(Object.keys(fields).sort().map((name) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(name), val: fields[name] })));

export const amounts = (user: Keypair, amount: bigint) => [encodeAddress(user.publicKey()), encodeAmount(amount)];

export async function account(role: string): Promise<Keypair> {
  const key = Keypair.random();
  const response = await fetch(`${TESTNET_URLS.friendbot}?addr=${key.publicKey()}`, { signal: AbortSignal.timeout(90_000) });
  check(response.ok, `Friendbot answered ${response.status}`);
  await network.waitForAccount(key.publicKey());
  say(`account ${role}: ${key.publicKey()}`);
  return key;
}

const sha256 = (data: Buffer) => createHash("sha256").update(data).digest("hex");

/** Whether a Wasm is the one recorded for testnet. */
export function isDeployed(crate: "price" | "vault", hash: string): boolean {
  const read = (path: string): unknown => JSON.parse(readFileSync(join(ROOT, path), "utf8"));
  return recordedHashes(read("deployments/testnet.json"), read("docs/claims.json")).find((entry) => entry.crate === crate)!.sha256 === hash;
}

/** Uploads the Wasm this tree built, and gives its hash. With `deployed` it refuses any other than the recorded one. */
export async function upload(crate: "price" | "vault", signer: Keypair, { deployed }: { deployed: boolean }): Promise<string> {
  const wasm = readFileSync(join(ROOT, `contracts/${crate}/target/wasm32v1-none/release/potosi_${crate}.wasm`));
  const hash = sha256(wasm);
  if (deployed) check(isDeployed(crate, hash), `${crate} is not the code testnet runs: run pnpm wasm:hashes`);
  const transaction = await server.prepareTransaction(
    new TransactionBuilder(await server.getAccount(signer.publicKey()), { fee: "100000", networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.uploadContractWasm({ wasm }))
      .setTimeout(120)
      .build(),
  );
  transaction.sign(signer);
  const sent = await server.sendTransaction(transaction);
  const done = await network.confirm(sent.hash, Math.floor(Date.now() / 1000) + 180);
  say(`code of ${crate}: ${hash}\n  tx ${done.hash}`);
  return hash;
}

export async function create(name: string, signer: Keypair, wasmHash: string, args: xdr.ScVal[]): Promise<string> {
  const { hash, contractId } = await network.create(signer, { wasmHash, args });
  say(`${name}: ${contractId}\n  tx ${hash}`);
  return contractId;
}

export async function send(label: string, signer: Keypair, contractId: string, method: string, args: xdr.ScVal[]): Promise<void> {
  const { hash } = await network.invoke(signer, { contractId, method, args });
  say(`${label}\n  tx ${hash}\n  ${transactionUrl(hash)}`);
}

export async function refused(label: string, code: number, signer: Keypair, contractId: string, method: string, args: xdr.ScVal[]): Promise<void> {
  const found = await network.refusal(signer.publicKey(), { contractId, method, args });
  const seen = Number(found?.match(/Error\(Contract, #(\d+)\)/)?.[1] ?? NaN);
  check(seen === code, `${label}: expected ${code}, got ${found ?? "success"}`);
  say(`${label}\n  refused: Error(Contract, #${code})${code < 100 ? ` ${contractError(code).errorName}` : ""}, in simulation, not sent`);
}

/** Runs it, and with `--record` writes what it said. Exits non-zero at the first unexpected result. */
export async function rehearse(name: string, report: string, main: () => Promise<void>): Promise<void> {
  try {
    await main();
    say("\nEvery step gave the expected result.");
    if (process.argv.includes("--record")) {
      writeFileSync(join(ROOT, report), `${lines.join("\n")}\n`);
      console.log(`written ${report}`);
    }
  } catch (error) {
    console.error(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
