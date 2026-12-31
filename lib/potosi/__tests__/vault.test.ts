import { describe, expect, it } from "vitest";
import { MockClient } from "../mock/client";
import { DEMO_EPOCH, FAUCET_AMOUNT, INITIAL_NAV, MockWorld, VAULT_ADDRESS } from "../mock/world";
import { DEFAULT_PARAMS as P, HOUR } from "../params";
import { navAccrued, redeemQuote } from "../pricing";
import type { PotosiError } from "../errors";
import { expectReject, units, worldWithAlice } from "./helpers";

// At the demo start the official price is 1.0850000 and one hour old.
// 1,000 bonds are worth 1,085.00 and the limit is 90%: 976.50 PTSI.
const LIMIT_1000 = 9_765_000_000n;

function aliceWithCollateral(bonds = 1_000): MockWorld {
  const world = worldWithAlice();
  world.execute("alice", { kind: "deposit", user: "alice", amount: units(bonds) });
  return world;
}

describe("the demo account", () => {
  it("gets test bonds from the faucet once", () => {
    const world = worldWithAlice();
    expect(world.balances("alice")).toEqual({ bond: FAUCET_AMOUNT, ptsi: 0n });
    expectReject(() => world.faucet("alice"), "FaucetCapReached");
  });

  it("gets them in parts up to the faucet's cap, as the bond contract counts them", () => {
    const world = new MockWorld({ seed: false });
    world.faucet("bob", units(1_000));
    world.faucet("bob", FAUCET_AMOUNT - units(1_000));
    expect(world.balances("bob").bond).toBe(FAUCET_AMOUNT);
    expectReject(() => world.faucet("bob", 1n), "FaucetCapReached");
  });

  it("starts with an empty, active position", () => {
    const world = worldWithAlice();
    expect(world.position("alice")).toEqual({ collateral: 0n, debt: 0n, state: "active" });
    expect(world.limit("alice")).toMatchObject({ maxDebt: 0n, available: 0n, overLimit: false });
  });
});

