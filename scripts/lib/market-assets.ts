/**
 * The three rings of docs/market.md: what `pnpm market:assets` looks for and the
 * rules it applies. Pure: reading the network is in market-assets-source.ts.
 */
import { VENUES, type MarketFigures } from "./market.ts";

export type Verdict = "as-is" | "approval-first" | "not-possible";

/** Where a token's address was confirmed: a page the issuer publishes. */
export type IssuerPage =
  | { kind: "stellar-toml"; url: string }
  | { kind: "share-classes"; url: string };

/** Where the dollars of one token come from. `feed` is the official feed on the chain. */
export type ValueSource =
  | { kind: "feed" }
  | { kind: "issuer-nav"; url: string }
  | { kind: "issuer-api"; url: string }
  | { kind: "public-page"; url: string };

export interface AssetEntry {
  code: string;
  name: string;
  company: string;
  /** A Stellar asset has an issuer account. A contract token has only its contract. */
  token: { issuer: string } | { contract: string };
  page: IssuerPage;
  value: ValueSource;
  /** Contract tokens only: whether a holder needs approval, in the issuer's words or its contract's. */
  approval?: { required: boolean; source: string };
  /** The token this one wraps. It is listed and left out of the totals, because what it wraps may be counted already. */
  wraps?: string;
}

export interface UnconfirmedEntry {
  code: string;
  company: string;
  token: { issuer: string } | { contract: string };
  /** Why its address is not confirmed. */
  reason: string;
  page: string;
  readOn: string;
}

const ONDO_TOML = "https://ondo.finance/.well-known/stellar.toml";
const ETHERFUSE_TOML = "https://etherfuse.com/.well-known/stellar.toml";
const WISDOMTREE_TOML = "https://stellar.wisdomtree.com/.well-known/stellar.toml";
const CENTRIFUGE_TOML = "https://centrifuge.io/.well-known/stellar.toml";
const CENTRIFUGE_API = "https://api.centrifuge.io";
const SPIKO_API = "https://public-api.spiko.io/v0";

const wisdomTree = (code: string, name: string, issuer: string, ticker: string): AssetEntry => ({
  code,
  name,
  company: "WisdomTree",
  token: { issuer },
  page: { kind: "stellar-toml", url: WISDOMTREE_TOML },
  value: { kind: "public-page", url: `https://app.rwa.xyz/assets/${ticker}.md` },
});

