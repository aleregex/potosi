/**
 * How much of USTRY is on Stellar and where it sits. The arithmetic of
 * `pnpm market:figure`; reading the network is in scripts/market-figure.ts.
 * Amounts are bigint with 7 decimals. The official value has 8.
 */

/** What one kind of place holds. */
export type Use = "lending" | "swap";

export interface Venue {
  use: Use;
  contract: string;
}

const lending = (contract: string): Venue => ({ use: "lending", contract });
const swap = (contract: string): Venue => ({ use: "swap", contract });

/**
 * The mainnet contracts that take USTRY, found on 24 December 2026 in the
 * registry of api.stellarindex.io and, for lending pools, by asking each one
 * for its reserve list. See docs/market.md.
 */
export const VENUES: Venue[] = [
  lending("CDMAVJPFXPADND3YRL4BSM3AKZWCTFMX27GLLXCML3PD62HEQS5FPVAI"),
  lending("CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS"),
  lending("CAE7QVOMBLZ53CDRGK3UNRRHG5EZ5NQA7HHTFASEMYBWHG6MDFZTYHXC"),
  lending("CCH3BNZWTTBB2AKX6NT5OGKQSWP4UNBIKRTRMRDKKJLPMFKULHQZC3XD"),
  lending("CBNR7PYFY775UG7W37B4OJG2OBBUKLFW6VIBHFDKKLR2HECPRMRZMDK3"),
  lending("CB4OFHAY2TAEYUVPOJS36S657C6NYMSIFUNCCA5AHYT46Y5XUID3O2ED"),
  lending("CALRF5I2OCJCU577R6MZBCY5IIXNMAAG6PNMN7GUKEYIXBJCJN2FJRVI"),
  lending("CADR6Q2UOCDJAGXMAB2E6SRT35STLZ2IGLZUCXJQG7TC2LNKCU5RTQVY"),
  lending("CAUTPSQDAJEUV5XEU3EXFVYRGDJLEJGVTFJCFZCSPTDCREAMZ573VF4D"),
  lending("CDL3VILEP75UJCR5DK4BFLOUYSRFRHYRFSEWRGKDV366UH4QOCFA2GNN"),
  lending("CBXRNDQMAJFG4VUKMKFEMFS75UUXE2SPSNV4LEEFCSNBCN66PYRWBKXO"),
  swap("CCX2TYR4AQTPPMTZOIMP3YIBHAYLLSTXVP47PAGTL753PCQFSKV32MIA"),
  swap("CACX5646BHTJ3CMNDPDTQURAP5REOCUIICJWWQ26DVO3YYYG2UCKKWVY"),
  swap("CCBAK2F36ARUZ36WUGFI6NU5LQAYO67IN3I5QTB2V42DI42YYRIKWXEK"),
  swap("CB2I6JGVCWBGXQ4WAJOQQEAKEXXPURL4E2BPEW4NKVTUYYK7VPTDDTMN"),
  swap("CDM3E67MHCLMFXRDJWOIZRRYPKENH7CMARTOQBEZQQZVLQV52RVPMINA"),
  swap("CBMWU3574VFWNBNMNYAAH4OBT7DPB27URDW4BWIV7XAPQG6YYMJW2LSH"),
  swap("CDIXSYDR7S5OLT56JM7G5Y5LHH6NEFINZOE2YG2TJEXHHYWKLV3FDCCU"),
  swap("CA4NICD2AN45XPB3QVJ6MSULV764UZNKNJBLLTQWBJXEATJBVPE24ARR"),
  swap("CDOJ4AKGGZPUXB6BR42IDYQZTJZYUTW745W2775P3OIVNA2E7ECHPQEV"),
];

/** What Horizon's /assets says about one asset. */
export interface AssetRecord {
  balances: Record<"authorized" | "authorized_to_maintain_liabilities" | "unauthorized", string>;
  claimable_balances_amount: string;
  liquidity_pools_amount: string;
  contracts_amount: string;
}

export interface Reading {
  /** Dollars per bond, 8 decimals. */
  official: bigint;
  asset: AssetRecord;
  /** What each venue holds, 7 decimals. */
  held: { use: Use; amount: bigint }[];
  /** What each account holds, 7 decimals, in any order. Contracts are not accounts. */
  accounts: bigint[];
}

/** The recorded figures, in whole dollars. */
export interface MarketFigures {
  total: number;
  lending: number;
  swap: number;
  largestAccount: number;
  secondAccount: number;
  /** Every account but those two, together, and how many of them hold any. */
  otherAccounts: number;
  otherHolders: number;
  /** What is in no account and in no pool we list: other contracts and claimable balances. */
  elsewhere: number;
}

/** "1.0000001" to 10000001n. */
export function units(text: string): bigint {
  const match = /^(\d+)(?:\.(\d{1,7}))?$/.exec(text);
  if (!match) throw new Error(`not an amount: ${text}`);
  return BigInt(match[1]) * 10n ** 7n + BigInt((match[2] ?? "").padEnd(7, "0"));
}

export function supply(asset: AssetRecord): bigint {
  return [
    ...Object.values(asset.balances),
    asset.claimable_balances_amount,
    asset.liquidity_pools_amount,
    asset.contracts_amount,
  ].reduce((sum, amount) => sum + units(amount), 0n);
}

export function marketFigures({ official, asset, held, accounts }: Reading): MarketFigures {
  const dollars = (amount: bigint) => Number((amount * official) / 10n ** 15n);
  const inUse = (use: Use) =>
    held.filter((venue) => venue.use === use).reduce((sum, { amount }) => sum + amount, 0n);
  const holders = accounts.filter((amount) => amount > 0n).sort((a, b) => (a > b ? -1 : a < b ? 1 : 0));
  const [largest = 0n, second = 0n, ...others] = holders;
  const rest = others.reduce((sum, amount) => sum + amount, 0n);
  const all = supply(asset);
  const lent = inUse("lending");
  const swapped = inUse("swap") + units(asset.liquidity_pools_amount);
  return {
    total: dollars(all),
    lending: dollars(lent),
    swap: dollars(swapped),
    largestAccount: dollars(largest),
    secondAccount: dollars(second),
    otherAccounts: dollars(rest),
    otherHolders: others.length,
    elsewhere: dollars(all - lent - swapped - largest - second - rest),
  };
}

/** How far the live figures may be from the recorded ones, as a share. */
export const TOLERANCE = 0.15;
/** The README says that lending pools hold less than this, in dollars. */
export const LENDING_CEILING = 10_000;

/** The same for the second account and all the others: they are small, so one trade moves them more. */
export const SMALL_TOLERANCE = 0.5;

/** Why the recorded figures no longer hold. Empty when they do. */
export function drift(recorded: MarketFigures, live: MarketFigures): string[] {
  const within = (tolerance: number, names: readonly ("total" | "swap" | "largestAccount" | "secondAccount" | "otherAccounts")[]) =>
    names.flatMap((name) =>
      Math.abs(live[name] - recorded[name]) <= recorded[name] * tolerance
        ? []
        : [`${name}: recorded $${recorded[name]}, now $${live[name]}, more than ${tolerance * 100}% apart`],
    );
  const problems = [...within(TOLERANCE, ["total", "swap", "largestAccount"]), ...within(SMALL_TOLERANCE, ["secondAccount", "otherAccounts"])];
  if (live.lending >= LENDING_CEILING) {
    problems.push(`lending: now $${live.lending}, not under $${LENDING_CEILING}`);
  }
  return problems;
}