describe("rule 1: deposit and mint", () => {
  it("moves bonds into the vault on deposit", () => {
    const world = worldWithAlice();
    const receipt = world.execute("alice", { kind: "deposit", user: "alice", amount: units(1_000) });
    expect(receipt.effects).toMatchObject({ bondDelta: -units(1_000), collateralDelta: units(1_000), debtDelta: 0n });
    expect(receipt.simulated).toBe(true);
    expect(receipt.hash.startsWith("sim-")).toBe(true);
    expect(world.balances("alice").bond).toBe(units(9_000));
    expect(world.health()).toMatchObject({ bondsExpected: units(1_000), bondsHeld: units(1_000), shortfall: 0n });
  });

  it("rejects a deposit of zero, a negative amount and more than the balance", () => {
    const world = worldWithAlice();
    expectReject(() => world.execute("alice", { kind: "deposit", user: "alice", amount: 0n }), "InvalidAmount");
    expectReject(() => world.execute("alice", { kind: "deposit", user: "alice", amount: -1n }), "InvalidAmount");
    expectReject(
      () => world.execute("alice", { kind: "deposit", user: "alice", amount: FAUCET_AMOUNT + 1n }),
      "InsufficientBalance",
    );
    expect(world.balances("alice").bond).toBe(FAUCET_AMOUNT);
  });

  it("mints exactly at the limit", () => {
    const world = aliceWithCollateral();
    expect(world.limit("alice").maxDebt).toBe(LIMIT_1000);
    const receipt = world.execute("alice", { kind: "mint", user: "alice", amount: LIMIT_1000 });
    expect(receipt.effects).toMatchObject({ ptsiDelta: LIMIT_1000, debtDelta: LIMIT_1000, priceUsed: INITIAL_NAV });
    expect(world.limit("alice")).toMatchObject({ available: 0n, overLimit: false });
  });

  it("rejects one unit above the limit and changes nothing", () => {
    const world = aliceWithCollateral();
    expectReject(() => world.execute("alice", { kind: "mint", user: "alice", amount: LIMIT_1000 + 1n }), "AboveLimit");
    expect(world.position("alice").debt).toBe(0n);
    expect(world.balances("alice").ptsi).toBe(0n);
  });

  it("counts existing debt against the limit", () => {
    const world = aliceWithCollateral();
    world.execute("alice", { kind: "mint", user: "alice", amount: LIMIT_1000 - 1n });
    world.execute("alice", { kind: "mint", user: "alice", amount: 1n });
    expectReject(() => world.execute("alice", { kind: "mint", user: "alice", amount: 1n }), "AboveLimit");
  });

  it("rejects minting zero, a negative amount, or without collateral", () => {
    const world = worldWithAlice();
    expectReject(() => world.execute("alice", { kind: "mint", user: "alice", amount: 0n }), "InvalidAmount");
    expectReject(() => world.execute("alice", { kind: "mint", user: "alice", amount: -5n }), "InvalidAmount");
    expectReject(() => world.execute("alice", { kind: "mint", user: "alice", amount: 1n }), "AboveLimit");
  });

  it("rounds the limit down at 7 decimals", () => {
    const world = worldWithAlice();
    world.execute("alice", { kind: "deposit", user: "alice", amount: 2n });
    // 2 units x 1.085 x 90% = 1.953 units: only 1 unit can be minted.
    expect(world.limit("alice").maxDebt).toBe(1n);
    expectReject(() => world.execute("alice", { kind: "mint", user: "alice", amount: 2n }), "AboveLimit");
    world.execute("alice", { kind: "mint", user: "alice", amount: 1n });
    expect(world.position("alice").debt).toBe(1n);
  });

  it("only lets the owner act on a position", () => {
    const world = aliceWithCollateral();
    for (const operation of [
      { kind: "deposit", user: "alice", amount: 1n },
      { kind: "mint", user: "alice", amount: 1n },
      { kind: "repay", user: "alice", amount: 1n },
      { kind: "withdraw", user: "alice", amount: 1n },
      { kind: "pay", user: "alice", to: "mallory", amount: 1n },
      { kind: "send", user: "alice", to: "mallory", amount: 1n },
      { kind: "sell", user: "alice", bondAmount: units(1) },
    ] as const) {
      expectReject(() => world.execute("mallory", operation), "NotAuthorized");
    }
    expectReject(() => world.execute("mallory", { kind: "redeem", caller: "alice", ptsiAmount: 1n }), "NotAuthorized");
  });
});