/** Tokenized US Treasury funds and notes on Stellar, as listed on 27 December 2026. */
export const ASSETS: AssetEntry[] = [
  {
    code: "USDY",
    name: "Ondo US Dollar Yield",
    company: "Ondo",
    token: { issuer: "GAJMPX5NBOG6TQFPQGRABJEEB2YE7RFRLUKJDZAZGAD5GFX4J7TADAZ6" },
    page: { kind: "stellar-toml", url: ONDO_TOML },
    value: { kind: "feed" },
  },
  {
    code: "USTBL",
    name: "Spiko T-Bills Dollar",
    company: "Spiko",
    token: { contract: "CARUUX2FZNPH6DGJOEUFSIUQWYHNL5AVDV7PMVSHWL7OBYIBFC76F4TO" },
    page: { kind: "share-classes", url: `${SPIKO_API}/share-classes/` },
    value: { kind: "issuer-nav", url: `${SPIKO_API}/net-asset-values/USTBL/latest` },
    approval: { required: true, source: "https://docs.spiko.io/documentation/tokenization/transfers" },
  },
  {
    code: "USTRY",
    name: "Etherfuse USTRY",
    company: "Etherfuse",
    token: { issuer: "GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC" },
    page: { kind: "stellar-toml", url: ETHERFUSE_TOML },
    value: { kind: "feed" },
  },
  {
    code: "JTRSY",
    name: "Janus Henderson Anemoy Treasury Fund",
    company: "Centrifuge",
    token: { contract: "CBHOEKLWTB6HR2A3IXHIIMQG5FOXWXS6EG4Q5YJDRPMXPCX7M24CYR2O" },
    page: { kind: "stellar-toml", url: CENTRIFUGE_TOML },
    value: { kind: "issuer-api", url: CENTRIFUGE_API },
    approval: { required: true, source: CENTRIFUGE_TOML },
  },
  {
    code: "deJTRSY",
    name: "Wrapped JTRSY",
    company: "Open Market Foundation, listed by Centrifuge",
    token: { contract: "CBI7UCH5KGSVQRO5H4SUCZUTZABCITZLRHQQZTWL2TK4RZ72TAR6IHRV" },
    page: { kind: "stellar-toml", url: CENTRIFUGE_TOML },
    value: { kind: "feed" },
    approval: { required: false, source: "its contract has a list of blocked holders, not of approved ones" },
    wraps: "JTRSY",
  },
  wisdomTree("WTGX", "WisdomTree Government Money Market Digital Fund", "GDMBNMFJ3TRFLASJ6UGETFME3PJPNKPU24C7KFDBEBPQFG2CI6UC3JG6", "WTGXX"),
  wisdomTree("FLTT", "WisdomTree Floating Rate Treasury Digital Fund", "GBTZKH3RNKW46XEZNCGZEBAGJISKDZKQXKSQ2N5G5SFX36TLWKKR6QJ6", "FLTTX"),
  wisdomTree("WTSY", "WisdomTree Short-Term Treasury Digital Fund", "GB3ZUC7FGDEEBXY3BDEJWMPNGBFA66YRI4QQT6PBO3ZT6F33S7RL36VF", "WTSYX"),
  wisdomTree("WTTS", "WisdomTree 3-7 Year Treasury Digital Fund", "GBBV5CF7UPA2PYRPA632URLB55BWML7X4H33ZRCDWMTULOXDGPHJR5VI", "WTTSX"),
  wisdomTree("WTST", "WisdomTree 7-10 Year Treasury Digital Fund", "GDEBI5X7J4IDXCSVV3KPFZIHQRCBVF3DAZMS5H7KYOBK45T6XYGDE77P", "WTSTX"),
  wisdomTree("WTLG", "WisdomTree Long Term Treasury Digital Fund", "GAK7PE7DD4ZRJQN3VBCQFBKFV53JGUM2SQATQAKLFK6MVONPGNYK34XH", "WTLGX"),
  wisdomTree("TIPS", "WisdomTree TIPS Digital Fund", "GAJ4KSYLVBJKQ4UBPKJJXPYWVIRZWVTIYRMHBXTHGCDS4XJXXYEUALVD", "TIPSX"),
];

const FRANKLIN_REFUSAL = {
  company: "Franklin Templeton",
  reason:
    "the account names www.franklintempleton.com as its home, but that site refused our automated read (HTTP 403), so its own page was not seen",
  page: "https://www.franklintempleton.com/.well-known/stellar.toml",
  readOn: "2026-12-27",
};

/** Seen on the network, but not confirmed on a page of their issuer. Never part of a total. */
export const UNCONFIRMED: UnconfirmedEntry[] = [
  { code: "BENJI", token: { issuer: "GBHNGLLIE3KWGKCHIKMHJ5HVZHYIK7WTBE4QF5PLAKL4CJGSEU7HZIW5" }, ...FRANKLIN_REFUSAL },
  { code: "gBENJI", token: { issuer: "GD5J73EKK5IYL5XS3FBTHHX7CZIYRP7QXDL57XFWGC2WVYWT326OBXRP" }, ...FRANKLIN_REFUSAL },
  { code: "sgBENJI", token: { issuer: "GAGICV3VBJSKKH5H5MQQIUTUP462YVHC23KUHZY6FJERRJFBDIVZBM5C" }, ...FRANKLIN_REFUSAL },
  { code: "grBENJI", token: { issuer: "GA3ZBL3LBRKOF7CZ6MCA7JLPHWQCGYCCGKH4GVWNEDZOXW4IPXFGN2FQ" }, ...FRANKLIN_REFUSAL },
  {
    code: "SWEEP",
    company: "Galaxy and State Street",
    token: { contract: "CB6PIAMD6VPZEI7CMS4PMN6RL5LBTRNAO2ICB7SFXATKKIETOWFZILW3" },
    reason: "the fund's own page gives no Stellar address",
    page: "https://am.galaxy.com/galaxy-state-street-sweep-fund/",
    readOn: "2026-12-27",
  },
];

/**
 * Every lending contract asked how much it holds of each token: those of the
 * USTRY figure, and the other pools in the registry of api.stellarindex.io on
 * 27 December 2026.
 */
