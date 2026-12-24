import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const text = readFileSync("docs/security.md", "utf8");
const cited = [...new Set([...text.matchAll(/`([\w-]+\/src\/[\w/]+\.rs)::(\w+)`/g)].map(([, file, name]) => `${file}::${name}`))];

describe("docs/security.md", () => {
  it("cites tests", () => {
    expect(cited.length).toBeGreaterThan(0);
  });

  it.each(cited)("%s exists", (test) => {
    const [file, name] = test.split("::");
    const path = `contracts/${file}`;
    expect(existsSync(path), path).toBe(true);
    // The attribute, maybe others such as #[ignore], then the function.
    expect(readFileSync(path, "utf8")).toMatch(new RegExp(`#\\[test\\]\\s*(#\\[[^\\n]*\\]\\s*)*fn ${name}\\(`));
  });
});
