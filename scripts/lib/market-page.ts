/** The generated parts of docs/market.md and the market lines of README.md. */
import { ASSUMPTIONS, earned } from "./market-earnings.ts";
import { ONE_FEED_PARAMS } from "../../lib/potosi/params.ts";
import { lendable, VERDICT_TEXT, type MarketAssets, type MeasuredAsset } from "./market-assets.ts";
import { grouped, longDate, millions } from "./readme.ts";

/** A sentence quoted from a public page, as it was read. */
export interface Quote {
  id: string;
  text: string;
  publisher: string;
  title: string;
  url: string;
  /** What the page says about its own date, word for word. Neither page gives a day of publication. */
  dated: string;
  /** The day of the figures, in that text. */
  figuresOf: string;
  readOn: string;
}

/** What the quoted report's own table says of the lending market that takes USTRY, as it was written there. */
export interface LendingTerms {
  lender: string;
  supplied: string;
  borrowed: string;
  /** Bonds per 100 of debt under which a loan is closed. */
  liquidatesAt: string;
  maxLtv: string;
}

type Row = (string | number)[];

function table(heads: string[], align: string, rows: Row[]): string {
  const line = (cells: Row) => `| ${cells.join(" | ")} |`;
  const rule = `|${[...align].map((side) => (side === "r" ? "---:" : "---")).join("|")}|`;
  return `\n\n${[line(heads), rule, ...rows.map(line)].join("\n")}\n\n`;
}

const yes = (value: boolean) => (value ? "yes" : "no");
const listed = (names: string[]) => `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
const cents = (value: string) => Number(value).toFixed(4);
const bps = (value: number) => `${(value / 100).toFixed(2)}%`;
const billions = (dollars: number) => `$${(dollars / 1e9).toFixed(2)} billion`;
const explorer = (token: MeasuredAsset["token"], code: string) =>
  "issuer" in token
    ? `https://stellar.expert/explorer/public/asset/${code}-${token.issuer}`
    : `https://stellar.expert/explorer/public/contract/${token.contract}`;

function feedCell({ official, market }: MeasuredAsset["feeds"]): string {
  if (!official && !market) return "no";
  return [official && `RedStone, ${cents(official.value)}`, market && `Reflector, ${cents(market.value)} (market)`]
    .filter(Boolean)
    .join("; ");
}

function assetsTable(assets: MeasuredAsset[]): string {
  return table(
    ["Asset", "Dollars on Stellar", "Approval required", "Can freeze", "Can take back", "Price a contract can read", "In lending pools", "Could the vault hold it?"],
    "lrllllrl",
    assets.map((asset) => [
      `[${asset.code}](${explorer(asset.token, asset.code)}), ${asset.name}${asset.wraps ? " (not in the total)" : ""}`,
      grouped(asset.dollars),
      yes(asset.flags.approval),
      yes(asset.flags.revocable),
      yes(asset.flags.clawback),
      feedCell(asset.feeds),
      grouped(asset.lending),
      `**${VERDICT_TEXT[asset.verdict]}**: ${asset.reason}`,
    ]),
  );
}

function sourcesTable(assets: MeasuredAsset[]): string {
  const link = (url: string) => (url.startsWith("https://") ? `[${new URL(url).host}](${url})` : "RedStone's feed on Stellar");
  return table(
    ["Asset", "Issuer or company", "Address confirmed on", "Read", "Dollars per token", "Price from", "Price of"],
    "llllrll",
    assets.map((asset) => [
      asset.code,
      asset.company,
      link(asset.confirmedBy.url),
      longDate(asset.confirmedBy.readAt),
      Number(asset.price.value).toFixed(6),
      link(asset.price.source),
      longDate(asset.price.at),
    ]),
  );
}

