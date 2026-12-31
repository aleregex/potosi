import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  assetDrift,
  ASSETS,
  decimal,
  dollarsOf,
  judge,
  lendable,
  LENDING,
  pageNames,
  parseAllNetworks,
  parsePageValue,
  parseStellarRow,
  plain,
  ringsDrift,
  ringTwoTotals,
  UNCONFIRMED,
  VAULT_CALLS,
  type MarketAssets,
  type MeasuredAsset,
} from "../../scripts/lib/market-assets";
import type { MarketFigures } from "../../scripts/lib/market";

const json = <T,>(path: string) => JSON.parse(readFileSync(path, "utf8")) as T;
const recorded = json<MarketAssets>("docs/evidence/market-assets.json");

/** A made-up asset: no real token has these names or amounts. */
const made = (code: string, dollars: number, terms: Parameters<typeof judge>[0], wraps: string | null = null): MeasuredAsset => ({
  code,
  name: `Made-up ${code}`,
  company: "Nobody",
  token: { contract: `C-${code}` },
  confirmedBy: { url: "https://example.com", readAt: "2026-01-01T00:00:00.000Z" },
  amount: String(dollars),
  price: { value: "1", at: "2026-01-01T00:00:00.000Z", source: "C-FEED" },
  dollars,
  flags: { approval: terms.approvalRequired, revocable: true, clawback: true },
  feeds: { official: null, market: null },
  lending: 1,
  ...judge(terms),
  wraps,
});

const everything = [...VAULT_CALLS, "name"];
const OPEN = made("OPEN", 1_000, { decimals: 7, functions: everything, approvalRequired: false });
const GATED = made("GATED", 200, { decimals: 7, functions: everything, approvalRequired: true });
const OTHER = made("OTHER", 30, { decimals: 18, functions: ["decimals", "balance", "transfer"], approvalRequired: true });
const WRAPPER = made("WRAPPER", 4, { decimals: 7, functions: everything, approvalRequired: false }, "OPEN");

describe("what the rules can lend against", () => {
  const feed = { contract: "C-FEED", value: "1", at: "2026-01-01T00:00:00.000Z" };
  const quoted = (asset: MeasuredAsset, official: boolean, market: boolean): MeasuredAsset => ({
    ...asset,
    feeds: { official: official ? feed : null, market: market ? feed : null },
  });

  it("is what the vault can hold, by how many prices a contract can read", () => {
    const two = quoted(OPEN, true, true);
    const official = quoted({ ...OPEN, dollars: 50 }, true, false);
    const market = quoted({ ...OPEN, dollars: 7 }, false, true);
    expect(lendable([two, official, market, OPEN])).toEqual({ twoFeeds: 1_000, oneFeed: 57, total: 1_057 });
  });

  it("leaves out what needs approval, what the vault cannot hold and what wraps another", () => {
    expect(lendable([GATED, OTHER, WRAPPER].map((asset) => quoted(asset, true, true)))).toEqual({ twoFeeds: 0, oneFeed: 0, total: 0 });
  });
});