describe("repay and withdraw", () => {
  it("repays part and then all of the debt", () => {
    const world = aliceWithCollateral();
    world.execute("alice", { kind: "mint", user: "alice", amount: units(500) });
    world.execute("alice", { kind: "repay", user: "alice", amount: units(200) });
    expect(world.position("alice").debt).toBe(units(300));
    world.execute("alice", { kind: "repay", user: "alice", amount: units(300) });
    expect(world.position("alice").debt).toBe(0n);
    expect(world.balances("alice").ptsi).toBe(0n);
    expect(world.ptsiSupply()).toBe(0n);
  });

  it("takes what is owed when more is offered, and refuses more than the balance, zero, and any amount without a debt", () => {
    const world = aliceWithCollateral();
    world.execute("alice", { kind: "mint", user: "alice", amount: units(500) });
    const other = aliceWithCollateral();
    other.execute("alice", { kind: "mint", user: "alice", amount: units(500) });
    other.execute("alice", { kind: "repay", user: "alice", amount: units(500) + 1n });
    expect(other.position("alice").debt).toBe(0n);
    expect(other.balances("alice").ptsi).toBe(0n);
    expectReject(() => other.execute("alice", { kind: "repay", user: "alice", amount: 1n }), "RepayExceedsDebt");
    expectReject(() => world.execute("alice", { kind: "repay", user: "alice", amount: 0n }), "InvalidAmount");
    world.execute("alice", { kind: "pay", user: "alice", to: "bob", amount: units(100) });
    world.execute("alice", { kind: "repay", user: "alice", amount: units(500) });
    // Alice now owes 100 but holds no PTSI: bob received them.
    expectReject(() => world.execute("alice", { kind: "repay", user: "alice", amount: units(100) }), "InsufficientBalance");
  });

  it("withdraws everything when nothing is owed", () => {
    const world = aliceWithCollateral();
    world.execute("alice", { kind: "withdraw", user: "alice", amount: units(1_000) });
    expect(world.position("alice").collateral).toBe(0n);
    expect(world.balances("alice").bond).toBe(FAUCET_AMOUNT);
  });

  it("withdraws down to exactly what still covers the debt, and not one unit more", () => {
    const world = aliceWithCollateral();
    world.execute("alice", { kind: "mint", user: "alice", amount: 4_882_500_000n }); // 488.25 = limit of 500 bonds
    expectReject(() => world.execute("alice", { kind: "withdraw", user: "alice", amount: units(500) + 1n }), "AboveLimit");
    world.execute("alice", { kind: "withdraw", user: "alice", amount: units(500) });
    expect(world.position("alice").collateral).toBe(units(500));
    expectReject(() => world.execute("alice", { kind: "withdraw", user: "alice", amount: 1n }), "AboveLimit");
  });

  it("rejects withdrawing more than was deposited, zero and negative amounts", () => {
    const world = aliceWithCollateral();
    expectReject(() => world.execute("alice", { kind: "withdraw", user: "alice", amount: units(1_000) + 1n }), "InsufficientCollateral");
    expectReject(() => world.execute("alice", { kind: "withdraw", user: "alice", amount: 0n }), "InvalidAmount");
    expectReject(() => world.execute("alice", { kind: "withdraw", user: "alice", amount: -1n }), "InvalidAmount");
  });
});

describe("sending dollars that one holds", () => {
  /** alice with 1,000 bonds locked, 500 owed and 500 in her wallet. */
  function holder() {
    const world = aliceWithCollateral();
    world.execute("alice", { kind: "mint", user: "alice", amount: units(500) });
    return world;
  }
  const send = (to: string, amount: bigint) => ({ kind: "send", user: "alice", to, amount }) as const;

  it("moves exactly that from one wallet to the other, and no debt, bond or supply with it", () => {
    const world = holder();
    world.execute("alice", { kind: "pay", user: "alice", to: "bob", amount: units(7) });
    const before = { position: world.position("alice"), bonds: world.balances("alice").bond, supply: world.ptsiSupply(), health: world.health() };
    const receipt = world.execute("alice", send("bob", units(120)));
    expect(receipt.effects).toEqual({
      subject: "alice", bondDelta: 0n, ptsiDelta: -units(120), collateralDelta: 0n, debtDelta: 0n,
      fee: 0n, feeAsset: null, priceUsed: null, paidTo: "bob", paidAmount: units(120),
    });
    expect([world.balances("alice").ptsi, world.balances("bob").ptsi]).toEqual([units(380), units(127)]);
    expect({ position: world.position("alice"), bonds: world.balances("alice").bond, supply: world.ptsiSupply(), health: world.health() }).toEqual(before);
    expect(world.position("bob")).toMatchObject({ collateral: 0n, debt: 0n });
  });

  it("never sends more than the wallet holds, however much could be borrowed", () => {
    const world = holder();
    expect(world.limit("alice").available).toBeGreaterThan(units(400));
    expectReject(() => world.execute("alice", send("bob", units(500) + 1n)), "InsufficientBalance");
    expect([world.balances("alice").ptsi, world.balances("bob").ptsi, world.history().length]).toEqual([units(500), 0n, 2]);
    world.execute("alice", send("bob", units(500)));
    expect([world.balances("alice").ptsi, world.balances("bob").ptsi]).toEqual([0n, units(500)]);
    expectReject(() => world.execute("alice", send("bob", 1n)), "InsufficientBalance");
  });

  it("refuses oneself, nobody, the vault, and nothing at all", () => {
    const world = holder();
    for (const to of ["alice", "", "  ", VAULT_ADDRESS]) expectReject(() => world.execute("alice", send(to, 1n)), "InvalidRecipient");
    for (const amount of [0n, -1n]) expectReject(() => world.execute("alice", send("bob", amount)), "InvalidAmount");
    expect(world.balances("alice").ptsi).toBe(units(500));
  });

  it("needs no price and no permission of the vault, as a token's transfer does not", () => {
    const world = holder();
    world.issuerFreeze("alice");
    world.issuerFreeze(VAULT_ADDRESS);
    world.adminSetExitOnly(true);
    world.setReporterHalted(true);
    world.advance(30 * 24 * 3_600);
    expect(world.price()).toMatchObject({ sellPrice: null, maxLtvBps: 0 });
    world.execute("alice", send("bob", units(1)));
    expect(world.balances("bob").ptsi).toBe(units(1));
  });
});

