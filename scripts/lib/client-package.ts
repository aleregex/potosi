/**
 * Builds the npm tarball of lib/potosi: `tsc`, then what Node needs that `tsc`
 * does not write (file extensions on relative imports, the JSON attribute), a
 * package.json and `npm pack`. Nothing is published. Used by `pnpm client:pack`
 * and `pnpm client:check`.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { nameIn } from "./paths.ts";

export const PACKAGE_NAME = "@aleregex/potosi-client";
const ROOT = resolve(import.meta.dirname, "../..");

/** What a consumer can import, and the module of lib/potosi behind it. */
export const ENTRIES: Record<string, string> = {
  ".": "index",
  "./testnet": "soroban/index",
  "./testnet/client": "soroban/client",
  "./testnet/network": "soroban/network",
  "./testnet/signer": "soroban/signer",
  "./testnet/store": "soroban/store",
};

/** A library the consumer's own code also uses, so there has to be one copy of it. */
const PEERS = ["@stellar/stellar-sdk"];
/** Loaded only when a wallet extension or a passkey is used; bundlers still resolve them. */
const DEPENDENCIES = ["@stellar/varial-sdk", "smart-account-kit"];

interface RootPackage {
  version: string;
  license: string;
  repository: string;
  engines: Record<string, string>;
  dependencies: Record<string, string>;
}

export function manifest(root: RootPackage): Record<string, unknown> {
  const versions = (names: string[]) =>
    Object.fromEntries(
      names.map((name) => {
        const version = root.dependencies[name];
        if (version === undefined) throw new Error(`package.json has no dependency ${name}`);
        return [name, version];
      }),
    );
  return {
    name: PACKAGE_NAME,
    version: root.version,
    description: "Client of Potosí: dollars against tokenized Treasury bonds on Stellar testnet, or simulated in memory.",
    license: root.license,
    repository: { type: "git", url: `git+${root.repository}.git` },
    type: "module",
    engines: root.engines,
    exports: {
      ...Object.fromEntries(
        Object.entries(ENTRIES).map(([entry, module]) => [entry, { types: `./dist/lib/potosi/${module}.d.ts`, default: `./dist/lib/potosi/${module}.js` }]),
      ),
      "./package.json": "./package.json",
    },
    // npm adds LICENSE and README.md by itself, and not NOTICE.
    files: ["dist", "NOTICE"],
    dependencies: versions(DEPENDENCIES),
    peerDependencies: versions(PEERS),
    publishConfig: { access: "public" },
  };
}

const SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)(["'])(\.{1,2}\/[^"'\n]+)\2/gm;

/**
 * One emitted file, as Node's ESM and TypeScript's `nodenext` read it. `exists`
 * says whether a path relative to the file is there.
 */
export function rewriteModule(source: string, exists: (path: string) => boolean, declaration: boolean): string {
  const rewritten = source.replace(SPECIFIER, (whole, lead: string, quote: string, specifier: string) => {
    if (specifier.endsWith(".json")) {
      if (!exists(specifier)) throw new Error(`no file for ${specifier}`);
      return whole;
    }
    const bare = specifier.replace(/\.(ts|js)$/, "");
    const found = [`${bare}.js`, `${bare}/index.js`].find(exists);
    if (found === undefined) throw new Error(`no file for ${specifier}`);
    return `${lead}${quote}${found}${quote}`;
  });
  if (declaration) return rewritten;
  return (
    rewritten
      .replace(/^(import\s[^;]*?from\s+(["'])\.[^"'\n]*\.json\2);/gm, '$1 with { type: "json" };')
      // A browser bundler that defines no `process` must still be able to load the module.
      .replace(/\bprocess\.env\.(NEXT_PUBLIC_\w+)/g, '(typeof process === "undefined" ? undefined : process.env.$1)')
  );
}

/** The packages a module imports, without their subpaths. Comments do not count. */
export function importedPackages(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
  const found = [...code.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)["']([^."'\n/][^"'\n]*)["']/gm)].map(([, name]) =>
    name.split("/").slice(0, name.startsWith("@") ? 2 : 1).join("/"),
  );
  return [...new Set(found)];
}

/** The NOTICE without what is about files the package does not hold. */
export const packageNotice = (notice: string) =>
  `${notice.trim().split(/\n\s*\n/).filter((paragraph) => !paragraph.includes("app/fonts")).join("\n\n")}\n`;

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]));

function run(command: string, args: string[], cwd: string): string {
  const { status, stdout, stderr, error } = spawnSync(command, args, { cwd, encoding: "utf8", maxBuffer: 1 << 26 });
  if (error) throw error;
  if (status !== 0) throw new Error(`${command} ${args.join(" ")} failed:\n${stdout}${stderr}`);
  return stdout;
}

export interface Packed {
  tarball: string;
  /** Bytes of the tarball and of what it unpacks to. */
  size: number;
  unpackedSize: number;
  files: string[];
}

export function pack(out: string): Packed {
  const staging = mkdtempSync(join(tmpdir(), "potosi-client-pack-"));
  try {
    const dist = join(staging, "dist");
    run(process.execPath, [join(ROOT, "node_modules/typescript/bin/tsc"), "-p", "tsconfig.client.json", "--outDir", dist], ROOT);

    const root = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as RootPackage;
    const declared = new Set([...PEERS, ...DEPENDENCIES]);
    for (const file of walk(dist).filter((path) => /\.(js|d\.ts)$/.test(path))) {
      const declaration = file.endsWith(".d.ts");
      const code = rewriteModule(readFileSync(file, "utf8"), (path) => existsSync(resolve(dirname(file), path)), declaration);
      const missing = importedPackages(code).filter((name) => !declared.has(name) && !builtinModules.includes(name));
      if (missing.length > 0) throw new Error(`${nameIn(dist, file)} imports ${missing.join(", ")}, which the package does not declare`);
      writeFileSync(file, code);
    }

    writeFileSync(join(staging, "package.json"), `${JSON.stringify(manifest(root), null, 2)}\n`);
    copyFileSync(join(ROOT, "LICENSE"), join(staging, "LICENSE"));
    writeFileSync(join(staging, "NOTICE"), packageNotice(readFileSync(join(ROOT, "NOTICE"), "utf8")));
    copyFileSync(join(ROOT, "scripts/client-package/README.md"), join(staging, "README.md"));

    mkdirSync(out, { recursive: true });
    const [report] = JSON.parse(run("npm", ["pack", "--json", "--ignore-scripts", "--pack-destination", resolve(out)], staging)) as [
      { filename: string; size: number; unpackedSize: number; files: { path: string }[] },
    ];
    return { tarball: join(resolve(out), report.filename), size: report.size, unpackedSize: report.unpackedSize, files: report.files.map(({ path }) => path) };
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}
