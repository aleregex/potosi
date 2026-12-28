/**
 * Builds every contract and compares its Wasm with the recorded ones.
 *
 * Usage: pnpm wasm:hashes [--record-next]
 *
 * Two comparisons. The contracts on testnet are compared with their recorded
 * hashes; one that testnet runs from an earlier commit is built from that
 * commit, in a temporary clone that is deleted at the end. The current source
 * is compared with deployments/next-release.json, the release that is not
 * deployed yet. Each crate is built with `stellar contract build`, as the
 * deploy scripts do.
 *
 *   --record-next   write what this tree builds to deployments/next-release.json
 *
 * Exit status: 0 when every recorded hash of both was reproduced; 1 when one
 * was not; 2 when a build failed or something it needs is missing.
 *
 * Needs rustup and the stellar CLI. Nothing is read from or sent to a network,
 * except the crates cargo has not downloaded yet. `pnpm proof` compares the same
 * recorded hashes with testnet.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { arch, platform, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { crateSources } from "./lib/coverage.ts";
import {
  compare,
  CRATES,
  DEPLOYED_FROM,
  NEXT_RELEASE,
  nextHashes,
  notReproduced,
  recordedHashes,
  renderRows,
  type Build,
  type NextRelease,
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

function build(root: string, crate: string, env: NodeJS.ProcessEnv): { sha256: string; bytes: number } {
  const directory = join(root, "contracts", crate);
  console.error(`Building ${directory}`);
  execFileSync("stellar", ["contract", "build"], { cwd: directory, env, stdio: ["ignore", "ignore", "inherit"] });
  const name = `potosi_${crate.replaceAll("-", "_")}.wasm`;
  const wasm = readFileSync(join(directory, "target/wasm32v1-none/release", name));
  return { sha256: createHash("sha256").update(wasm).digest("hex"), bytes: wasm.length };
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

  const tree = CRATES.map((crate) => ({ crate, from: "this tree", ...build(ROOT, crate, env) }));
  if (process.argv.includes("--record-next")) {
    const next: NextRelease = {
      release: "delays-and-bounds",
      builtWith: `${compiler}; ${cli}; ${platform()} ${arch()}`,
      contracts: Object.fromEntries(
        tree.map(({ crate, sha256, bytes }) => [crate, { wasmSha256: sha256, bytes, sources: crateSources(ROOT, crate) }]),
      ),
    };
    writeFileSync(join(ROOT, NEXT_RELEASE), `${JSON.stringify(next, null, 2)}\n`);
    console.log(`written ${NEXT_RELEASE}\n`);
  }
  // A contract that has moved on in this tree is compared from the commit it was deployed from.
  const builds: Build[] = tree.filter(({ crate }) => !(crate in DEPLOYED_FROM));
  for (const [crate, commit] of Object.entries(DEPLOYED_FROM)) {
    const clone = mkdtempSync(join(tmpdir(), "potosi-wasm-"));
    try {
      execFileSync("git", ["clone", "--quiet", "--no-checkout", ROOT, clone]);
      execFileSync("git", ["checkout", "--quiet", commit], { cwd: clone });
      builds.push({ crate, from: `commit ${commit}`, ...build(clone, crate, env) });
    } finally {
      rmSync(clone, { recursive: true, force: true });
    }
  }

  const rows = compare(builds, recorded);
  console.log(`${compiler}; ${cli}; ${platform()} ${arch()}\n`);
  console.log(`On testnet now\n\n${renderRows(rows)}`);
  const missing = notReproduced(rows);
  if (existsSync(join(ROOT, NEXT_RELEASE))) {
    const next = compare(tree, nextHashes(read(NEXT_RELEASE) as NextRelease));
    console.log(`\nNext release, not deployed\n\n${renderRows(next)}`);
    missing.push(...notReproduced(next).map((crate) => `${crate} (next release)`));
  }
  if (missing.length > 0) {
    console.log(`\nNot reproduced on this machine: ${missing.join(", ")}. See docs/security.md#reproducible-builds.`);
    return 1;
  }
  console.log(`\nAll ${recorded.length} recorded Wasm hashes were reproduced, and those of the next release.`);
  return 0;
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(`wasm-hashes: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 2;
}