describe("rule 2: pay a third party in one step", () => {
  it("mints against collateral and delivers to the recipient", () => {
    const world = aliceWithCollateral();
    const receipt = world.execute("alice", { kind: "pay", user: "alice", to: "supplier", amount: units(250) });
    expect(receipt.effects).toMatchObject({ debtDelta: units(250), ptsiDelta: 0n, paidTo: "supplier", paidAmount: units(250) });
    expect(world.balances("supplier").ptsi).toBe(units(250));
    expect(world.balances("alice").ptsi).toBe(0n);
  });

  it("rejects a payment without enough collateral, and nothing moves", () => {
    const world = aliceWithCollateral();
    expectReject(() => world.execute("alice", { kind: "pay", user: "alice", to: "supplier", amount: LIMIT_1000 + 1n }), "AboveLimit");
    expect(world.balances("supplier").ptsi).toBe(0n);
    expect(world.position("alice").debt).toBe(0n);
    const empty = worldWithAlice();
    expectReject(() => empty.execute("alice", { kind: "pay", user: "alice", to: "supplier", amount: 1n }), "AboveLimit");
  });

  it("pays exactly at the limit", () => {
    const world = aliceWithCollateral();
    world.execute("alice", { kind: "pay", user: "alice", to: "supplier", amount: LIMIT_1000 });
    expect(world.balances("supplier").ptsi).toBe(LIMIT_1000);
  });

  it("rejects an empty recipient, the vault as recipient and a zero amount", () => {
    const world = aliceWithCollateral();
    expectReject(() => world.execute("alice", { kind: "pay", user: "alice", to: "  ", amount: 1n }), "InvalidRecipient");
    expectReject(() => world.execute("alice", { kind: "pay", user: "alice", to: VAULT_ADDRESS, amount: 1n }), "InvalidRecipient");
    expectReject(() => world.execute("alice", { kind: "pay", user: "alice", to: "supplier", amount: 0n }), "InvalidAmount");
  });
});