export function marketFiguresText(market: MarketAssets, quotes: Quote[], terms: LendingTerms): Record<string, string> {
  const { ringOne, ringTwo, ringThree, fees } = market;
  const { total, assets, notConfirmed } = ringTwo;
  const { example, borrowedPercent, turns, adoptedPercent } = ASSUMPTIONS;
  const once = earned(example, 1, fees);
  const asIs = total.byVerdict["as-is"];
  const can = lendable(assets);
  // The smallest part of a market that the table of earnings shows.
  const adopted = Math.min(...adoptedPercent);
  // What is in neither the largest account, nor a pool, nor another contract.
  const reachable = ringOne.secondAccount + ringOne.otherAccounts;
  const bases: [string, number][] = [
    ["Ring 1 without its two largest accounts, pools and contracts", ringOne.otherAccounts],
    ["Ring 1 without its largest account, pools and contracts", reachable],
    ["Ring 1: USTRY, all of it", ringOne.total],
    ["Ring 2, only what the vault can hold as it is", total.byVerdict["as-is"]],
    ["Ring 2, all of it", total.dollars],
  ];
  const quoted = quotes.flatMap((quote) => [
    [`quote-${quote.id}`, `"${quote.text}"`],
    [`quote-${quote.id}-source`, `[${quote.publisher}, "${quote.title}"](${quote.url}), figures as of ${longDate(quote.figuresOf)}, read on ${longDate(quote.readOn)}`],
  ]);
  return {
    "assets-date": longDate(market.readAt),
    "assets-count": String(total.count),
    "assets-total": millions(total.dollars),
    "assets-total-exact": grouped(total.dollars),
    "assets-lending": `$${grouped(total.lending)}`,
    "assets-as-is": millions(total.byVerdict["as-is"]),
    "assets-approval": millions(total.byVerdict["approval-first"]),
    "assets-not-possible": millions(total.byVerdict["not-possible"]),
    "assets-lendable": millions(can.total),
    "assets-two-feeds": millions(can.twoFeeds),
    "assets-one-feed": millions(can.oneFeed),
    "limit-one-feed": `${ONE_FEED_PARAMS.ltvFreshBps / 100}%`,
    "assets-largest": assets[0].code,
    "assets-largest-share": `${Math.round((assets[0].dollars / total.byVerdict["as-is"]) * 100)}%`,
    "market-reachable": `$${grouped(reachable)}`,
    "market-small": `$${grouped(ringOne.otherAccounts)}`,
    "earn-reachable": `$${grouped(earned(reachable, 1, fees).total)}`,
    "earn-small": `$${grouped(earned(ringOne.otherAccounts, 1, fees).total)}`,
    "terms-lender": terms.lender,
    "terms-supplied": terms.supplied,
    "terms-borrowed": terms.borrowed,
    "terms-liquidates": terms.liquidatesAt,
    "terms-max": terms.maxLtv,
    "assets-table": assetsTable(assets),
    "assets-sources": sourcesTable(assets),
    "assets-left-out": listed(notConfirmed.map(({ code }) => code)),
    "assets-left-out-count": String(notConfirmed.length),
    "assets-unconfirmed": table(
      ["Token", "Company", "Tokens seen", "Why it is not confirmed", "Page tried"],
      "llrll",
      notConfirmed.map(({ code, company, token, amount, reason, page, readOn }) => [
        `[${code}](${explorer(token, code)})`,
        company,
        grouped(Math.floor(Number(amount))),
        reason,
        `<${page}>, ${longDate(readOn)}`,
      ]),
    ),
    "networks-total": billions(ringThree.dollars),
    "networks-date": longDate(ringThree.on),
    "networks-source": `[${ringThree.source}](${ringThree.url})`,
    "networks-name": ringThree.source,
    "networks-stellar": billions(ringThree.stellar.dollars),
    "networks-text": `"${ringThree.text}"`,
    "fee-sell": bps(fees.sellFeeBps),
    "fee-redeem": bps(fees.redeemFeeBps),
    "earn-example": `$${grouped(example)}`,
    "earn-percent": `${borrowedPercent}%`,
    "earn-borrowed": `$${grouped(once.borrowed)}`,
    "earn-once": `$${grouped(once.total)}`,
    "earn-as-is": `$${grouped(earned(asIs, 1, fees).total)}`,
    "earn-adopted": `${adopted}%`,
    "earn-as-is-adopted": `$${grouped(earned((asIs * adopted) / 100, 1, fees).total)}`,
    "earn-turns": table(
      ["Turns a year", "Sale fees", "Redemption fees", "Together"],
      "rrrr",
      turns.map((count) => {
        const { sell, redeem, total: sum } = earned(example, count, fees);
        return [count, `$${grouped(sell)}`, `$${grouped(redeem)}`, `$${grouped(sum)}`];
      }),
    ),
    "earn-rings": table(
      ["Bonds", "Dollars of bonds", ...adoptedPercent.map((part) => `One turn a year, ${part}% of them set aside`)],
      "lrrr",
      bases.map(([name, dollars]) => [
        name,
        `$${grouped(dollars)}`,
        ...adoptedPercent.map((part) => `$${grouped(earned((dollars * part) / 100, 1, fees).total)}`),
      ]),
    ),
    ...Object.fromEntries(quoted),
  };
}
