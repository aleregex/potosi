/**
 * The logic of `pnpm wasm:hashes`: which hash each contract's Wasm should have,
 * and whether the builds gave it. Nothing here builds anything.
 */

export interface Recorded {
  crate: string;
  /** SHA-256 of the Wasm on testnet. */
  sha256: string;
  /** The file that says so. */
  source: string;
}

export interface Build {
  crate: string;
  /** Commit the source came from, or "this tree". */
  from: string;
  sha256: string;
}

export interface Row extends Build {
  recorded: string;
  source: string;
  matches: boolean;
}

/** In the order scripts/check-contracts.sh builds them. */
export const CRATES = ["bond", "price", "ptsi", "test-oracle", "vault"] as const;

/**
 * Contracts whose Wasm on testnet comes from an earlier commit, by crate
 * (docs/security.md#reproducible-builds). Empty while testnet runs what this
 * tree builds; name the commit of a contract here when its source moves on.
 */
export const DEPLOYED_FROM: Record<string, string> = {
  // The source has the next release of docs/release.md, which is not deployed.
  price: "64e7be6",
  vault: "64e7be6",
};

/** The committed copy of the code testnet runs, saved by `pnpm record:wasm`. */
export const wasmFile = (crate: string) => `deployments/wasm/${crate}.wasm`;

const HASH = /^[0-9a-f]{64}$/;

interface WasmClaim {
  id: string;
  kind: string;
  contractId?: string;
  sha256?: string;
}

/**
 * The recorded hash of every crate. deployments/testnet.json has no hash for the
 * test oracles, so theirs is the one docs/claims.json gives for all of them.
 */
export function recordedHashes(deployment: unknown, claims: unknown): Recorded[] {
  const found = deployment as Record<string, { wasmSha256?: string } | undefined> & {
    testOracles?: { contractId: string }[];
  };
  const wasmClaims = (claims as { claims: WasmClaim[] }).claims.filter((claim) => claim.kind === "wasm");
  return CRATES.map((crate) => {
    if (crate !== "test-oracle") {
      return check({ crate, sha256: found[crate]?.wasmSha256 ?? "", source: "deployments/testnet.json" });
    }
    const hashes = (found.testOracles ?? []).map(
      ({ contractId }) => wasmClaims.find((claim) => claim.contractId === contractId)?.sha256 ?? "",
    );
    if (new Set(hashes).size !== 1) throw new Error("docs/claims.json does not give one hash for every test oracle");
    return check({ crate, sha256: hashes[0], source: "docs/claims.json" });
  });
}

function check(recorded: Recorded): Recorded {
  if (!HASH.test(recorded.sha256)) throw new Error(`no recorded hash for ${recorded.crate} in ${recorded.source}`);
  return recorded;
}

export function compare(builds: Build[], recorded: Recorded[]): Row[] {
  return builds.map((build) => {
    const expected = recorded.find(({ crate }) => crate === build.crate);
    if (!expected) throw new Error(`no recorded hash for ${build.crate}`);
    return {
      ...build,
      recorded: expected.sha256,
      source: expected.source,
      matches: build.sha256 === expected.sha256,
    };
  });
}

/** Crates for which no build gave the hash on testnet. */
export function notReproduced(rows: Row[]): string[] {
  const crates = [...new Set(rows.map(({ crate }) => crate))];
  return crates.filter((crate) => !rows.some((row) => row.crate === crate && row.matches));
}

export function renderRows(rows: Row[]): string {
  return rows
    .map(({ crate, from, sha256, recorded, source, matches }) =>
      [
        `${matches ? "MATCH " : "DIFFER"}  ${crate}, built from ${from}`,
        `        built     ${sha256}`,
        `        recorded  ${recorded}  (${source})`,
      ].join("\n"),
    )
    .join("\n");
}