describe("rule 2: sell the bond to the vault", () => {
  it("pays the mint price minus exactly 0.20%, and the bonds go to the reserve", () => {
    const world = worldWithAlice();
    // One hour after the report the accrual price is 1.0850036; the oracle median is still 1.0850000.
    expect(world.price()).toMatchObject({ navAccrued: 10_850_036n, mintPrice: 10_850_000n });
    const receipt = world.execute("alice", { kind: "sell", user: "alice", bondAmount: units(1_000) });
    expect(receipt.effects).toMatchObject({
      bondDelta: -units(1_000),
      ptsiDelta: 10_828_300_000n, // 1,085 x 0.998
      fee: 21_700_000n,
      feeAsset: "PTSI",
      debtDelta: 0n,
      priceUsed: 10_850_000n,
    });
    expect(world.reserve()).toBe(units(1_000));
    expect(world.health().bondsHeld).toBe(units(1_000));
  });

  it("never pays more than a redemption charges, so selling and redeeming straight back always loses both fees", () => {
    for (const bonds of [units(1_000), units(1), 7n, 3n, 123_456_789n]) {
      const world = worldWithAlice();
      const sold = world.execute("alice", { kind: "sell", user: "alice", bondAmount: bonds });
      expect(sold.effects.priceUsed).toBe(world.price().sellPrice);
      const got = sold.effects.ptsiDelta;
      let back = 0n;
      try {
        const redeemed = world.execute("alice", { kind: "redeem", caller: "alice", ptsiAmount: got });
        expect(redeemed.effects.priceUsed).toBe(world.price().redeemPrice);
        expect(redeemed.effects.priceUsed).toBeGreaterThanOrEqual(sold.effects.priceUsed as bigint);
        back = redeemed.effects.bondDelta;
      } catch (error) {
        expect((error as PotosiError).errorName).toBe("AmountTooSmall");
      }
      expect(back).toBeLessThan(bonds);
    }
  });

  it("still needs healthy data: stale or disputed prices stop a sale", () => {
    const stale = worldWithAlice();
    stale.setReporterHalted(true);
    stale.advance(97 * HOUR);
    expectReject(() => stale.execute("alice", { kind: "sell", user: "alice", bondAmount: units(1) }), "StalePrice");
    const disputed = worldWithAlice();
    disputed.tamperOracle("Reflector", { failing: true });
    disputed.tamperOracle("RedStone", { failing: true });
    expectReject(() => disputed.execute("alice", { kind: "sell", user: "alice", bondAmount: units(1) }), "NotEnoughOracles");
  });

  it("rejects selling zero and more than the balance, and rounds one unit down", () => {
    const world = worldWithAlice();
    expectReject(() => world.execute("alice", { kind: "sell", user: "alice", bondAmount: 0n }), "InvalidAmount");
    expectReject(() => world.execute("alice", { kind: "sell", user: "alice", bondAmount: FAUCET_AMOUNT + 1n }), "InsufficientBalance");
    // 1 unit of bond is worth 1.08 units of PTSI after the fee: exactly 1 is paid.
    expect(world.execute("alice", { kind: "sell", user: "alice", bondAmount: 1n }).effects.ptsiDelta).toBe(1n);
  });
});