export const LENDING: string[] = [
  ...VENUES.filter((venue) => venue.use === "lending").map((venue) => venue.contract),
  "CAJJZSGMMM3PD7N33TAPHGBUGTB43OC73HVIK2L2G6BNGGGYOSSYBXBD",
  "CDVQVKOY2YSXS2IC7KN6MNASSHPAO7UN2UR2ON4OI2SKMFJNVAMDX6DP",
  "CBP7NO6F7FRDHSOFQBT2L2UWYIZ2PU76JKVRYAQTG3KZSQLYAOKIF2WB",
  "CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO",
  "CDE65QK2ROZ32V2LVLBOKYPX47TYMYO37Z6ASQTBRTBNK53C7C6QF4Y7",
  "CACSQWCMKG45TUHCQ3LXHOB7YEEJH4W376ZHQPXH2IZ3TE4NJHFZMCY7",
  "CBYOBT7ZCCLQCBUYYIABZLSEGDPEUWXCUXQTZYOG3YBDR7U357D5ZIRF",
  "CAQF5KNOFIGRI24NQRRGUPD46Q45MGMXZMRTQFXS25Y4NZVNPT34GM6S",
  "CBQPFUWOMGTGC5X65J52Z2OHFWYWFCA3TMYCVY6G2T2SB326WW45HF2G",
  "CBVOPI6QC6OWVCOEZDCFELAGQNAOHUS4CWOKAVADKQZXVSWR2R5IAKO7",
  "CC4HHXPKR3FIXUQEC53MAK2IVWD6APAEBBXP5XCIW5FISN6PQOAC6UXG",
  "CCTZXMW3DJIKDI3UVDUJR6PM4WFFEB5RIWDXJBGIEFBD5XFHI26LZ5BU",
  "CDJD2PFCHD2R4SHP3WJ4C6JEF445ODSO74WOCKNFS25I4XI7HMLK3VYO",
  "CDK4KXOYG332TO7VDARUJ66RMQTEADFSZY3RDJZQBS7ZFCD25RV52NXP",
  "CDZVHCO7LDUJZSME3PJPJXAKT7F6W5IXSOXTJ2QEK3Y2X2CDUREBUMUY",
];

/** What the vault calls on its bond (contracts/vault/src/external.rs). */
export const VAULT_CALLS = ["decimals", "balance", "transfer", "transfer_from", "authorized"] as const;
/** The vault's constructor refuses a bond with any other number. */
export const VAULT_DECIMALS = 7;

export interface TokenTerms {
  decimals: number;
  /** The functions its contract has. */
  functions: readonly string[];
  /** Whether a new holder must be approved by the issuer first. */
  approvalRequired: boolean;
}

