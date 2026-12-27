// @vitest-environment node
import { describe, expect, it } from "vitest";
import { reasonOf } from "../../scripts/lib/reason";

describe("reasonOf", () => {
  it("reads the plain object the Stellar SDK throws", () => {
    expect(reasonOf({ code: -32_603, message: "request timed out" })).toBe("request timed out (code -32603)");
    expect(reasonOf({ status: 503 })).toBe('{"status":503}');
  });

  it("follows what caused an error", () => {
    expect(reasonOf(new Error("fetch failed", { cause: new Error("ECONNRESET") }))).toBe("fetch failed: ECONNRESET");
  });

  it("never says [object Object]", () => {
    for (const thrown of [{}, { a: 1 }, null, undefined, "x", 7, new Error("")]) expect(reasonOf(thrown)).not.toContain("[object");
  });
});
