// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { addBuilder, builderProblems, importsPackage, inspect, namesPackage, recheckBuilders, urlProblem, usage, type Builder, type Inspect } from "../../scripts/lib/builders";
import { NoAnswer } from "../../scripts/lib/claims";

const OWN = "https://github.com/aleregex/potosi";
const NAME = "@aleregex/potosi-client";
const manifest = JSON.stringify({ dependencies: { [NAME]: "^0.1.0" } });
const code = `import { mockBackend } from "${NAME}";\n`;
const candidate = { name: "A fixture", repository: "https://github.com/somebody/thing", date: "2027-01-02", built: "not stated", relation: "not stated" };
const HEAD = "a".repeat(40);

/** A repository that is not there: its files by commit. */
const fake =
  (commits: Record<string, Record<string, string>>, head = HEAD): Inspect =>
  (_url, look) =>
    look({ head, tree: (commit) => ({ files: Object.keys(commits[commit]), read: (path) => commits[commit][path] }) });
const uses = { "package.json": manifest, "src/app.ts": code };

describe("the address", () => {
  it("is https, of a repository, and not the owner's", () => {
    expect(urlProblem(candidate.repository, OWN)).toBeNull();
    for (const url of ["git@github.com:a/b.git", "http://github.com/a/b", "file:///tmp/a/b", "https://user:secret@github.com/a/b", "https://github.com/a"]) {
      expect(urlProblem(url, OWN)).not.toBeNull();
    }
    for (const url of [OWN, "https://github.com/AleRegex/another", "https://gitlab.com/aleregex/thing"]) expect(urlProblem(url, OWN)).toContain("who owns");
  });
});

describe("the use of the package", () => {
  it("is an import by name, not a mention", () => {
    for (const source of [code, `const a = require('${NAME}/testnet')`, `await import("${NAME}/testnet")`, `import "${NAME}"`]) expect(importsPackage(source)).toBe(true);
    for (const source of [`// ${code}`, `/* ${code} */`, `const name = "${NAME}";`, `import a from "${NAME}-other";`]) expect(importsPackage(source)).toBe(false);
  });

  it("is also a dependency", () => {
    expect(namesPackage(manifest)).toBe(true);
    expect(namesPackage(JSON.stringify({ name: NAME }))).toBe(false);
    expect(namesPackage("not json")).toBe(false);
  });

  it("is looked for in their own files", () => {
    const tree = (files: Record<string, string>) => ({ files: Object.keys(files), read: (path: string) => files[path] });
    expect(usage(tree(uses))).toEqual({ manifest: "package.json", file: "src/app.ts" });
    expect(() => usage(tree({ "package.json": manifest, "node_modules/x/a.js": code, "README.md": code }))).toThrow("no source file imports");
    expect(() => usage(tree({ "package.json": "{}", "src/app.ts": code }))).toThrow("no package.json lists");
  });
});

describe("the list", () => {
  it("takes a repository once, with what was found", () => {
    const list = addBuilder(candidate, [], OWN, fake({ [HEAD]: uses }));
    expect(list).toEqual([{ ...candidate, commit: HEAD, manifest: "package.json", file: "src/app.ts" }]);
    expect(builderProblems(list, OWN)).toEqual([]);
    expect(() => addBuilder({ ...candidate, repository: `${candidate.repository}.git` }, list, OWN, fake({ [HEAD]: uses }))).toThrow("already recorded");
    expect(() => addBuilder({ ...candidate, repository: OWN }, [], OWN, fake({ [HEAD]: uses }))).toThrow("who owns");
  });

  it("says what is wrong with a file written by hand", () => {
    expect(builderProblems([], OWN)).toEqual([]);
    expect(builderProblems({}, OWN)[0]).toContain("is not a list");
    expect(builderProblems([{ name: "x" }], OWN)[0]).toContain("lacks repository");
  });

  it("is checked again at the recorded commit and today", () => {
    const entry: Builder = { ...candidate, commit: HEAD, manifest: "package.json", file: "src/app.ts" };
    const later = "b".repeat(40);
    expect(recheckBuilders([entry], fake({ [HEAD]: uses }))).toEqual({ problems: [], unread: [] });
    expect(recheckBuilders([entry], fake({ [HEAD]: uses, [later]: { "package.json": "{}" } }, later)).problems[0]).toContain("no package.json lists");
    const silent: Inspect = () => {
      throw new NoAnswer("Could not resolve host");
    };
    expect(recheckBuilders([entry], silent)).toEqual({ problems: [], unread: ["A fixture: Could not resolve host"] });
  });

  it("is read with git from a repository, without a checkout", () => {
    const origin = mkdtempSync(join(tmpdir(), "potosi-builder-test-"));
    try {
      for (const [path, text] of Object.entries(uses)) {
        mkdirSync(dirname(join(origin, path)), { recursive: true });
        writeFileSync(join(origin, path), text);
      }
      const git = (...args: string[]) => execFileSync("git", ["-C", origin, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], { stdio: "ignore" });
      git("init", "--quiet");
      git("add", ".");
      git("commit", "--quiet", "-m", "one");
      expect(inspect(`file://${origin}`, ({ head, tree }) => usage(tree(head)))).toEqual({ manifest: "package.json", file: "src/app.ts" });
      expect(() => inspect(`file://${origin}/none`, () => null)).toThrow("cannot be read without signing in");
    } finally {
      rmSync(origin, { recursive: true, force: true });
    }
  });
});