describe("rule 5: redemption", () => {
  it("swaps PTSI for bonds at the accrual price minus exactly 0.10%, from the reserve first", () => {
    const world = worldWithAlice();
    world.execute("alice", { kind: "sell", user: "alice", bondAmount: units(1_000) });
    const price = navAccrued(INITIAL_NAV, HOUR, P);
    const quote = redeemQuote(units(100), price, P);
    const receipt = world.execute("alice", { kind: "redeem", caller: "alice", ptsiAmount: units(100) });
    expect(receipt.effects).toMatchObject({ ptsiDelta: -units(100), bondDelta: quote.out, fee: quote.fee, feeAsset: "BOND", priceUsed: price });
    // The fee stays in the reserve.
    expect(world.reserve()).toBe(units(1_000) - quote.out);
    expect(world.health()).toMatchObject({ bondsExpected: world.health().bondsHeld, shortfall: 0n });
  });

  it("rejects redeeming without PTSI, zero, and an amount that rounds to nothing", () => {
    const world = worldWithAlice();
    world.execute("alice", { kind: "sell", user: "alice", bondAmount: units(1_000) });
    expectReject(() => world.execute("bob", { kind: "redeem", caller: "bob", ptsiAmount: units(1) }), "InsufficientBalance");
    expectReject(() => world.execute("alice", { kind: "redeem", caller: "alice", ptsiAmount: 0n }), "InvalidAmount");
    expectReject(() => world.execute("alice", { kind: "redeem", caller: "alice", ptsiAmount: 1n }), "AmountTooSmall");
    const balance = world.balances("alice").ptsi;
    expectReject(() => world.execute("alice", { kind: "redeem", caller: "alice", ptsiAmount: balance + 1n }), "InsufficientBalance");
  });

  // alice owes 900 against 1,000 bonds (83% of their value); bob owes 300 (28%); carol holds 900 PTSI.
  function emptyReserveWorld(): MockWorld {
    const world = worldWithAlice();
    world.faucet("bob");
    world.faucet("carol");
    world.execute("alice", { kind: "deposit", user: "alice", amount: units(1_000) });
    world.execute("alice", { kind: "pay", user: "alice", to: "carol", amount: units(900) });
    world.execute("bob", { kind: "deposit", user: "bob", amount: units(1_000) });
    world.execute("bob", { kind: "mint", user: "bob", amount: units(300) });
    return world;
  }
  const redeemFrom = (world: MockWorld, target: string, ptsiAmount = units(100)) =>
    world.execute("carol", { kind: "redeem_from", caller: "carol", ptsiAmount, target });

  it("a plain redemption uses the reserve only", () => {
    const world = emptyReserveWorld();
    expect(world.reserve()).toBe(0n);
    expectReject(() => world.execute("carol", { kind: "redeem", caller: "carol", ptsiAmount: units(100) }), "NotEnoughBacking");
    expect(world.position("alice")).toMatchObject({ collateral: units(1_000), debt: units(900) });
    expect(world.balances("carol")).toEqual({ bond: FAUCET_AMOUNT, ptsi: units(900) });
  });

  it("redeem_from takes what the reserve cannot cover from a position owing more than 80% of its collateral value", () => {
    const world = emptyReserveWorld();
    const price = world.price().navAccrued;
    const quote = redeemQuote(units(100), price, P);
    redeemFrom(world, "alice");

    const alice = world.position("alice");
    expect(alice.collateral).toBe(units(1_000) - quote.gross);
    expect(alice.debt).toBe(units(900) - (quote.gross * price) / 10_000_000n);
    expect(world.position("bob")).toMatchObject({ collateral: units(1_000), debt: units(300) });
    expect(world.balances("carol")).toEqual({ bond: FAUCET_AMOUNT + quote.out, ptsi: units(800) });
    expect(world.reserve()).toBe(quote.fee);
    const health = world.health();
    expect(health.bondsHeld).toBe(health.bondsExpected);
  });

  it("redeem_from rejects a position at or below 80%, exactly at the boundary", () => {
    const world = emptyReserveWorld();
    expectReject(() => redeemFrom(world, "bob"), "TargetNotEligible");
    expectReject(() => redeemFrom(world, "nobody"), "TargetNotEligible");

    // dave owes exactly 80% of his collateral's value (rounded down): not eligible. One unit more: eligible.
    world.faucet("dave");
    world.execute("dave", { kind: "deposit", user: "dave", amount: units(1_000) });
    const price = world.price().navAccrued;
    const threshold = (units(1_000) * price * 8_000n) / (10_000_000n * 10_000n);
    world.execute("dave", { kind: "mint", user: "dave", amount: threshold });
    expectReject(() => redeemFrom(world, "dave"), "TargetNotEligible");
    world.execute("dave", { kind: "mint", user: "dave", amount: 1n });
    redeemFrom(world, "dave");
    expect(world.position("dave").debt).toBeLessThan(threshold);
  });

  it("redeem_from is refused while the reserve can cover the amount, and uses the reserve first when it cannot", () => {
    const world = emptyReserveWorld();
    world.execute("bob", { kind: "sell", user: "bob", bondAmount: units(50) });
    const price = world.price().navAccrued;
    // 50 bonds in the reserve cover a redemption of 50 PTSI (about 46 bonds).
    expectReject(() => redeemFrom(world, "alice", units(50)), "ReserveSufficient");
    world.execute("carol", { kind: "redeem", caller: "carol", ptsiAmount: units(50) });

    // What is left of the reserve is used first; only the rest comes from alice.
    const reserve = world.reserve();
    const quote = redeemQuote(units(100), price, P);
    expect(reserve).toBeLessThan(quote.gross);
    redeemFrom(world, "alice");
    const rest = quote.gross - reserve;
    expect(world.position("alice")).toMatchObject({
      collateral: units(1_000) - rest,
      debt: units(900) - (rest * price) / 10_000_000n,
    });
    expect(world.reserve()).toBe(quote.fee);
    expect(world.health().bondsHeld).toBe(world.health().bondsExpected);
  });

  it("redeem_from rejects a frozen position, a wrong signer and more than the position's debt is worth", () => {
    const world = emptyReserveWorld();
    expectReject(
      () => world.execute("mallory", { kind: "redeem_from", caller: "carol", ptsiAmount: units(1), target: "alice" }),
      "NotAuthorized",
    );
    world.execute("alice", { kind: "pay", user: "alice", to: "bob", amount: units(50) });
    // 950 PTSI of debt cannot absorb a redemption of 1,100.
    expectReject(() => world.execute("bob", { kind: "redeem_from", caller: "bob", ptsiAmount: units(350), target: "bob" }), "TargetNotEligible");
    world.execute("bob", { kind: "pay", user: "bob", to: "carol", amount: units(200) });
    expectReject(() => redeemFrom(world, "alice", units(1_100)), "NotEnoughBacking");
    world.issuerFreeze("alice");
    expectReject(() => redeemFrom(world, "alice"), "TargetNotEligible");
    expect(world.position("alice").debt).toBe(units(950));
  });

  it("is rejected when there are not enough bonds behind the PTSI being redeemed", () => {
    const world = worldWithAlice();
    world.execute("alice", { kind: "deposit", user: "alice", amount: units(100) });
    world.execute("alice", { kind: "mint", user: "alice", amount: units(90) });
    world.execute("alice", { kind: "repay", user: "alice", amount: units(90) });
    world.execute("alice", { kind: "sell", user: "alice", bondAmount: units(10) });
    world.issuerClawback(units(10));
    world.execute("alice", { kind: "sync_freeze", user: "alice" });
    expectReject(() => world.execute("alice", { kind: "redeem", caller: "alice", ptsiAmount: units(5) }), "UnbookedLoss");
    world.adminWriteOffLoss();
    // The reserve was wiped by the clawback and no position owes anything.
    expectReject(() => world.execute("alice", { kind: "redeem", caller: "alice", ptsiAmount: units(5) }), "NotEnoughBacking");
    expect(world.balances("alice").ptsi).toBeGreaterThan(units(5));
  });

  it("keeps working when the official value is too old to issue dollars", () => {
    const world = worldWithAlice();
    world.execute("alice", { kind: "sell", user: "alice", bondAmount: units(1_000) });
    world.setReporterHalted(true);
    world.advance(100 * HOUR);
    expect(world.price()).toMatchObject({ maxLtvBps: 0, sellPrice: null });
    const receipt = world.execute("alice", { kind: "redeem", caller: "alice", ptsiAmount: units(100) });
    expect(receipt.effects.bondDelta).toBeGreaterThan(0n);
  });

  it("gives no bonds when the oracles are silent or contradict the official value", () => {
    const world = worldWithAlice();
    world.execute("alice", { kind: "sell", user: "alice", bondAmount: units(1_000) });
    const before = world.balances("alice");
    const redeem = () => world.execute("alice", { kind: "redeem", caller: "alice", ptsiAmount: units(100) });
    const high = (INITIAL_NAV * 102n) / 100n;
    world.tamperOracle("Reflector", { price: high });
    world.tamperOracle("RedStone", { price: high });
    expect(world.price()).toMatchObject({ redeemPrice: null, redeemPriceError: "PriceDeviation" });
    expectReject(redeem, "PriceDeviation");
    world.tamperOracle("Reflector", { failing: true });
    world.tamperOracle("RedStone", { failing: true });
    expect(world.price()).toMatchObject({ redeemPrice: null, redeemPriceError: "NotEnoughOracles" });
    expectReject(redeem, "NotEnoughOracles");
    expect(world.balances("alice")).toEqual(before);
  });

  it("charges the higher of the official value and the market, and a sale pays the lower", () => {
    const world = worldWithAlice();
    world.execute("alice", { kind: "sell", user: "alice", bondAmount: units(1_000) });
    const accrued = world.price().navAccrued;
    const above = accrued + accrued / 250n; // 0.40%, inside the band
    for (const name of ["Reflector", "RedStone", "Chainlink"]) world.tamperOracle(name, { price: above });
    expect(world.price()).toMatchObject({ redeemPrice: above, sellPrice: accrued });
    const receipt = world.execute("alice", { kind: "redeem", caller: "alice", ptsiAmount: units(100) });
    expect(receipt.effects.priceUsed).toBe(above);
  });
});

