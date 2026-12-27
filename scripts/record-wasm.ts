/**
 * Saves the code testnet runs for each contract in deployments/wasm, so that
 * `pnpm judge` can check it against deployments/testnet.json without Rust.
 *
 * Usage: pnpm record:wasm
 *
 * It only reads, over HTTPS. A file is written only when its SHA-256 is the
 * recorded one. That the source in contracts/ gives the same files is what
 * `pnpm wasm:hashes` checks.
 *
 * Exit status: 0 when every file was saved, 1 otherwise.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { contractCode } from "./lib/judge-net.ts";
import { recordedHashes, wasmFile } from "./lib/wasm-hashes.ts";

const ROOT = new URL("../", import.meta.url);
const read = (path: string): unknown => JSON.parse(readFileSync(new URL(path, ROOT), "utf8"));

try {
  mkdirSync(new URL("deployments/wasm", ROOT), { recursive: true });
  for (const { crate, sha256 } of recordedHashes(read("deployments/testnet.json"), read("docs/claims.json"))) {
    const code = await contractCode(sha256);
    if (code === null) throw new Error(`testnet has no code with the hash recorded for ${crate}`);
    if (createHash("sha256").update(code).digest("hex") !== sha256) throw new Error(`the code of ${crate} has another hash`);
    writeFileSync(new URL(wasmFile(crate), ROOT), code);
    console.log(`${wasmFile(crate).padEnd(34)} ${String(code.length).padStart(6)} bytes  ${sha256}`);
  }
} catch (error) {
  console.error(`record-wasm: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
