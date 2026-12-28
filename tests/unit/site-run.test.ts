// @vitest-environment node
import { describe, expect, it } from "vitest";
import { oneTapsIn, optionsOf, runOf, siteOf, siteRun, sourceAge } from "../../scripts/lib/site-run";

const printed = (path: string) => `  ✓  1 [desktop] › tests/e2e/one-tap.spec.ts:40:5 › es\none tap ${path}: 31.4 s (account 5.2, bonds 9.8, given back 24.0, refused 31.4); first answer in 42 ms\n`;
const ALL = ["es desktop", "en desktop", "es phone", "en phone"].map(printed).join("");
const at = new Date("2026-01-31T19:00:00Z");

describe("a run against a deployed site", () => {
  it("takes only the https address of a site", () => {
    expect(siteOf("https://a.example/")).toBe("https://a.example");
    for (const wrong of ["http://a.example", "http://localhost:3000", "a.example", "https://a.example/en", "https://a.example?x=1", "https://u:p@a.example"]) {
      expect(() => siteOf(wrong), wrong).toThrow("not the https address");
    }
  });

  it("needs the site and when the local processes stopped", () => {
    const given = { site: "https://a.example", "local-processes-stopped-at": "2026-01-31T15:30:00-03:00" };
    expect(optionsOf(given, at)).toEqual({ site: "https://a.example", localProcessesStoppedAt: "2026-01-31T15:30:00-03:00", times: 1 });
    expect(optionsOf({ ...given, times: "3" }, at).times).toBe(3);
    expect(() => optionsOf({ site: given.site }, at)).toThrow("usage:");
    expect(() => optionsOf({ ...given, times: "0" }, at)).toThrow("--times");
    expect(() => optionsOf({ ...given, "local-processes-stopped-at": "2026-01-31T15:30:00" }, at)).toThrow("with its zone");
    expect(() => optionsOf({ ...given, "local-processes-stopped-at": "2026-02-01T00:00:00Z" }, at)).toThrow("in the future");
  });

  it("reads the times that the spec prints", () => {
    expect(oneTapsIn(ALL)).toHaveLength(4);
    expect(oneTapsIn(ALL)[2]).toEqual({
      locale: "es",
      width: "phone",
      seconds: 31.4,
      marks: { account: 5.2, bonds: 9.8, "given back": 24, refused: 31.4 },
      firstAnswerMs: 42,
    });
    expect(oneTapsIn("1 failed")).toEqual([]);
  });

  it("passes only when the tests did and all four times are there", () => {
    expect(runOf(0, ALL, at, at).result).toBe("passed");
    expect(runOf(1, ALL, at, at).result).toBe("failed");
    expect(runOf(null, ALL, at, at).result).toBe("failed");
    expect(runOf(0, printed("es desktop").repeat(4), at, at).result).toBe("failed");
  });

  it("is recorded with the sources before and after, and no commit", () => {
    const source = { standsFor: "Reflector", contractId: "C1" };
    const before = { readAt: at.toISOString(), sources: [sourceAge(source, at.getTime() / 1000 - 7_200, at.getTime() / 1000)] };
    expect(before.sources[0]).toEqual({ ...source, readingAt: "2026-01-31T17:00:00.000Z", ageSecs: 7_200 });
    expect(sourceAge(source, null, 1)).toEqual({ ...source, readingAt: null, ageSecs: null });
    const options = { site: "https://a.example", localProcessesStoppedAt: "2026-01-31T18:00:00Z", times: 1 };
    const record = siteRun(options, before, [runOf(0, ALL, at, at)], { error: "no answer" }, at, at);
    expect(Object.keys(record)).toEqual(["site", "startedAt", "endedAt", "localProcessesStoppedAt", "sourcesBefore", "runs", "sourcesAfter"]);
    expect(record).toMatchObject({ site: options.site, localProcessesStoppedAt: options.localProcessesStoppedAt, sourcesBefore: before, sourcesAfter: { error: "no answer" } });
  });
});