describe("simulate", () => {
  it("previews the same effects as the real call without changing anything", () => {
    const world = aliceWithCollateral();
    const preview = world.simulate("alice", { kind: "mint", user: "alice", amount: units(100) });
    expect(world.position("alice").debt).toBe(0n);
    expect(world.history()).toHaveLength(1);
    const receipt = world.execute("alice", { kind: "mint", user: "alice", amount: units(100) });
    expect(receipt.effects).toEqual(preview);
  });

  it("previews the rejection too", () => {
    const world = aliceWithCollateral();
    expectReject(() => world.simulate("alice", { kind: "mint", user: "alice", amount: LIMIT_1000 + 1n }), "AboveLimit");
  });
});

describe("MockClient", () => {
  it("exposes the world through the PotosiClient interface", async () => {
    const world = worldWithAlice();
    const client = new MockClient(world, "alice");
    expect(client.mode).toBe("mock");
    await client.deposit("alice", units(1_000));
    await client.mint("alice", units(100));
    await client.pay("alice", "bob", units(50));
    await client.repay("alice", units(100));
    await client.sell("alice", units(10));
    await client.redeem("alice", units(5));
    expect(await client.position("alice")).toMatchObject({ collateral: units(1_000), debt: units(50) });
    expect((await client.balances("bob")).ptsi).toBe(units(50));
    expect((await client.limit("alice")).maxDebt).toBe(LIMIT_1000);
    expect((await client.price()).now).toBe(DEMO_EPOCH);
    expect((await client.health()).shortfall).toBe(0n);
    expect((await client.history()).map((r) => r.operation.kind)).toEqual(["deposit", "mint", "pay", "repay", "sell", "redeem"]);
    await client.withdraw("alice", units(900));
    expect((await client.position("alice")).collateral).toBe(units(100));
  });

  it("rejects with a PotosiError and signs only as its own key", async () => {
    const world = worldWithAlice();
    const client = new MockClient(world, "alice");
    await expect(client.mint("alice", 1n)).rejects.toMatchObject({ errorName: "AboveLimit", code: 4 });
    await expect(client.simulate({ kind: "mint", user: "alice", amount: 1n })).rejects.toMatchObject({ code: 4 });
    const mallory = client.as("mallory");
    expect(mallory.signer).toBe("mallory");
    await expect(mallory.withdraw("alice", 1n)).rejects.toMatchObject({ errorName: "NotAuthorized", code: 1 });
  });

  it("notifies subscribers on every change and stops after unsubscribing", () => {
    const world = worldWithAlice();
    let calls = 0;
    const unsubscribe = world.subscribe(() => (calls += 1));
    world.execute("alice", { kind: "deposit", user: "alice", amount: 1n });
    world.advance(60);
    expect(calls).toBe(2);
    unsubscribe();
    world.advance(60);
    expect(calls).toBe(2);
  });
});
