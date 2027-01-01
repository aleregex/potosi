// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MAINNET_PATH, mainnetPathFigures, type PathStep } from "../../scripts/lib/mainnet-path";
import { read } from "../../scripts/lib/readme-pages";

const { steps } = JSON.parse(read(MAINNET_PATH)) as { steps: PathStep[] };
const without = (words: string) => steps.filter(({ what }) => !what.includes(words));
const url = (hash: string) => `https://stellar.expert/explorer/public/tx/${hash}`;

describe("the path of one wallet on mainnet", () => {
  const figures = mainnetPathFigures({ steps });

  it("gives its day, its seconds from the purchase to the swap, and what the swap cost", () => {
    expect(figures).toMatchObject({ "path-date": "1 January 2027 (UTC)", "path-seconds": "110", "path-swap-cost": "2.38%", "path-failed": "0.6 USDC" });
  });

  it("gives what was borrowed, the hours until it was paid back, and what selling and buying back the same PTSI cost", () => {
    expect(figures).toMatchObject({ "path-borrowed": "0.64", "path-hours": "12", "path-round-trip": "0.8%" });
    const repaid = steps.find(({ what }) => what.startsWith("paid back"))!;
    expect(repaid.what).toContain(` ${figures["path-borrowed"]} PTSI`);
  });

  it("links the cash-in by QR, the steps of the loan and the cash-out that completed, not the one that failed", () => {
    const completed = steps.find(({ order }) => order === "cmyci7q5j03te0ilhdclkvcmz")!;
    expect(figures["path-link-in"]).toBe(url(steps[0].tx));
    expect(figures["path-link-out"]).toBe(url(completed.tx));
    expect(figures["path-link-failed"]).toBe(url(steps.find(({ what }) => what.endsWith("Not completed"))!.tx));
    for (const [name, word] of [["buy", "bought"], ["lock", "locked"], ["mint", "borrowed"], ["repay", "paid back"], ["unlock", "unlocked"]]) expect(figures[`path-link-${name}`]).toBe(url(steps.find(({ what }) => what.startsWith(word))!.tx));
  });

  it("has one row for each of the nine steps, in the order of the clock, and says what the cash-out was paid from", () => {
    const rows = figures["path-steps"].split("\n").slice(2);
    expect(rows.map((row) => row.slice(2, 10))).toEqual(["02:52:46", "03:36:31", "03:37:41", "03:38:01", "03:38:21", "04:40:31", "15:46:20", "15:46:40", "15:47:10"]);
    expect(rows[5]).toContain("beside USDC bought with bolivianos");
    for (const row of rows) expect(row).toMatch(/\]\(https:\/\/stellar\.expert\/explorer\/public\/tx\/[0-9a-f]{64}\) \|$/);
  });

  it.each([
    ["a step is missing", without("borrowed"), "no step"],
    ["the loan was not paid back", without("paid back"), "no step"],
    ["no cash-out completed", without("order completed"), "no step"],
    ["a step has no transaction", steps.map((one) => (one.what.startsWith("locked") ? { ...one, tx: "" } : one)), "no transaction"],
    ["the steps are out of order", steps.map((one) => (one.what.startsWith("locked") ? { ...one, at: "2027-01-01T05:00:00Z" } : one)), "not in order"],
    ["it took two days", steps.map((one) => (one.what.startsWith("unlocked") ? { ...one, at: "2027-01-02T04:40:31Z" } : one)), "more than one day"],
  ])("is refused when %s", (_, changed, reason) => expect(() => mainnetPathFigures({ steps: changed })).toThrow(reason));
});
