// @vitest-environment node
/** While testnet runs the contracts before docs/release.md, the app may not describe the rules of that release. Before and after, no screen types them: they come from the parameters. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { filesIn } from "../../scripts/lib/paths";
import deployment from "../../deployments/testnet.json";
import { DEFAULT_PARAMS, HOUR, LIVE_PARAMS } from "../../lib/potosi/params";
import { isNextRelease } from "../../lib/potosi/release";
import { TESTNET_DEPLOYMENT } from "../../lib/potosi/soroban/deployment";

const live = !isNextRelease(deployment);

/** Words that only fit the release: its delay, its age limit, its way out and its memory. */
const RELEASE_ONLY = [
  /\b(five|5) days\b|\b(cinco|5) días\b/i,
  /\b(12|twelve|doce) (hours|horas)\b[^."]*\b(readings?|sources?|lecturas?|fuentes?)\b/i,
  /\b(readings?|sources?|lecturas?|fuentes?)\b[^."]*\b(12|twelve|doce) (hours|horas)\b/i,
  /\bexit_price\b|\bexit\(/,
  /\bhighest (official )?(price|value) of (the last )?(30|thirty) days\b/i,
];
const describesTheRelease = (text: string) => RELEASE_ONLY.some((words) => words.test(text));

/** The lines somebody could see: comments are left out. */
function visible(path: string): string[] {
  const code = readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  return code.split("\n").filter((line) => !/^\s*\/\//.test(line));
}

describe("what the app says while the contracts before the release are live", () => {
  it("has the mark of the release in the record and in the app together", () => {
    expect(TESTNET_DEPLOYMENT.marketPrices).toBe(!live);
  });

  it("holds no typed sentence about the rules of the release, in any screen or language: they come from the parameters", () => {
    const files = filesIn(".", ["app/**/*.{ts,tsx}", "lib/i18n/*.ts", "lib/potosi/present.ts"]).filter((path) => !path.includes(".test."));
    expect(files.length).toBeGreaterThan(50);
    const found = files.flatMap((path) => visible(path).filter(describesTheRelease).map((line) => `${path}: ${line.trim()}`));
    expect(found).toEqual([]);
  });

  /** They are the numbers of the errors, and TooEarly is one that the contracts before the release do not have. */
  it("holds one such sentence in the errors, for the answer that only the release gives", () => {
    expect(visible("lib/potosi/errors.ts").filter(describesTheRelease).map((line) => line.trim().split(":")[0])).toEqual(["TooEarly"]);
  });

  it("would find one", () => {
    for (const text of ["Readings count for up to 12 hours.", "las fuentes valen 12 horas", "It takes five days.", "exit(caller)"]) expect(describesTheRelease(text)).toBe(true);
    expect(describesTheRelease("The official price is under 12 hours old.")).toBe(false);
  });

  it("differs from the simulated rules in the age of a reading and in nothing else a screen takes from the defaults", () => {
    expect(LIVE_PARAMS).toEqual({ ...DEFAULT_PARAMS, oracleMaxAgeSecs: live ? 2 * HOUR : DEFAULT_PARAMS.oracleMaxAgeSecs });
  });
});

describe("the desk that sells test bonds", () => {
  const recorded = Object.hasOwn(deployment, "desk");

  it("is in the app exactly while it is in the record", () => {
    expect(TESTNET_DEPLOYMENT.desk !== null).toBe(recorded);
  });

  /** The screens ask this and nothing else: without a desk no screen links to it, and its address leads to the bonds (app/first/buy-screen.test.tsx). */
  it("is what the testnet client says there is", async () => {
    const { testnetBackend } = await import("../../lib/potosi/soroban/backend");
    const { memoryStore } = await import("../../lib/potosi/storage");
    expect(testnetBackend({ storage: memoryStore() }).client(null).sellsBonds).toBe(recorded);
  });
});