describe("the verdict", () => {
  it("has one answer for each kind of token", () => {
    expect([OPEN, GATED, OTHER].map((asset) => asset.verdict)).toEqual(["as-is", "approval-first", "not-possible"]);
  });

  it("names every obstacle", () => {
    expect(OTHER.reason).toBe(
      "it has 18 decimals and the vault takes 7; its contract has no `transfer_from` or `authorized`",
    );
  });

  it("needs each function that the vault calls", () => {
    for (const name of VAULT_CALLS) {
      const functions = everything.filter((one) => one !== name);
      expect(judge({ decimals: 7, functions, approvalRequired: false }).verdict).toBe("not-possible");
    }
  });

  it("asks for the functions written in the vault's contract", () => {
    const source = readFileSync("contracts/vault/src/external.rs", "utf8");
    const bond = /trait Bond \{([\s\S]*?)\n\}/.exec(source)![1];
    expect([...bond.matchAll(/fn (\w+)\(/g)].map((match) => match[1]).sort()).toEqual([...VAULT_CALLS].sort());
  });
});

describe("amounts", () => {
  it("keeps every decimal of a token with 5, 7 or 18", () => {
    expect(plain(3_384_795_503_550n, 5)).toBe("33847955.0355");
    expect(plain(5n, 7)).toBe("0.0000005");
    expect(plain(7n, 0)).toBe("7");
    expect(decimal("1.107415", 8)).toBe(110_741_500n);
    expect(() => decimal("-1", 8)).toThrow("not a number");
  });

  it("rounds dollars down", () => {
    expect(dollarsOf(19_999_999n, 7, "1")).toBe(1);
    expect(dollarsOf(2n * 10n ** 18n, 18, "1.5")).toBe(3);
  });

  it("adds each verdict up and leaves a wrapper out", () => {
    expect(ringTwoTotals([OPEN, GATED, OTHER, WRAPPER])).toEqual({
      count: 3,
      dollars: 1_230,
      lending: 3,
      byVerdict: { "as-is": 1_000, "approval-first": 200, "not-possible": 30 },
    });
  });
});

describe("pages", () => {
  const toml = `[[CURRENCIES]]\ncode = "AAA"\nissuer = "G1"\n\n[[CURRENCIES]]\ncode="BBB"\ncontract="C2"\n`;

  it("takes a code and an address only from the same entry", () => {
    expect(pageNames("stellar-toml", toml, "AAA", { issuer: "G1" })).toBe(true);
    expect(pageNames("stellar-toml", toml, "BBB", { contract: "C2" })).toBe(true);
    expect(pageNames("stellar-toml", toml, "BBB", { issuer: "G1" })).toBe(false);
    expect(pageNames("stellar-toml", toml, "AAA", { issuer: "G3" })).toBe(false);
  });

  it("takes a share class only on Stellar", () => {
    const list = JSON.stringify([{ symbol: "AAA", tokens: [{ network: "Other", address: "C1" }, { network: "Stellar", address: "C2" }] }]);
    expect(pageNames("share-classes", list, "AAA", { contract: "C2" })).toBe(true);
    expect(pageNames("share-classes", list, "AAA", { contract: "C1" })).toBe(false);
  });

  it("reads ring 3 from its sentence, and the recorded sentence gives the recorded figure", () => {
    const { dollars, on, text } = recorded.ringThree;
    expect(parseAllNetworks(`before ${text} after`)).toEqual({ dollars, on, text });
    expect(() => parseAllNetworks("nothing")).toThrow("no longer gives a total");
  });

  it("reads the same page's figure for Stellar from its row", () => {
    const { stellar } = recorded.ringThree;
    expect(parseStellarRow(`| Ethereum | $9.00B |\n${stellar.text}\n`)).toEqual(stellar);
    expect(parseStellarRow("| Stellar | $950.25M |").dollars).toBe(950_250_000);
    expect(() => parseStellarRow("| Stellar | n/a |")).toThrow("no longer has a row");
  });

  it("reads a fund's value and the day of its page", () => {
    const page = "---\ngenerated: 2026-12-27T06:49:23Z\n---\n- **Net Asset Value:** $9.05 (down)\n";
    expect(parsePageValue(page)).toEqual({ value: "9.05", at: "2026-12-27T06:49:23Z" });
    expect(() => parsePageValue("nothing")).toThrow("no longer gives");
  });
});

describe("the recorded rings", () => {
  it("has in ring 1 exactly the recorded market figure", () => {
    const figure = json<{ readAt: string; dollars: MarketFigures }>("docs/evidence/market-figure.json");
    expect(recorded.ringOne).toEqual(figure.dollars);
    expect(recorded.readAt).toBe(figure.readAt);
    expect(recorded.ringTwo.assets.find((asset) => asset.code === "USTRY")).toMatchObject({
      dollars: figure.dollars.total,
      lending: figure.dollars.lending,
    });
  });

  it("adds up, largest first, with every asset we look for", () => {
    const { total, assets } = recorded.ringTwo;
    expect(ringTwoTotals(assets)).toEqual(total);
    const can = lendable(assets);
    expect(can.twoFeeds).toBeGreaterThan(0);
    expect(can.oneFeed).toBeGreaterThan(0);
    expect(can.total).toBeLessThanOrEqual(total.byVerdict["as-is"]);
    expect(assets.map((asset) => asset.dollars)).toEqual(assets.map((asset) => asset.dollars).sort((a, b) => b - a));
    expect(assets.map((asset) => asset.code).sort()).toEqual(ASSETS.map((asset) => asset.code).sort());
  });

  it("gives each asset the dollars of its amount and price", () => {
    for (const { code, amount, price, dollars } of recorded.ringTwo.assets) {
      expect([code, dollarsOf(decimal(amount, 18), 18, price.value)]).toEqual([code, dollars]);
    }
  });

  it("keeps what is not confirmed out of the counted assets", () => {
    const counted = new Set(ASSETS.map((asset) => JSON.stringify(asset.token)));
    expect(UNCONFIRMED.filter((asset) => counted.has(JSON.stringify(asset.token)))).toEqual([]);
    expect(recorded.ringTwo.notConfirmed.map((asset) => asset.code)).toEqual(UNCONFIRMED.map((asset) => asset.code));
  });

  it("asks no lending contract twice", () => {
    expect(new Set(LENDING).size).toBe(LENDING.length);
    // The number docs/market.md gives.
    expect(LENDING).toHaveLength(26);
  });
});

describe("the check", () => {
  it("passes on the record itself", () => {
    expect(ringsDrift(recorded, recorded)).toEqual([]);
  });

  it("allows an asset to move by 30% and no more", () => {
    expect(assetDrift(OPEN, { ...OPEN, dollars: 1_300 })).toEqual([]);
    expect(assetDrift(OPEN, { ...OPEN, dollars: 699 })).toHaveLength(1);
  });

  it("reports a changed flag, verdict or feed", () => {
    const feeds = { official: { contract: "C", value: "1", at: "" }, market: null };
    expect(assetDrift(OPEN, { ...OPEN, flags: { ...OPEN.flags, approval: true } })).toHaveLength(1);
    expect(assetDrift(OPEN, { ...OPEN, verdict: "not-possible" })).toHaveLength(1);
    expect(assetDrift(OPEN, { ...OPEN, feeds })).toHaveLength(1);
    expect(assetDrift(OPEN, { ...OPEN, feeds: { official: null, market: feeds.official } })).toHaveLength(1);
  });

  it("reports a moved total, a changed fee and an asset its issuer no longer names", () => {
    const { ringTwo, ringThree, fees } = recorded;
    const total = { ...ringTwo.total, dollars: Math.round(ringTwo.total.dollars * 1.2) };
    expect(ringsDrift(recorded, { ...recorded, ringTwo: { ...ringTwo, total } })).toHaveLength(1);
    expect(ringsDrift(recorded, { ...recorded, ringTwo: { ...ringTwo, assets: ringTwo.assets.slice(1) } })).toHaveLength(1);
    expect(ringsDrift(recorded, { ...recorded, ringThree: { ...ringThree, dollars: 1 } })).toHaveLength(1);
    expect(ringsDrift(recorded, { ...recorded, ringThree: { ...ringThree, stellar: { ...ringThree.stellar, dollars: 1 } } })).toHaveLength(1);
    expect(ringsDrift(recorded, { ...recorded, fees: { ...fees, sellFeeBps: fees.sellFeeBps + 1 } })).toHaveLength(1);
  });
});
