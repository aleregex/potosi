/**
 * Reads the numbers of docs/evidence/february-2026.json again from where they
 * came from. Read-only: public pages and Horizon's history of Stellar mainnet.
 */
import { scValToNative, xdr } from "@stellar/stellar-sdk";

export interface Fact {
  id: string;
  value: string;
  units?: string;
  at?: string;
  unix?: number;
  source: string;
  /** How the number is found at its source. */
  check: {
    kind: string;
    /** `trade`: what changed hands. */
    bonds?: string;
    dollars?: string;
    /** `reading`: the price feed, and the bond's or XLM's place in its list. */
    feed?: string;
    index?: number;
    /** `transfer`: the asset, and the pool on one side of it. */
    asset?: string;
    from?: string;
    to?: string;
    /** `phrase`: the words of the article. */
    text?: string;
  };
}

/** An article without its tags: a link may stand in the middle of a phrase. */
const plain = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

interface Horizon {
  created_at: string;
  type: string;
  transaction_successful?: boolean;
  parameters?: Array<{ value: string }>;
  asset_balance_changes?: Array<{ asset_code?: string; asset_type: string; from: string; to: string; amount: string }>;
  sold_asset_code?: string;
  sold_amount?: string;
  bought_amount?: string;
}

/** The value with 7 decimals, the rest cut, as the contracts read a price. */
export function toUnits(value: string): string {
  const [whole, part = ""] = value.split(".");
  return `${BigInt(whole + part.padEnd(7, "0").slice(0, 7))}`;
}

const seconds = (time: string) => Date.parse(time) / 1000;

/** The problem with a fact read from a transaction, or null. `records` is Horizon's answer. */
export function checkRecords({ value, unix, check }: Fact, records: Horizon[]): string | null {
  if (check.kind === "trade") {
    const trade = records.find((effect) => effect.type === "trade" && effect.sold_asset_code === "USDC");
    if (!trade?.sold_amount || !trade.bought_amount) return "the transaction has no such trade";
    if (trade.bought_amount !== check.bonds || trade.sold_amount !== check.dollars) return `the trade was ${trade.bought_amount} bonds for ${trade.sold_amount}`;
    const price = (BigInt(toUnits(trade.sold_amount)) * 10_000_000n) / BigInt(toUnits(trade.bought_amount));
    if (`${price}` !== toUnits(value)) return `the price was ${price}`;
    return seconds(trade.created_at) === unix ? null : `it was at ${trade.created_at}`;
  }
  const [operation] = records;
  if (operation?.transaction_successful !== true) return "the transaction did not succeed";
  if (check.kind === "transfer") {
    const [change] = operation.asset_balance_changes ?? [];
    const asset = change?.asset_type === "native" ? "XLM" : change?.asset_code;
    if (asset !== check.asset || change.amount !== value) return `it moved ${change?.amount} ${asset}`;
    if ((check.from ?? change.from) !== change.from || (check.to ?? change.to) !== change.to) return "it was not with the pool";
    return seconds(operation.created_at) === unix ? null : `it was at ${operation.created_at}`;
  }
  if (check.kind === "reading") {
    const [feed, method, prices, time] = (operation.parameters ?? []).map((parameter): unknown => scValToNative(xdr.ScVal.fromXDR(parameter.value, "base64")));
    if (feed !== check.feed || method !== "set_price" || !Array.isArray(prices)) return "it is not an update of that feed";
    // The feed has 14 decimals.
    const price = BigInt(prices[check.index!] as bigint);
    if (price !== BigInt(value.replace(".", ""))) return `the feed said ${price}`;
    return Number(time) / 1000 === unix ? null : `it was the reading of ${String(time)}`;
  }
  return `unknown check ${check.kind}`;
}

/**
 * The issuer's page draws its history from a few points a week, and the points
 * move with the day the page is read. The value only rises in it, so the
 * recorded one has to lie between the points around its time.
 */
export function checkHistory({ value, unix }: Fact, page: string): string | null {
  const points = [...page.replaceAll('\\"', '"').matchAll(/"date":"([^"]+)","tokenPrice":"([\d.]+)"/g)]
    .map(([, date, price]) => ({ time: seconds(date), price: BigInt(toUnits(price)) }))
    .sort((a, b) => a.time - b.time);
  const before = points.filter(({ time }) => time <= unix!).at(-1);
  const after = points.find(({ time }) => time >= unix!);
  if (!before || !after) return "the page's history no longer reaches that day";
  const recorded = BigInt(toUnits(value));
  return before.price <= recorded && recorded <= after.price ? null : `the page has ${before.price} before and ${after.price} after`;
}

async function download(url: string): Promise<string> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (!response.ok) throw new Error(`answered ${response.status}`);
      return await response.text();
    } catch (error) {
      if (attempt === 3) throw new Error(`${url}: ${(error as Error).message}`);
      await new Promise((resolve) => setTimeout(resolve, attempt * 1_000));
    }
  }
}

/** Reads the source of each fact and says what does not match, in one line each. */
export async function checkSources(facts: readonly Fact[]): Promise<string[]> {
  const pages = new Map<string, string>();
  const problems: string[] = [];
  for (const fact of facts) {
    const page = pages.get(fact.source) ?? (await download(fact.source));
    pages.set(fact.source, page);
    if (fact.units !== undefined && fact.units !== toUnits(fact.value)) problems.push(`${fact.id}: units is not its value`);
    if (fact.at !== undefined && seconds(fact.at) !== fact.unix) problems.push(`${fact.id}: unix is not its time`);
    const { kind, text } = fact.check;
    const problem =
      kind === "phrase"
        ? plain(page).includes(text!) ? null : `the page no longer says ${text}`
        : kind === "issuer-history"
          ? checkHistory(fact, page)
          : checkRecords(fact, (JSON.parse(page) as { _embedded: { records: Horizon[] } })._embedded.records);
    if (problem !== null) problems.push(`${fact.id}: ${problem}`);
  }
  return problems;
}
