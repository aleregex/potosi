import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const text = readFileSync("docs/security.md", "utf8");
const cited = [...new Set([...text.matchAll(/`([\w-]+\/src\/[\w/]+\.rs)::(\w+)`/g)].map(([, file, name]) => `${file}::${name}`))];

describe("docs/security.md", () => {
  it("cites tests", () => {
    expect(cited.length).toBeGreaterThan(0);
  });

  /** Finding 10 of the outside review by dexalien (issue 1). */
  it("says of the emergency exit what the app has", () => {
    const [part] = /^### S-17$[\s\S]*?(?=^### )/m.exec(text)!;
    expect(readFileSync("app/first/account-sheet.tsx", "utf8")).toContain('"/exit": { name: "exit", body: <ExitSheet /> }');
    expect(part).not.toMatch(/no button/i);
    expect(part).toContain("app/first/exit-sheet.tsx");
  });

  it.each(cited)("%s exists", (test) => {
    const [file, name] = test.split("::");
    const path = `contracts/${file}`;
    expect(existsSync(path), path).toBe(true);
    // The attribute, maybe others such as #[ignore], then the function.
    expect(readFileSync(path, "utf8")).toMatch(new RegExp(`#\\[test\\]\\s*(#\\[[^\\n]*\\]\\s*)*fn ${name}\\(`));
  });
});
