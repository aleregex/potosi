// @vitest-environment node
import { describe, expect, it } from "vitest";
import { builtFigures, type Built } from "../../scripts/lib/built";
import { collect, read } from "../../scripts/lib/readme-pages";

const suite = { mutants: 12, unviable: 2, caught: 9 };
const built = {
  deployed: { bond: {}, price: {}, ptsi: {}, vault: {}, testOracles: [{}, {}, {}] },
  compiled: 5,
  screens: { first: 9, advanced: 4 },
  judgeChecks: 10,
  properties: 16,
  mutation: { price: suite, vault: suite, pricing: suite },
  coverage: { app: { totals: { lines: { total: 4, covered: 3 } } } },
  rehearsal: "Rehearsal of the mainnet run on Stellar testnet, 2026-12-27T04:20:06.515Z\n1. deploy\n   tx a\n2. leave\n\nEvery step gave the expected result, with a bond.\n",
  attacks: [{ status: "rejected" }, { status: "rejected" }],
} as unknown as Built;

describe("what is here, in numbers", () => {
  it("is counted from the records", () => {
    expect(builtFigures(built)).toMatchObject({ "built-contracts": "4", "built-price-sources": "3", "mutants-vault": "9 of 10", "coverage-app": "75.0%", "mainnet-steps": "2", "mainnet-rehearsed": "27 December 2026", "attacks-recorded": "2" });
  });

  it("is refused when a record does not show what the page says", () => {
    expect(() => builtFigures({ ...built, attacks: [{ status: "accepted" }] })).toThrow("not rejected");
    expect(() => builtFigures({ ...built, rehearsal: "1. deploy\n" })).toThrow("did not end well");
    expect(() => builtFigures({ ...built, deployed: { ...built.deployed, vault: undefined } })).toThrow("lacks a contract");
  });

  it("agrees with the pages of the app and the checks of pnpm judge", () => {
    const figures = collect();
    // docs/app.md calls them the thirteen screens.
    expect(figures["built-screens"]).toBe("13");
    const offline = /const OFFLINE: Check\[\] = \[\n([\s\S]*?)\n\];/.exec(read("scripts/lib/judge-checks.ts"))![1];
    expect(figures["judge-checks"]).toBe(String(offline.match(/^ {2}\{ id: /gm)!.length));
  });
});
