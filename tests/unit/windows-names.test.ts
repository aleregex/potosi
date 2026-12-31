// @vitest-environment node
/**
 * Finding 9 of the outside review by dexalien (issue 1): on Windows the names of
 * files came with "\" and the records have them with "/", and a clone had CRLF.
 * There is no Windows here. The listings answer as they do there, and git
 * checks out with the setting that people have there.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { appTestFiles, appTests, measuredFiles } from "../../scripts/lib/app-tests";
import { crateSources, crateTests } from "../../scripts/lib/coverage";
import { crateFiles, hashesOf, sourcesOf, testsOf } from "../../scripts/lib/mutation";
import { filesIn, linkFolder, nameIn, slashed } from "../../scripts/lib/paths";
import { propertyTests } from "../../scripts/lib/readme-pages";

vi.mock("node:fs", async (original) => {
  const real = await original<typeof import("node:fs")>();
  const readFileSync = (path: unknown, ...rest: []) => real.readFileSync((typeof path === "string" ? path.replaceAll("\\", "/") : path) as string, ...rest);
  const globSync = (...asked: Parameters<typeof real.globSync>) => (real.globSync(...asked) as string[]).map((name) => name.replaceAll("/", "\\"));
  // Without the right to make links, which most accounts there lack, only a junction can be made.
  const symlinkSync = (target: string, path: string, type?: string) => {
    if (type !== "junction") throw Object.assign(new Error(`EPERM: operation not permitted, symlink '${target}' -> '${path}'`), { code: "EPERM" });
    real.symlinkSync(target, path, type);
  };
  return { ...real, default: real, readFileSync, globSync, symlinkSync };
});
vi.mock("node:path", async (original) => {
  const real = await original<typeof import("node:path")>();
  return { ...real, default: real, relative: (from: string, to: string) => real.relative(from, to).replaceAll("/", "\\") };
});

const ROOT = resolve(import.meta.dirname, "../..");

describe("names of files on Windows", () => {
  const lists: Array<[string, () => string[], string]> = [
    ["the app's tests", () => appTestFiles(ROOT), "tests/unit/windows-names.test.ts"],
    ["the hashes of the app's tests", () => Object.keys(appTests(ROOT)), "lib/potosi/growth.test.ts"],
    ["the measured files", () => measuredFiles(ROOT), "lib/potosi/growth.ts"],
    ["the sources of a contract", () => crateFiles(ROOT, "vault").sources, "contracts/vault/src/lib.rs"],
    ["the mutated files", () => Object.keys(sourcesOf(ROOT, "price")), "contracts/price/src/lib.rs"],
    ["the tests that mutants run against", () => Object.keys(testsOf(ROOT, "world")), "lib/potosi/__tests__/world.test.ts"],
    ["the covered sources", () => Object.keys(crateSources(ROOT, "bond")), "contracts/bond/src/lib.rs"],
    ["the tests of a covered contract", () => Object.keys(crateTests(ROOT, "vault")), "contracts/vault/src/test/close.rs"],
    ["the property tests", () => propertyTests().map(({ file }) => file), "lib/potosi/exiting.test.ts"],
  ];
  it.each(lists)("have / in %s", (_, list, one) => {
    const names = list();
    expect(names).toContain(one);
    expect(names.filter((name) => name.includes("\\"))).toEqual([]);
  });

  it("are written with / whatever they came with", () => {
    expect(slashed("contracts\\vault\\src\\lib.rs")).toBe("contracts/vault/src/lib.rs");
    expect(slashed("docs/app.md")).toBe("docs/app.md");
    // As tests/unit/mainnet-plan.test.ts names what the plan reads.
    expect(nameIn(ROOT, join(ROOT, "docs", "app.md"))).toBe("docs/app.md");
    expect(nameIn(ROOT, join(ROOT, "scripts", "mainnet", "network.ts"))).toBe("scripts/mainnet/network.ts");
    // Two patterns that find the same file name it once.
    expect(filesIn(ROOT, ["docs/app.md", "docs/ap*.md"])).toEqual(["docs/app.md"]);
  });

  it("does not take the tests of a contract for its sources", () => {
    expect(crateFiles(ROOT, "vault").sources.filter((name) => name.includes("test"))).toEqual([]);
    expect(measuredFiles(ROOT).filter((name) => /\.test\.ts$|__tests__|testing\.ts$/.test(name))).toEqual([]);
  });

  it("gives the hashes under the names of the records, in the same order", () => {
    const names = ["LICENSE", "docs/app.md", "docs/running.md"];
    expect(JSON.stringify(hashesOf(ROOT, ["docs\\running.md", "LICENSE", "docs\\app.md"]))).toBe(JSON.stringify(hashesOf(ROOT, names)));
  });
});

it("a folder is linked in the way that needs no special right on Windows", () => {
  const dir = mkdtempSync(join(tmpdir(), "potosi-link-"));
  try {
    mkdirSync(join(dir, "folder"));
    writeFileSync(join(dir, "folder", "file"), "inside");
    linkFolder(join(dir, "folder"), join(dir, "link"));
    expect(readFileSync(join(dir, "link", "file"), "utf8")).toBe("inside");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("a clone with core.autocrlf=true, as on Windows", () => {
  let dir: string;
  const git = (...args: string[]) => execFileSync("git", ["-c", "core.autocrlf=true", "-c", "core.safecrlf=false", "-c", "user.name=test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: dir, encoding: "utf8" });
  const BYTES = Buffer.from([0x52, 0x49, 0x46, 0x46, 0x0d, 0x0a, 0x0a, 0x0d]);
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "potosi-lines-"));
    execFileSync("git", ["init", "--quiet"], { cwd: dir });
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("keeps LF in the text, also in what was written with CRLF, and touches no picture, font or Wasm", () => {
    writeFileSync(join(dir, ".gitattributes"), readFileSync(join(ROOT, ".gitattributes")));
    const text = ["a.ts", "b.json", "c.md", "d.sh", "e.svg"];
    const binary = ["a.webp", "b.png", "c.gif", "d.ico", "e.woff2", "f.wasm"];
    for (const [index, name] of text.entries()) writeFileSync(join(dir, name), index % 2 === 0 ? "one\ntwo\n" : "one\r\ntwo\r\n");
    // Without a zero byte git could take them for text.
    for (const name of binary) writeFileSync(join(dir, name), BYTES);
    git("add", "-A");
    git("commit", "--quiet", "-m", "x");
    for (const name of [...text, ...binary]) rmSync(join(dir, name));
    git("checkout", "--", ".");
    for (const name of text) expect([name, readFileSync(join(dir, name), "utf8")]).toEqual([name, "one\ntwo\n"]);
    for (const name of binary) expect([name, readFileSync(join(dir, name)).equals(BYTES)]).toEqual([name, true]);
  });
});
