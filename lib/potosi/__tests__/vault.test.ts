import { describe, expect, it } from "vitest";
import { MockClient } from "../mock/client";
import { DEMO_EPOCH, FAUCET_AMOUNT, INITIAL_NAV, MockWorld, VAULT_ADDRESS } from "../mock/world";
import { DEFAULT_PARAMS as P, HOUR } from "../params";
import { navAccrued, redeemQuote } from "../pricing";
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

  it("rejects repaying more than is owed, more than the balance, and zero", () => {
    const world = aliceWithCollateral();
    world.execute("alice", { kind: "mint", user: "alice", amount: units(500) });
    expectReject(() => world.execute("alice", { kind: "repay", user: "alice", amount: units(500) + 1n }), "RepayExceedsDebt");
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
  it("pays the official value minus exactly 0.20%, and the bonds go to the reserve", () => {
    const world = worldWithAlice();
    const receipt = world.execute("alice", { kind: "sell", user: "alice", bondAmount: units(1_000) });
    expect(receipt.effects).toMatchObject({
      bondDelta: -units(1_000),
      ptsiDelta: 10_828_300_000n, // 1,085.00 - 2.17
      fee: 21_700_000n,
      feeAsset: "PTSI",
      debtDelta: 0n,
    });
    expect(world.reserve()).toBe(units(1_000));
    expect(world.health().bondsHeld).toBe(units(1_000));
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

  it("takes from the position with the lowest coverage once the reserve is empty", () => {
    const world = worldWithAlice();
    world.faucet("bob");
    world.faucet("carol");
    world.execute("alice", { kind: "deposit", user: "alice", amount: units(1_000) });
    world.execute("alice", { kind: "pay", user: "alice", to: "carol", amount: units(900) }); // coverage 1.21
    world.execute("bob", { kind: "deposit", user: "bob", amount: units(1_000) });
    world.execute("bob", { kind: "mint", user: "bob", amount: units(300) }); // coverage 3.6

    const price = world.price().navAccrued;
    const quote = redeemQuote(units(100), price, P);
    world.execute("carol", { kind: "redeem", caller: "carol", ptsiAmount: units(100) });

    const alice = world.position("alice");
    expect(alice.collateral).toBe(units(1_000) - quote.gross);
    expect(alice.debt).toBe(units(900) - (quote.gross * price) / 10_000_000n);
    expect(world.position("bob")).toMatchObject({ collateral: units(1_000), debt: units(300) });
    expect(world.balances("carol").bond).toBe(FAUCET_AMOUNT + quote.out);
    expect(world.reserve()).toBe(quote.fee);
    const health = world.health();
    expect(health.bondsHeld).toBe(health.bondsExpected);
  });

  it("is rejected when there are not enough bonds behind the PTSI being redeemed", () => {
    const world = worldWithAlice();
    world.execute("alice", { kind: "deposit", user: "alice", amount: units(100) });
    world.execute("alice", { kind: "mint", user: "alice", amount: units(90) });
    world.execute("alice", { kind: "repay", user: "alice", amount: units(90) });
    world.execute("alice", { kind: "sell", user: "alice", bondAmount: units(10) });
    world.issuerClawback(units(10));
    world.execute("alice", { kind: "sync_freeze", user: "alice" });
    // The reserve was wiped by the clawback and no position owes anything.
    expectReject(() => world.execute("alice", { kind: "redeem", caller: "alice", ptsiAmount: units(5) }), "NotEnoughBacking");
    expect(world.balances("alice").ptsi).toBeGreaterThan(units(5));
  });

  it("keeps working when the data is stale and when the oracles disagree", () => {
    const world = worldWithAlice();
    world.execute("alice", { kind: "sell", user: "alice", bondAmount: units(1_000) });
    world.setReporterHalted(true);
    world.advance(100 * HOUR);
    world.tamperOracle("Reflector", { failing: true });
    world.tamperOracle("RedStone", { failing: true });
    expect(world.price().mintPrice).toBeNull();
    const receipt = world.execute("alice", { kind: "redeem", caller: "alice", ptsiAmount: units(100) });
    expect(receipt.effects.bondDelta).toBeGreaterThan(0n);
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
