/**
 * What happened on 22 February 2026, replayed. One trade moved the market price
 * of a real tokenized bond about 100 times, and a lending pool lent against it.
 * The numbers are the public record in docs/evidence/february-2026.json; what
 * they are and where they come from is in docs/february.md.
 *
 * The replay runs them through two rules: a lender that takes the market price
 * as it comes, and Potosí's own. No network. The contract test
 * contracts/vault/src/test/february.rs reads the same file and has to reach the
 * same figures.
 */
import record from "../../docs/evidence/february-2026.json";
import type { Address } from "./client";
import { ErrorCode, isPotosiError, type ErrorName, type PotosiError } from "./errors";
import { MockWorld, ORACLE_NAMES } from "./mock/world";
import { maxDebt } from "./pricing";
import { SCALE, mulDivFloor } from "./units";

const BORROWER: Address = "borrower";

function fact(id: string) {
  const found = record.facts.find((candidate) => candidate.id === id);
  if (found?.units === undefined) throw new Error(`the February record has no amount called ${id}`);
  return { units: BigInt(found.units), at: found.unix ?? 0 };
}

/** The three loans in order, each with the bonds locked since the one before. */
const LOANS = [
  { loan: "loan-1", bonds: ["bonds-1", "bonds-2", "bonds-3", "bonds-4", "bonds-5"] },
  { loan: "loan-2", bonds: ["bonds-6"] },
  { loan: "loan-3", bonds: ["bonds-7"], price: "xlm-0020" },
].map(({ loan, bonds, price }) => {
  const { units, at } = fact(loan);
  return {
    at,
    bonds: bonds.reduce((sum, id) => sum + fact(id).units, 0n),
    /** In dollars. USDC counts as one; the third loan was in XLM, at the price of the same feed. */
    asked: price === undefined ? units : mulDivFloor(units, fact(price).units, SCALE),
  };
});

const OFFICIAL = fact("official-value");
const PUSHED = fact("reading-0020");
const BACK = fact("reading-0025");

const sum = (values: bigint[]) => values.reduce((total, value) => total + value, 0n);

/** The record as the replay uses it. Amounts and prices have 7 decimals. */
export const FEBRUARY = {
  officialValue: OFFICIAL.units,
  priceBefore: fact("reading-0010").units,
  pushedPrice: PUSHED.units,
  bonds: sum(LOANS.map(({ bonds }) => bonds)),
  asked: LOANS.map(({ asked }) => asked),
} as const;

/**
 * The naive rule: the market price is believed, whatever it is. This is a model
 * of that rule in one line, not the code of any real lender. It uses Potosí's
 * own limit, so that the price is the only difference between the two.
 */
export function naiveLenderLends(asked: bigint, owed: bigint, bonds: bigint, marketPrice: bigint, limitBps: number): boolean {
  return owed + asked <= maxDebt(bonds, marketPrice, limitBps);
}

/** Potosí's rules at 00:20 that day, with these prices from its three sources. */
export function worldOfFebruary(sources: readonly [bigint, bigint, bigint]): MockWorld {
  const world = new MockWorld({
    seed: false,
    startTime: PUSHED.at,
    official: { nav: OFFICIAL.units, timestamp: OFFICIAL.at },
    bonds: { [BORROWER]: FEBRUARY.bonds },
  });
  publish(world, sources);
  return world;
}

/** The sources say this now, and nothing newer until the next call. */
function publish(world: MockWorld, sources: readonly [bigint, bigint, bigint]): void {
  ORACLE_NAMES.forEach((name, index) => world.tamperOracle(name, { price: sources[index], stalled: true }));
}

/** The market at 00:25, once the feed carried an ordinary price again. */
function marketReturns(world: MockWorld): void {
  world.advance(BACK.at - world.now());
  publish(world, [BACK.units, BACK.units, BACK.units]);
}

/** The world at the third and largest loan, every bond locked, for the Break It screen. */
export function largestLoan() {
  const world = worldOfFebruary([PUSHED.units, PUSHED.units, PUSHED.units]);
  world.advance(LOANS[2].at - world.now());
  deposit(world, FEBRUARY.bonds);
  return {
    world,
    borrower: BORROWER,
    asked: LOANS[2].asked,
    /** Moves to 00:25 and says what can be had then. */
    later: () => {
      marketReturns(world);
      return world.limit(BORROWER).available;
    },
  };
}

const deposit = (world: MockWorld, amount: bigint) => world.execute(BORROWER, { kind: "deposit", user: BORROWER, amount });