/** Whether the vault, as it is written, could hold this token. It says nothing about who may own it by law. */
export function judge({ decimals, functions, approvalRequired }: TokenTerms): { verdict: Verdict; reason: string } {
  const missing = VAULT_CALLS.filter((name) => !functions.includes(name));
  const obstacles = [
    ...(decimals === VAULT_DECIMALS ? [] : [`it has ${decimals} decimals and the vault takes ${VAULT_DECIMALS}`]),
    ...(missing.length === 0 ? [] : [`its contract has no ${missing.map((name) => `\`${name}\``).join(" or ")}`]),
  ];
  if (obstacles.length > 0) return { verdict: "not-possible", reason: obstacles.join("; ") };
  return approvalRequired
    ? { verdict: "approval-first", reason: "the issuer approves every holder, and the vault would be one" }
    : { verdict: "as-is", reason: "a Stellar asset that anybody can hold, with the functions the vault calls" };
}

export const VERDICT_TEXT: Record<Verdict, string> = {
  "as-is": "The vault can hold it as it is",
  "approval-first": "The issuer must approve the vault's address first",
  "not-possible": "Not possible",
};

export interface FeedReading {
  contract: string;
  /** Dollars per token, as written by the feed. */
  value: string;
  at: string;
}

export interface MeasuredAsset {
  code: string;
  name: string;
  company: string;
  token: { issuer: string } | { contract: string };
  confirmedBy: { url: string; readAt: string };
  /** Tokens on Stellar. */
  amount: string;
  price: { value: string; at: string; source: string };
  dollars: number;
  flags: { approval: boolean; revocable: boolean; clawback: boolean };
  /** The official value, where a contract can read it; and the market price beside it. */
  feeds: { official: FeedReading | null; market: FeedReading | null };
  lending: number;
  verdict: Verdict;
  reason: string;
  wraps: string | null;
}

export interface UnconfirmedAsset {
  code: string;
  company: string;
  token: { issuer: string } | { contract: string };
  amount: string;
  reason: string;
  page: string;
  readOn: string;
}

export interface RingTwoTotals {
  count: number;
  dollars: number;
  lending: number;
  byVerdict: Record<Verdict, number>;
}

export interface MarketAssets {
  readAt: string;
  ringOne: MarketFigures;
  ringTwo: { total: RingTwoTotals; assets: MeasuredAsset[]; notConfirmed: UnconfirmedAsset[] };
  /** Of one public page. `stellar` is that page's own figure for the network of ring 2, as its table has it. */
  ringThree: { dollars: number; on: string; source: string; url: string; readAt: string; text: string; stellar: { dollars: number; text: string } };
  /** What the vault on testnet charges, read from its `config`. */
  fees: { vault: string; sellFeeBps: number; redeemFeeBps: number };
}

/** "1.10745" to a bigint with `digits` decimals. What is beyond them is cut. */
export function decimal(text: string, digits: number): bigint {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) throw new Error(`not a number: ${text}`);
  return BigInt(match[1] + (match[2] ?? "").slice(0, digits).padEnd(digits, "0"));
}

/** A bigint with `digits` decimals to text, without zeros at the end. */
export function plain(value: bigint, digits: number): string {
  const text = value.toString().padStart(digits + 1, "0");
  const fraction = text.slice(text.length - digits).replace(/0+$/, "");
  return text.slice(0, text.length - digits) + (digits > 0 && fraction ? `.${fraction}` : "");
}

const PRICE_DIGITS = 8;

/** Whole dollars, rounded down. */
export function dollarsOf(amount: bigint, decimals: number, price: string): number {
  return Number((amount * decimal(price, PRICE_DIGITS)) / 10n ** BigInt(decimals + PRICE_DIGITS));
}

/** Adds the assets up. A wrapper is left out: what it wraps may be counted already. */
export function ringTwoTotals(assets: Pick<MeasuredAsset, "dollars" | "lending" | "verdict" | "wraps">[]): RingTwoTotals {
  const counted = assets.filter((asset) => asset.wraps === null);
  const sum = (list: typeof counted) => list.reduce((total, asset) => total + asset.dollars, 0);
  const of = (verdict: Verdict) => sum(counted.filter((asset) => asset.verdict === verdict));
  return {
    count: counted.length,
    dollars: sum(counted),
    lending: counted.reduce((total, asset) => total + asset.lending, 0),
    byVerdict: { "as-is": of("as-is"), "approval-first": of("approval-first"), "not-possible": of("not-possible") },
  };
}

export interface Lendable {
  /** Dollars of bonds with two prices a contract can read: the limits of two feeds. */
  twoFeeds: number;
  /** The same with one, for the lower limits of one feed (docs/parameters.md). */
  oneFeed: number;
  total: number;
}

/**
 * The bonds of ring 2 that the rules can lend against: the vault can hold them
 * as they are, and a contract can read at least one price of them. The official
 * value has to be reported besides, for each. It says nothing about permission.
 */
export function lendable(assets: Pick<MeasuredAsset, "dollars" | "verdict" | "wraps" | "feeds">[]): Lendable {
  const held = assets.filter((asset) => asset.wraps === null && asset.verdict === "as-is");
  const withFeeds = (count: number) =>
    held.filter(({ feeds }) => [feeds.official, feeds.market].filter((feed) => feed !== null).length === count).reduce((sum, { dollars }) => sum + dollars, 0);
  const [oneFeed, twoFeeds] = [withFeeds(1), withFeeds(2)];
  return { twoFeeds, oneFeed, total: twoFeeds + oneFeed };
}

/** Whether an issuer's page names this token at this address. */
export function pageNames(kind: IssuerPage["kind"], text: string, code: string, token: AssetEntry["token"]): boolean {
  const address = "issuer" in token ? token.issuer : token.contract;
  if (kind === "share-classes") {
    const classes = JSON.parse(text) as { symbol?: string; tokens: { network: string; address: string }[] }[];
    return classes.some(
      (one) => one.symbol === code && one.tokens.some((t) => t.network === "Stellar" && t.address === address),
    );
  }
  const key = "issuer" in token ? "issuer" : "contract";
  return text.split(/^\s*\[\[?[A-Z_]+\]\]?\s*$/m).some((block) => {
    const value = (name: string) => new RegExp(`^\\s*${name}\\s*=\\s*"([^"]*)"`, "m").exec(block)?.[1];
    return value("code") === code && value(key) === address;
  });
}

