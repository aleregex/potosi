/**
 * A loan that passes the close line and is closed, on a simulated copy of the
 * rules. Nothing is shortened: the parameters are the ones of the deployed
 * contracts, and what moves faster is the simulated clock. The value falls by
 * the most that one report may, a day apart, until the loan is over the line.
 */
import type { Address, Balances, Position } from "./client";
import { closeLine } from "./close-line";
import { ErrorCode, isPotosiError, type ErrorName } from "./errors";
import { DEMO_EPOCH, MockWorld } from "./mock/world";
import { DAY } from "./params";
import { BPS, SCALE, mulDivCeil, mulDivFloor } from "./units";

const BORROWER: Address = "borrower";
const CLOSER: Address = "anybody";
const BONDS = 1_000n * SCALE;
/** More falls than this would mean that the rules changed. */
const MOST_REPORTS = 10;

/** One account before and after the closing, read from the ledger of the simulation. */
export interface Side {
  before: Balances & Position;
  after: Balances & Position;
}

export interface ClosingRun {
  /** What was borrowed: all that the limit allowed. */
  borrowed: bigint;
  bonds: bigint;
  priceBefore: bigint;
  priceAfter: bigint;
  /** How many official reports the fall took, a day apart. */
  reports: number;
  /** The line at the fallen price, and the debt over it. */
  line: bigint;
  delaySecs: number;
  /** What a second call got at once, before the delay was over. */
  early: { errorName: ErrorName; code: number } | null;
  /** What was paid for the loan, and the bonds that were given for it. */
  paid: bigint;
  seized: bigint;
  /** What those bonds are worth at the price of the closing, and how much more that is than what was paid. */
  seizedWorth: bigint;
  gained: bigint;
  borrower: Side;
  closer: Side;
}

const sideOf = (world: MockWorld, who: Address) => ({ ...world.balances(who), ...world.position(who) });

/** The whole case. Pure, and without a network. */
export function runClosing(): ClosingRun {
  const world = new MockWorld({ seed: false, startTime: DEMO_EPOCH });
  // Whoever closes has dollars of their own, from a loan far from its line.
  world.faucet(CLOSER);
  world.execute(CLOSER, { kind: "deposit", user: CLOSER, amount: 4n * BONDS });
  world.execute(CLOSER, { kind: "mint", user: CLOSER, amount: 2n * BONDS });
  world.faucet(BORROWER, BONDS);
  world.execute(BORROWER, { kind: "deposit", user: BORROWER, amount: BONDS });
  const borrowed = world.limit(BORROWER).available;
  world.execute(BORROWER, { kind: "mint", user: BORROWER, amount: borrowed });
  const priceBefore = priceOf(world);

  // The simulated issuer would report a growing value by itself.
  world.setReporterHalted(true);
  let reports = 0;
  while (!closeLine(world.position(BORROWER), priceOf(world), world.params).over) {
    if (reports === MOST_REPORTS) throw new Error("the loan did not pass the line");
    world.advance(DAY);
    const { nav } = world.price();
    world.reportNav(mulDivCeil(nav, BPS - BigInt(world.params.maxNavJumpBps), BPS), world.now());
    reports += 1;
  }

  const before = { borrower: sideOf(world, BORROWER), closer: sideOf(world, CLOSER) };
  const line = closeLine(before.borrower, priceOf(world), world.params).amount!;
  if (world.close(CLOSER, BORROWER).result !== "reported") throw new Error("the report was not made");
  const early = refusalOf(() => world.close(CLOSER, BORROWER));
  world.advance(world.params.closeDelaySecs);
  const closing = world.close(CLOSER, BORROWER);
  if (closing.result !== "closed") throw new Error("the loan was not closed");

  const { paid, seized, price: priceAfter } = closing;
  const seizedWorth = mulDivFloor(seized, priceAfter, SCALE);
  return {
    borrowed,
    bonds: BONDS,
    priceBefore,
    priceAfter,
    reports,
    line,
    delaySecs: world.params.closeDelaySecs,
    early,
    paid,
    seized,
    seizedWorth,
    gained: seizedWorth - paid,
    borrower: { before: before.borrower, after: sideOf(world, BORROWER) },
    closer: { before: before.closer, after: sideOf(world, CLOSER) },
  };
}

function priceOf(world: MockWorld): bigint {
  const { mintPrice } = world.price();
  if (mintPrice === null) throw new Error("the simulation has no price");
  return mintPrice;
}

function refusalOf(call: () => unknown): ClosingRun["early"] {
  try {
    call();
    return null;
  } catch (error) {
    if (isPotosiError(error)) return { errorName: error.errorName, code: ErrorCode[error.errorName] };
    throw error;
  }
}