function mint(world: MockWorld, amount: bigint): PotosiError | null {
  try {
    world.execute(BORROWER, { kind: "mint", user: BORROWER, amount });
    return null;
  } catch (error) {
    if (isPotosiError(error)) return error;
    throw error;
  }
}

interface Refusal {
  errorName: ErrorName;
  code: number;
}

const refusalOf = (error: PotosiError | null): Refusal | null => (error === null ? null : { errorName: error.errorName, code: error.code });

export interface FebruaryReplay {
  /** True when every figure is the one the record expects. */
  passed: boolean;
  /** What did not match, in words. */
  problems: string[];
  officialValue: bigint;
  priceBefore: bigint;
  pushedPrice: bigint;
  loans: Array<{
    asked: bigint;
    /** All the bonds locked by then. */
    bonds: bigint;
    /** What the naive lender hands over. */
    naive: bigint;
    /** What Potosí hands over, and its refusal. */
    potosi: bigint;
    refusal: Refusal | null;
  }>;
  naiveLent: bigint;
  potosiLent: bigint;
  /** What all the bonds were worth at the official value with its accrual. */
  bondsWorth: bigint;
  /** What the naive lender handed over beyond that. */
  naiveShortfall: bigint;
  /** If only one of Potosí's three sources had carried the pushed price. */
  oneSource: { price: bigint | null; limit: bigint; refusal: Refusal | null };
  /** Five minutes later, with the market back: getting dollars works again. */
  later: { price: bigint | null; lent: bigint };
}

/** The whole replay. Pure and without a network. */
export function replayFebruary(): FebruaryReplay {
  const world = worldOfFebruary([PUSHED.units, PUSHED.units, PUSHED.units]);
  let bonds = 0n;
  let naiveLent = 0n;
  const loans = LOANS.map((loan) => {
    world.advance(loan.at - world.now());
    deposit(world, loan.bonds);
    bonds += loan.bonds;
    const naive = naiveLenderLends(loan.asked, naiveLent, bonds, PUSHED.units, world.price().maxLtvBps) ? loan.asked : 0n;
    naiveLent += naive;
    const refusal = refusalOf(mint(world, loan.asked));
    return { asked: loan.asked, bonds, naive, potosi: refusal === null ? loan.asked : 0n, refusal };
  });
  const bondsWorth = mulDivFloor(bonds, world.price().navAccrued, SCALE);

  // The same moment, had only the first source been pushed.
  const mixed = worldOfFebruary([PUSHED.units, OFFICIAL.units, OFFICIAL.units]);
  mixed.advance(world.now() - mixed.now());
  deposit(mixed, bonds);
  const { available: limit } = mixed.limit(BORROWER);
  const oneSource = { price: mixed.price().mintPrice, limit, refusal: refusalOf(mint(mixed, naiveLent)) };

  marketReturns(world);
  const { available } = world.limit(BORROWER);
  const later = { price: world.price().mintPrice, lent: mint(world, available) === null ? available : 0n };

  const figures = {
    bonds,
    naiveLent,
    bondsWorth,
    naiveShortfall: naiveLent - bondsWorth,
    potosiLent: sum(loans.map(({ potosi }) => potosi)),
    oneSourcePrice: oneSource.price ?? 0n,
    oneSourceLimit: oneSource.limit,
    laterPrice: later.price ?? 0n,
    laterLent: later.lent,
  };
  const expected: Record<keyof typeof figures, string> = record.expected;
  const problems = (Object.keys(figures) as Array<keyof typeof figures>)
    .filter((name) => `${figures[name]}` !== expected[name])
    .map((name) => `${name} is ${figures[name]}, and the record expects ${expected[name]}`);
  loans.forEach(({ asked, naive, refusal }, index) => {
    if (naive !== asked) problems.push(`the naive lender did not give loan ${index + 1}`);
    if (refusal?.code !== ErrorCode.NotEnoughOracles) problems.push(`Potosí did not refuse loan ${index + 1} with NotEnoughOracles`);
  });
  if (oneSource.refusal?.code !== ErrorCode.AboveLimit) problems.push("with one pushed source Potosí did not refuse with AboveLimit");

  return {
    passed: problems.length === 0,
    problems,
    officialValue: OFFICIAL.units,
    priceBefore: FEBRUARY.priceBefore,
    pushedPrice: PUSHED.units,
    loans,
    naiveLent,
    potosiLent: figures.potosiLent,
    bondsWorth,
    naiveShortfall: figures.naiveShortfall,
    oneSource,
    later,
  };
}
