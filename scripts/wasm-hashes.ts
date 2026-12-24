/**
 * Builds every contract and compares its Wasm with the one recorded for testnet.
 *
 * Usage: pnpm wasm:hashes
 *
 * Each crate is built with `stellar contract build`, as the deploy scripts do.
 * A contract that testnet runs from an earlier commit is also built from that
 * commit, in a temporary clone that is deleted at the end.
 *
 * Exit status: 0 when every recorded hash was reproduced, by this tree or by the
 * commit the deployment came from; 1 when one was not; 2 when a build failed or
 * something it needs is missing.
 *
 * Needs rustup and the stellar CLI. Nothing is read from or sent to a network,
 * except the crates cargo has not downloaded yet. `pnpm proof` compares the same
 * recorded hashes with testnet.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { arch, platform, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  compare,
  CRATES,
  DEPLOYED_FROM,
  notReproduced,
  recordedHashes,
  renderRows,
  type Build,
} from "./lib/wasm-hashes.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** The compiler this repository pins. An older commit may not name one itself. */
function pinnedRust(): string {
  const file = readFileSync(join(ROOT, "contracts/rust-toolchain.toml"), "utf8");
  const channel = /^channel = "([^"]+)"/m.exec(file)?.[1];
  if (!channel) throw new Error("contracts/rust-toolchain.toml names no channel");
  return channel;
}

function output(command: string, args: string[], env = process.env): string {
  return execFileSync(command, args, { cwd: ROOT, encoding: "utf8", env }).trim();
}

function build(root: string, crate: string, env: NodeJS.ProcessEnv): string {
  const directory = join(root, "contracts", crate);
  console.error(`Building ${directory}`);
  execFileSync("stellar", ["contract", "build"], { cwd: directory, env, stdio: ["ignore", "ignore", "inherit"] });
  const name = `potosi_${crate.replaceAll("-", "_")}.wasm`;
  const wasm = readFileSync(join(directory, "target/wasm32v1-none/release", name));
  return createHash("sha256").update(wasm).digest("hex");
}

function main(): number {
  const read = (path: string): unknown => JSON.parse(readFileSync(join(ROOT, path), "utf8"));
  const recorded = recordedHashes(read("deployments/testnet.json"), read("docs/claims.json"));

  const rust = pinnedRust();
  const env: NodeJS.ProcessEnv = { ...process.env, RUSTUP_TOOLCHAIN: rust };
  // A shared target directory would move the Wasm away from where it is read.
  delete env.CARGO_TARGET_DIR;

  const cli = output("stellar", ["--version"]).split("\n")[0];
  const compiler = output("rustc", ["--version"], env);

  const builds: Build[] = CRATES.map((crate) => ({ crate, from: "this tree", sha256: build(ROOT, crate, env) }));
  for (const [crate, commit] of Object.entries(DEPLOYED_FROM)) {
    const clone = mkdtempSync(join(tmpdir(), "potosi-wasm-"));
    try {
      execFileSync("git", ["clone", "--quiet", "--no-checkout", ROOT, clone]);
      execFileSync("git", ["checkout", "--quiet", commit], { cwd: clone });
      builds.push({ crate, from: `commit ${commit}`, sha256: build(clone, crate, env) });
    } finally {
      rmSync(clone, { recursive: true, force: true });
    }
  }

  const rows = compare(builds, recorded);
  console.log(`${compiler}; ${cli}; ${platform()} ${arch()}\n`);
  console.log(renderRows(rows));
  const missing = notReproduced(rows);
  if (missing.length > 0) {
    console.log(`\nNot reproduced on this machine: ${missing.join(", ")}. See docs/security.md#reproducible-builds.`);
    return 1;
  }
  console.log(`\nAll ${recorded.length} recorded Wasm hashes were reproduced.`);
  return 0;
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(`wasm-hashes: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 2;
}
