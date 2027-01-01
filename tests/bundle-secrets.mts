/**
 * Fails if the built app contains something shaped like a secret key of Stellar or of Pollar.
 * `pnpm build` runs it on `.next`. Only file names are printed, never the text.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Bounded, as in scripts/secret-scan.sh: a longer key, such as an `M…` address, can contain the pattern. */
const SECRET_KEY = /(^|[^A-Z0-9])S[A-Z2-7]{55}($|[^A-Z0-9])/;
/** A secret key of Pollar's. Only its publishable ones, `pub_…`, are for the browser. */
const POLLAR_SECRET = /sec_(mainnet|testnet)_[A-Za-z0-9]{16}/;
/** Build caches and the dev server's output: none of it is served. */
const SKIPPED = new Set(["cache", "dev"]);

/** The files under `directory` that contain a secret key pattern. */
export function filesWithSecrets(directory: string): { scanned: number; found: string[] } {
  let scanned = 0;
  const found: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (SKIPPED.has(entry.name)) continue;
      const inside = filesWithSecrets(path);
      scanned += inside.scanned;
      found.push(...inside.found);
    } else if (entry.isFile()) {
      scanned += 1;
      const text = readFileSync(path, "latin1");
      if (SECRET_KEY.test(text) || POLLAR_SECRET.test(text)) found.push(path);
    }
  }
  return { scanned, found };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { scanned, found } = filesWithSecrets(resolve(process.argv[2] ?? ".next"));
  if (found.length > 0 || scanned === 0) {
    console.error(scanned === 0 ? "bundle secret check: nothing to scan" : `bundle secret check: possible secret key in\n${found.join("\n")}`);
    process.exit(1);
  }
  console.log(`bundle secret check: ${scanned} built files, no secret keys`);
}
