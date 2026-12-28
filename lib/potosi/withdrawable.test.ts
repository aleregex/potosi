import { describe, expect, it } from "vitest";
import { isPotosiError } from "./errors";
import { MockClient } from "./mock/client";
import { MockWorld } from "./mock/world";
import { SCALE } from "./units";
import { mostWithdrawable, offeredToWithdraw } from "./withdrawable";

const ME = "visitor";
const units = (whole: number) => BigInt(whole) * SCALE;
const position = { collateral: units(1_000), debt: units(500), state: "active" as const };
const price = { mintPrice: SCALE, maxLtvBps: 9_000 };
const health = { frozen: false, unbooked: 0n };

describe("the most bonds that can go back to the wallet", () => {
  it("is all of them without a debt, whatever the price", () => {
    expect(mostWithdrawable({ ...position, debt: 0n }, price, health)).toBe(units(1_000));
    expect(mostWithdrawable({ ...position, debt: 0n }, { mintPrice: null, maxLtvBps: 0 }, health)).toBe(units(1_000));
  });

  it("leaves what the debt needs, rounded up", () => {
    // 500 / 0.9 = 555.555..., so 555.5555556 stay.
    expect(mostWithdrawable(position, price, health)).toBe(4_444_444_444n);
  });

  it("is nothing when the debt needs them all or more", () => {
    expect(mostWithdrawable({ ...position, debt: units(900) }, price, health)).toBe(0n);
    expect(mostWithdrawable({ ...position, debt: units(950) }, price, health)).toBe(0n);
  });

  it.each([
    ["without a price", { mintPrice: null, maxLtvBps: 9_000 }, health, {}],
    ["with a price of zero", { mintPrice: 0n, maxLtvBps: 9_000 }, health, {}],
    ["with the limit at zero", { mintPrice: SCALE, maxLtvBps: 0 }, health, {}],
    ["while the vault is frozen", price, { frozen: true, unbooked: 0n }, {}],
    ["while the vault is short of bonds", price, { frozen: false, unbooked: 1n }, {}],
    ["while the account is stopped", price, health, { state: "paused" as never }],
  ])("is nothing %s", (_, info, state, changes) => expect(mostWithdrawable({ ...position, ...changes }, info, state)).toBe(0n));

  it("is exactly where the vault draws the line, at many debts and prices", async () => {
    for (const owed of [1, 37, 300, 500, 811, 976]) {
      for (const hours of [0, 5, 30]) {
        const world = new MockWorld();
        world.faucet(ME, units(1_000));
        world.execute(ME, { kind: "deposit", user: ME, amount: units(1_000) });
        world.execute(ME, { kind: "mint", user: ME, amount: units(owed) });
        world.advance(hours * 3_600);
        const most = await new MockClient(world, ME).withdrawable(ME);
        if (owed <= 811) expect(most, `${owed} owed, ${hours} h`).toBeGreaterThan(0n);
        let refused: unknown = null;
        try {
          world.execute(ME, { kind: "withdraw", user: ME, amount: most + 1n });
        } catch (error) {
          refused = error;
        }
        expect(isPotosiError(refused) && refused.errorName).toBe("AboveLimit");
        if (most > 0n) world.execute(ME, { kind: "withdraw", user: ME, amount: most });
        expect(world.position(ME).collateral).toBe(units(1_000) - most);
      }
    }
  });

  it("is offered in hundredths with a debt, never more, and whole without one", () => {
    expect(offeredToWithdraw(4_444_444_444n, 1n)).toBe(4_444_400_000n);
    expect(offeredToWithdraw(99_999n, 1n)).toBe(0n);
    expect(offeredToWithdraw(4_444_444_444n, 0n)).toBe(4_444_444_444n);
  });
});
