// @vitest-environment node
import { describe, expect, it } from "vitest";
import { PEG_RUN, pegRunFigures } from "../../scripts/lib/peg-run";
import { read } from "../../scripts/lib/readme-pages";

const hash = (digit: string) => digit.repeat(64);
const run = [
  "$ pnpm markets:demo    # Stellar testnet, 31 December 2026",
  "",
  "  seller: swap 13.0286056 PTSI for USDC",
  `    tx ${hash("a")}`,
  "  after the sale: 513.0405403 PTSI, 487.3396854 USDC, price 0.9499048, deviation -501 bps",
  "  arbitrageur: swap 11.7201895 USDC for PTSI",
  `    tx ${hash("b")}`,
  "  arbitrageur: redeem 12.0132197 PTSI for bonds",
  `    tx ${hash("c")}`,
  "  after the arbitrage: 501.0273206 PTSI, 499.0598749 USDC, price 0.9960731, deviation -40 bps",
  "",
  "Every expectation held.",
  "",
].join("\n");

describe("the figures of the kept run of markets:demo", () => {
  it("are its day, its three transactions in order and the pool price after the sale and after the purchase", () => {
    const figures = pegRunFigures(run);
    expect(figures["peg-date"]).toBe("31 December 2026");
    expect(figures["peg-steps"]).toBe(
      `[a sale left PTSI at 0.950 dollars in the pool](https://stellar.expert/explorer/testnet/tx/${hash("a")}), ` +
        `[another account bought it there](https://stellar.expert/explorer/testnet/tx/${hash("b")}) and ` +
        `[exchanged it at the vault for bonds](https://stellar.expert/explorer/testnet/tx/${hash("c")}), and the pool was back at 0.996`,
    );
  });

  it.each([
    ["a run that failed", run.replace("Every expectation held.", "markets:demo: unexpected result"), "every expectation held"],
    ["a run without its day", run.replace("# Stellar testnet, 31 December 2026", ""), "its day"],
    ["a run without the purchase", run.replace("arbitrageur: swap", "arbitrageur: quote"), "no transaction"],
    ["a step without its transaction", run.replace(`tx ${hash("c")}`, "tx pending"), "no transaction"],
    ["a run without the price after the sale", run.replace("after the sale:", "then:"), "no pool price after the sale"],
  ])("are refused for %s", (_, text, reason) => expect(() => pegRunFigures(text)).toThrow(reason));

  it("can be read from the run that is kept, which is on the pool of today", () => {
    const kept = read(PEG_RUN);
    const { markets } = JSON.parse(read("deployments/testnet.json")) as { markets: { soroswap: { pair: string } } };
    expect(kept).toContain(`pool ${markets.soroswap.pair}`);
    expect(pegRunFigures(kept)["peg-steps"]).toMatch(/^\[a sale left PTSI at \d\.\d{3} dollars in the pool\]/);
  });
});
