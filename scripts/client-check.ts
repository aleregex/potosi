/**
 * Does the tarball of `pnpm client:pack` install and work outside this
 * repository? Packs it, installs it with npm into an empty project in the
 * system's temporary folder, type-checks a consumer and examples/
 * spend-without-selling.tsx against it, and runs the consumer. Removes all of
 * it afterwards.
 *
 * Usage: pnpm client:check [--testnet]
 *
 *   --testnet  the consumer also reads the deployed vault's price and state.
 *              It reads only: no key, no transaction.
 *
 * npm takes what its cache has and asks the registry for the rest.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pack, PACKAGE_NAME } from "./lib/client-package.ts";

const ROOT = resolve(import.meta.dirname, "..");
const { values } = parseArgs({ options: { testnet: { type: "boolean" } } });
const installed = (name: string) => (JSON.parse(readFileSync(join(ROOT, "node_modules", name, "package.json"), "utf8")) as { version: string }).version;

function run(what: string, command: string, args: string[], cwd: string): void {
  const { status, error } = spawnSync(command, args, { cwd, stdio: "inherit" });
  if (error) throw error;
  if (status !== 0) throw new Error(`${what} failed`);
  console.log(`ok  ${what}`);
}

const temp = mkdtempSync(join(tmpdir(), "potosi-client-check-"));
try {
  const { tarball, size, files } = pack(temp);
  console.log(`ok  packed: ${files.length} files, ${Math.round(size / 1024)} kB`);

  const project = join(temp, "consumer");
  mkdirSync(project);
  writeFileSync(join(project, "package.json"), `${JSON.stringify({ name: "consumer", private: true, type: "module" })}\n`);
  const also = ["@stellar/stellar-sdk", "react", "@types/react", "@types/node"].map((name) => `${name}@${installed(name)}`);
  const install = ["install", "--ignore-scripts", "--no-audit", "--no-fund", tarball, ...also];
  // The cache's list of versions can be older than what this repository already has: then the registry is asked.
  if (spawnSync("npm", [...install, "--prefer-offline"], { cwd: project, stdio: "ignore" }).status === 0) console.log("ok  installed into an empty project");
  else run("installed into an empty project", "npm", [...install, "--prefer-online"], project);

  copyFileSync(join(ROOT, "scripts/client-package/consumer.mts.template"), join(project, "consumer.mts"));
  const example = readFileSync(join(ROOT, "examples/spend-without-selling.tsx"), "utf8");
  if (!example.includes('from "@/lib/potosi"')) throw new Error("the example no longer imports @/lib/potosi: update this script");
  writeFileSync(join(project, "spend-without-selling.tsx"), example.replace('from "@/lib/potosi"', `from "${PACKAGE_NAME}"`));

  const tsc = join(ROOT, "node_modules/typescript/bin/tsc");
  for (const [module, moduleResolution] of [["nodenext", "nodenext"], ["esnext", "bundler"]]) {
    const compilerOptions = { target: "ES2022", lib: ["es2022", "dom"], module, moduleResolution, strict: true, noEmit: true, jsx: "react-jsx", types: ["node"], skipLibCheck: true };
    writeFileSync(join(project, "tsconfig.json"), JSON.stringify({ compilerOptions, files: ["consumer.mts", "spend-without-selling.tsx"] }));
    run(`types check with moduleResolution ${moduleResolution}`, process.execPath, [tsc, "-p", "tsconfig.json"], project);
  }
  run("consumer ran", process.execPath, ["consumer.mts", ...(values.testnet ? ["--testnet"] : [])], project);
  console.log(`client:check passed${values.testnet ? ", testnet read included" : " (testnet not read: --testnet)"}`);
} catch (error) {
  console.error(`client:check: ${(error as Error).message}`);
  process.exitCode = 1;
} finally {
  rmSync(temp, { recursive: true, force: true });
}
