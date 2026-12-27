import { readFileSync } from "node:fs";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SpendWithoutSelling } from "@/examples/spend-without-selling";
import { DEFAULT_PARAMS, MockClient } from "@/lib/potosi";
import { earned } from "../../scripts/lib/market-earnings";
import type { MarketAssets } from "../../scripts/lib/market-assets";
import type { Quote } from "../../scripts/lib/market-page";
import { TEST_ACCOUNT, units, worldFor } from "../render";

const read = (path: string) => readFileSync(path, "utf8");
const page = read("docs/market.md");
const recorded = JSON.parse(read("docs/evidence/market-assets.json")) as MarketAssets;
const { quotes } = JSON.parse(read("docs/evidence/market-sources.json")) as { quotes: Quote[] };

describe("what it earns", () => {
  it("uses the fees that the vault charges", () => {
    const { sellFeeBps, redeemFeeBps } = recorded.fees;
    expect({ sellFeeBps, redeemFeeBps }).toEqual({
      sellFeeBps: DEFAULT_PARAMS.sellFeeBps,
      redeemFeeBps: DEFAULT_PARAMS.redeemFeeBps,
    });
    const deployed = JSON.parse(read("deployments/testnet.json")) as { vault: { contractId: string } };
    expect(recorded.fees.vault).toBe(deployed.vault.contractId);
  });

  it("is nothing for a loan that is only opened and repaid", () => {
    expect(earned(1_000_000, 0, recorded.fees).total).toBe(0);
  });

  it("is the sum of both fees on what was borrowed, per turn", () => {
    const fees = { sellFeeBps: 20, redeemFeeBps: 10 };
    expect(earned(1_000_000, 1, fees)).toEqual({ borrowed: 800_000, sell: 1_600, redeem: 800, total: 2_400 });
    expect(earned(1_000_000, 4, fees).total).toBe(9_600);
  });
});

describe("the wallet's button", () => {
  const source = read("examples/spend-without-selling.tsx");

  it("is at most 20 lines, and the page shows all of it", () => {
    expect(source.trimEnd().split("\n").length).toBeLessThanOrEqual(20);
    expect(page).toContain(`\`\`\`tsx\n${source}\`\`\``);
  });

  it("locks the bonds and pays with new dollars", async () => {
    const world = worldFor("empty");
    const client = new MockClient(world, TEST_ACCOUNT);
    render(<SpendWithoutSelling client={client} to="shop" bonds={units(10)} dollars={units(5)} />);
    fireEvent.click(screen.getByRole("button", { name: "Spend without selling" }));
    expect(await screen.findByText(/^Paid: sim-/)).toBeDefined();
    expect(await client.position(TEST_ACCOUNT)).toMatchObject({ collateral: units(10), debt: units(5) });
    expect((await client.balances("shop")).ptsi).toBe(units(5));
  });
});

describe("quotes", () => {
  it("has a public page for each, the day it was read and the day its own words give", () => {
    for (const quote of quotes) {
      expect(quote.url).toMatch(/^https:\/\//);
      expect(quote.figuresOf <= quote.readOn).toBe(true);
      // "October 16, 2026", as the page writes it: the day is not ours to choose.
      const day = new Date(quote.figuresOf).toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
      expect(quote.dated).toContain(day);
    }
  });

  it("quotes only sentences that are stored", () => {
    const stored = [...quotes.map((quote) => quote.text), recorded.ringThree.text];
    // Titles stand in the text of a link and are not sentences of a page.
    const titles = quotes.map((quote) => quote.title);
    const prose = (text: string) => text.replace(/```[\s\S]*?```/g, "");
    const quoted = [page, read("docs/several-bonds.md")]
      .flatMap((text) => [...prose(text).matchAll(/"([^"]+)"/g)])
      .map((match) => match[1]);
    expect(quoted.length).toBeGreaterThan(stored.length);
    expect(quoted.filter((text) => !stored.includes(text) && !titles.includes(text))).toEqual([]);
    for (const text of stored) expect(quoted).toContain(text);
  });
});
