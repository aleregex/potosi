import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_PARAMS } from "../../lib/potosi/params";
import { nameIn } from "../../scripts/lib/paths";
import { mainnetFee, mainnetRent, rateRisesAt, rent, rentPerKb, type RentRules } from "../../scripts/mainnet/rent";
import { ONE, PRICE_PARAMS, refuseToSend, STEPS, VAULT_CONFIG } from "../../scripts/mainnet/steps";

const ROOT = resolve(__dirname, "../..");
const PLAN = join(ROOT, "scripts/mainnet/plan.ts");

/** A file and every file of ours it imports, directly or not. */
function sources(file: string, found = new Map<string, string>()): Map<string, string> {
  if (found.has(file)) return found;
  const text = readFileSync(file, "utf8");
  found.set(file, text);
  for (const [, path] of text.matchAll(/(?:from|import)\s*\(?\s*"(\.[^"]+)"/g)) {
    sources(resolve(dirname(file), path.endsWith(".ts") ? path : `${path}.ts`), found);
  }
  return found;
}

const FORBIDDEN = [
  /sendTransaction|submitTransaction|submitAsync/i,
  /Keypair|fromSecret|fromRawEd25519Seed/,
  // Math.sign(), the sign of a number, is not a signature.
  /(?<!Math\.)\bsign\w*\s*\(/i,
  /authorizeEntry|basicNodeSigner|contract\.Client|AssembledTransaction/,
  /child_process|\bspawn|\bexec(File)?(Sync)?\s*\(\s*["'`]/,
  /method:\s*["'`]POST/i,
  // A module chosen while running could not be read here.
  /\bimport\s*\(|\brequire\s*\(|createRequire/,
];

describe("the mainnet plan cannot sign or send", () => {
  const files = sources(PLAN);

  it("reads its own files, and not the rehearsal", () => {
    const names = [...files.keys()].map((file) => nameIn(ROOT, file)).sort();
    expect(names).toContain("scripts/mainnet/network.ts");
    expect(names).toContain("scripts/lib/accrual-source.ts");
    expect(names).not.toContain("scripts/mainnet/rehearse.ts");
  });

  it("has nothing that signs, submits, loads a secret or runs a program", () => {
    for (const [file, text] of files) {
      for (const pattern of FORBIDDEN) expect(text, `${file} matches ${pattern}`).not.toMatch(pattern);
    }
  });

  it("only imports the network library and Node's own readers", () => {
    const packages = [...files.values()].flatMap((text) =>
      [...text.matchAll(/from "([^."][^"]*)"/g)].map(([, name]) => name),
    );
    expect(new Set(packages)).toEqual(
      new Set(["@stellar/stellar-sdk", "node:crypto", "node:fs", "node:util", "node:zlib"]),
    );
  });

  it("the patterns do find what they are for", () => {
    const caught = ["server.sendTransaction(tx)", "Keypair.fromSecret(x)", "tx.sign(key)", 'from "node:child_process"'];
    for (const line of caught) expect(FORBIDDEN.some((pattern) => pattern.test(line)), line).toBe(true);
  });

  it("refuses every flag that asks for it, and any secret key, without repeating the key", () => {
    for (const flag of ["--send", "--send=yes", "-send", "--sign", "--sign-with-key", "--submit", "--secret", "--key"]) {
      expect(() => refuseToSend([flag]), flag).toThrow("is refused");
    }
    const secret = `S${"A".repeat(55)}`;
    expect(() => refuseToSend(["--admin", secret])).toThrow("holds a secret key");
    expect(() => refuseToSend([`--admin=${secret}`])).not.toThrow(secret);
    expect(() => refuseToSend(["--admin", `G${"A".repeat(55)}`, "--check", "flags"])).not.toThrow();
  });
});

describe("the mainnet run", () => {
  it("keeps the usual price rules, except how old a reading may be", () => {
    const limits: Record<string, unknown> = { ...PRICE_PARAMS };
    expect(limits.oracle_max_age_secs).toBe(13 * 3600);
    expect(limits.min_oracles).toBe(DEFAULT_PARAMS.minOracles);
    expect(limits.max_deviation_bps).toBe(DEFAULT_PARAMS.maxDeviationBps);
    expect(BigInt(PRICE_PARAMS.accrual_rate_per_day)).toBe(DEFAULT_PARAMS.accrualRatePerDay);
  });

  it("caps an account below the total, and both at tens of dollars", () => {
    const [account, total] = [BigInt(VAULT_CONFIG.account_cap), BigInt(VAULT_CONFIG.total_cap)];
    expect(account).toBeGreaterThan(0n);
    expect(account).toBeLessThanOrEqual(total);
    expect(total).toBeLessThanOrEqual(60n * ONE);
  });

  it("was rehearsed step by step", () => {
    const record = JSON.parse(readFileSync(join(ROOT, "docs/evidence/mainnet-rehearsal.json"), "utf8"));
    const contracts = STEPS.filter(({ kind }) => kind === "contract").map(({ id }) => id);
    expect(Object.keys(record.steps)).toEqual(contracts);
    expect(Object.keys(record.wasm)).toEqual(["price", "ptsi", "vault"]);
  });
});

describe("the price of storage", () => {
  // Mainnet's settings on 24 December 2026.
  const cost = {
    feeWriteLedgerEntry: 1250n,
    sorobanStateTargetSizeBytes: 3_000_000_000n,
    rentFee1KbSorobanStateSizeLow: -17_000n,
    rentFee1KbSorobanStateSizeHigh: 10_000n,
    sorobanStateRentFeeGrowthFactor: 5000,
  };
  const rules: RentRules = { perKb: 1000n, divisor: 1215n, minPersistentTtl: 2_073_600, ttlWrite: 1271n };

  it("stays at its floor until the network holds 2 GB", () => {
    expect(rentPerKb(cost, 1_720_000_000n)).toBe(1000n);
    expect(rateRisesAt(cost)).toBe(2_000_000_000n);
    expect(rentPerKb(cost, 2_500_000_000n)).toBe(5500n);
    expect(rentPerKb(cost, 3_000_000_000n)).toBe(10_000n);
  });

  it("gives what testnet charged for real transactions", () => {
    // Testnet 169dc6aa… created 224 bytes for 518,401 ledgers and charged 94,605.
    expect(rent(224, 518_401, rules) + rules.ttlWrite).toBe(94_605n);
    // Testnet 6c44217c… created 136 bytes and charged 57,938.
    expect(rent(136, 518_401, rules) + rules.ttlWrite).toBe(57_938n);
  });

  it("swaps testnet's rent for mainnet's, and pays for growth but not for time already paid", () => {
    const created = { created: true, bytesBefore: 0, bytesAfter: 224, ledgersLeft: 518_401 };
    const grown = { created: false, bytesBefore: 100, bytesAfter: 110, ledgersLeft: 518_401 };
    const touched = { created: false, bytesBefore: 100, bytesAfter: 100, ledgersLeft: 518_401 };
    expect(mainnetRent([created], rules)).toBe(rent(224, 2_073_600, rules) + 1271n);
    expect(mainnetRent([grown], rules)).toBe(rent(10, 2_073_600, rules));
    expect(mainnetRent([touched], rules)).toBe(0n);
    const measured = { feeCharged: "101958", rentCharged: "94605", entries: [created] };
    expect(mainnetFee(measured, rules)).toBe(7353n + rent(224, 2_073_600, rules) + 1271n);
  });
});
