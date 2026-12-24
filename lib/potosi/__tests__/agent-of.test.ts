import { describe, expect, it } from "vitest";
import { keeperInput } from "../keeper";
import { MockClient } from "../mock/client";
import { MockWorld } from "../mock/world";
import { DAY } from "../params";
import { SCALE } from "../units";

const units = (whole: number) => BigInt(whole) * SCALE;

async function setup() {
  const world = new MockWorld();
  world.faucet("user");
  const user = new MockClient(world, "user");
  await user.deposit("user", units(1_000));
  await user.mint("user", units(500));
  const limits = { maxPerOp: units(100), maxPerDay: units(150), expiresAt: world.now() + 2 * DAY };
  return { world, user, limits };
}

describe("reading the helper", () => {
  it("is null without one, and again once turned off", async () => {
    const { user, limits } = await setup();
    expect(await user.agentOf("user")).toBeNull();
    await user.setAgent("user", "helper", limits);
    await user.revokeAgent("user");
    expect(await user.agentOf("user")).toBeNull();
  });

  it("reports the limits, today's use and the allowance", async () => {
    const { world, user, limits } = await setup();
    await user.setAgent("user", "helper", limits);
    await user.approveTopups("user", units(450), limits.expiresAt);
    const helper = user.as("helper");
    await helper.agentTopup("helper", "user", units(60));
    await helper.agentRepay("helper", "user", units(40));
    expect(await user.agentOf("user")).toEqual({
      agent: "helper",
      limits,
      addedToday: units(60),
      repaidToday: units(40),
      allowance: units(390),
    });

    world.advance(DAY);
    expect(await user.agentOf("user")).toMatchObject({ addedToday: 0n, repaidToday: 0n });
    const status = (await user.agentOf("user"))!;
    const [position, balances, price, health] = await Promise.all([
      user.position("user"),
      user.balances("user"),
      user.price(),
      user.health(),
    ]);
    expect(keeperInput({ status, position, balances, price, health })).toMatchObject({
      leftToAdd: units(150),
      leftToRepay: units(150),
      canAddBonds: true,
    });

    world.advance(2 * DAY);
    expect((await user.agentOf("user"))!.allowance).toBe(0n);
  });
});
