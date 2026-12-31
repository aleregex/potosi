// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ENTRIES, importedPackages, manifest, PACKAGE_NAME, packageNotice, rewriteModule } from "../../scripts/lib/client-package";

const ROOT = resolve(import.meta.dirname, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const root = JSON.parse(read("package.json"));

describe("the client package", () => {
  it("has a source for every entry", () => {
    for (const source of Object.values(ENTRIES)) expect(existsSync(join(ROOT, `lib/potosi/${source}.ts`))).toBe(true);
  });

  it("takes its versions from the repository's package.json", () => {
    expect(manifest(root)).toMatchObject({
      name: PACKAGE_NAME,
      license: "Apache-2.0",
      type: "module",
      files: ["dist", "NOTICE"],
      peerDependencies: { "@stellar/stellar-sdk": root.dependencies["@stellar/stellar-sdk"] },
      dependencies: { "@stellar/varial-sdk": root.dependencies["@stellar/varial-sdk"], "smart-account-kit": root.dependencies["smart-account-kit"] },
    });
  });

  it("gives relative imports the extensions Node needs", () => {
    const there = new Set(["./a.js", "./dir/index.js", "../d.json", "./e.js"]);
    const exists = (path: string) => there.has(path);
    const source = `import { a } from "./a";\nexport * from './dir';\nimport d from "../d.json";\nconst e = await import("./e.ts");\n`;
    expect(rewriteModule(source, exists, false)).toBe(`import { a } from "./a.js";\nexport * from './dir/index.js';\nimport d from "../d.json" with { type: "json" };\nconst e = await import("./e.js");\n`);
    expect(() => rewriteModule(`import x from "./gone";`, exists, false)).toThrow("no file for ./gone");
  });

  it("lets a bundler without `process` load it", () => {
    expect(rewriteModule("const url = process.env.NEXT_PUBLIC_X;", () => true, false)).toBe(`const url = (typeof process === "undefined" ? undefined : process.env.NEXT_PUBLIC_X);`);
  });

  it("knows which packages a module imports", () => {
    expect(importedPackages(`/* import x from "no" */\nimport a from "@s/p/sub";\nawait import("q");\nimport r from "./r";`)).toEqual(["@s/p", "q"]);
  });

  it("leaves out of the NOTICE the fonts it does not hold", () => {
    const notice = packageNotice(read("NOTICE"));
    expect(notice).toContain("Apache License");
    expect(notice).not.toContain("fonts");
  });
});