/** What the same page has for Stellar, a row of its table by network: "| Stellar | $1.85B |". */
export function parseStellarRow(page: string): { dollars: number; text: string } {
  const row = /^\| Stellar \| \$(\d+\.\d+)([BM]) \|$/m.exec(page);
  if (!row) throw new Error("the page of ring 3 no longer has a row for Stellar");
  return { dollars: Number(decimal(row[1], 2)) * (row[2] === "B" ? 10_000_000 : 10_000), text: row[0] };
}

/** The total of the public page of ring 3: "Total Value (distributed assets) was $15.45B on 2026-12-26." */
export function parseAllNetworks(page: string): { dollars: number; on: string; text: string } {
  const match = /Total Value \(distributed assets\) was \$(\d+\.\d+)B on (\d{4}-\d{2}-\d{2})\./.exec(page);
  if (!match) throw new Error("the page of ring 3 no longer gives a total");
  return { dollars: Number(decimal(match[1], 2)) * 10_000_000, on: match[2], text: match[0] };
}

/** The value per share on a public page: "- **Net Asset Value:** $9.05 (down ...)". */
export function parsePageValue(page: string): { value: string; at: string } {
  const value = /\*\*Net Asset Value:\*\* \$(\d+\.\d+)/.exec(page)?.[1];
  const at = /^generated: (\S+)$/m.exec(page)?.[1];
  if (!value || !at) throw new Error("the page no longer gives a net asset value");
  return { value, at };
}

/** How far a total may move, as a share, before the recorded one is called old. */
export const TOTAL_TOLERANCE = 0.15;
/** The same for one asset. A fund's subscriptions move more than their sum. */
export const ASSET_TOLERANCE = 0.3;

const apart = (name: string, recorded: number, live: number, tolerance: number) =>
  Math.abs(live - recorded) <= recorded * tolerance
    ? []
    : [`${name}: recorded $${recorded}, now $${live}, more than ${tolerance * 100}% apart`];

/** Why one recorded asset no longer holds. Empty when it does. */
export function assetDrift(recorded: MeasuredAsset, live: MeasuredAsset): string[] {
  const facts = (asset: MeasuredAsset) => ({
    approval: asset.flags.approval,
    revocable: asset.flags.revocable,
    clawback: asset.flags.clawback,
    "official price on chain": asset.feeds.official !== null,
    "market price on chain": asset.feeds.market !== null,
    verdict: asset.verdict,
  });
  const before = facts(recorded);
  const now = facts(live);
  const changed = (Object.keys(before) as (keyof typeof before)[])
    .filter((name) => before[name] !== now[name])
    .map((name) => `${recorded.code}, ${name}: recorded ${before[name]}, now ${now[name]}`);
  return [...apart(recorded.code, recorded.dollars, live.dollars, ASSET_TOLERANCE), ...changed];
}

/** Why rings 2 and 3 no longer hold. Ring 1 has its own check, `drift` in market.ts. */
export function ringsDrift(recorded: MarketAssets, live: MarketAssets): string[] {
  const now = new Map(live.ringTwo.assets.map((asset) => [asset.code, asset]));
  return [
    ...apart("ring 2", recorded.ringTwo.total.dollars, live.ringTwo.total.dollars, TOTAL_TOLERANCE),
    ...apart("ring 3", recorded.ringThree.dollars, live.ringThree.dollars, TOTAL_TOLERANCE),
    ...apart("ring 3, Stellar's row", recorded.ringThree.stellar.dollars, live.ringThree.stellar.dollars, TOTAL_TOLERANCE),
    ...recorded.ringTwo.assets.flatMap((asset) => {
      const found = now.get(asset.code);
      return found ? assetDrift(asset, found) : [`${asset.code}: no longer confirmed on its issuer's page`];
    }),
    ...(["sellFeeBps", "redeemFeeBps"] as const)
      .filter((name) => recorded.fees[name] !== live.fees[name])
      .map((name) => `${name}: recorded ${recorded.fees[name]}, now ${live.fees[name]}`),
  ];
}
