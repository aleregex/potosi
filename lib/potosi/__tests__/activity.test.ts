import { describe, expect, it } from "vitest";
import { activityText, timeAgo } from "../activity";
import { MockClient } from "../mock/client";
import { MockWorld } from "../mock/world";
import { SCALE } from "../units";

const units = (whole: number) => BigInt(whole) * SCALE;

describe("activity of the simulated world", () => {
  async function used() {
    const world = new MockWorld();
    world.faucet("demo-A");
    const client = new MockClient(world, "demo-A");
    await client.deposit("demo-A", units(100));
    await client.mint("demo-A", units(50));
    await client.pay("demo-A", "supplier", units(10));
    await client.repay("demo-A", units(20));
    await client.sell("demo-A", units(5));
    return { world, client };
  }

  it("lists what was done, newest first, and only as many as asked", async () => {
    const { client } = await used();
    const feed = await client.recentActivity(2);
    expect(feed.items.map((item) => item.kind)).toEqual(["sell", "repay"]);
    expect(feed).toMatchObject({ simulated: true, windowStart: null });
    expect(feed.items[0].explorerUrl).toBeNull();
  });

  it("lists the faucet's bonds for the account that got them, where they happened, and not as the vault's", async () => {
    const { world, client } = await used();
    world.faucet("demo-B", units(100));
    await client.deposit("demo-A", units(1));
    world.faucet("demo-B", units(50));
    expect((await client.activityOf("demo-A")).items.map(({ kind }) => kind)).toEqual(["deposit", "sell", "repay", "pay", "mint", "deposit", "faucet"]);
    const given = (await client.activityOf("demo-B")).items;
    expect(given.map(({ amount }) => amount)).toEqual([units(50), units(100)]);
    expect(activityText(given[0])).toBe("Received 50.00 test bonds");
    expect((await client.recentActivity(20)).items.some(({ kind }) => kind === "faucet")).toBe(false);
  });

  it("takes the current figures from the world and counts the rest from its history", async () => {
    const { world, client } = await used();
    const usage = await client.usage();
    const [{ items }, mine] = [usage, await client.position("demo-A")];
    expect(items).toHaveLength(5);
    expect(usage.current.dollarsOutstanding).toBe(world.ptsiSupply());
    // The simulated world starts with others in it, whose operations are not listed.
    expect(usage.current.bondsLocked).toBe(units(65_000) + mine.collateral);
    expect(usage.counted).toMatchObject({ accounts: 1, paidBack: units(20), sales: 1, bondsSold: units(5) });
    expect(usage.counted.issued).toBe(units(60) + items[0].other!);
  });

  it("says how long ago", () => {
    expect([30, 90, 7_200, 90_000, 200_000].map((secs) => timeAgo(1_000_000 - secs, 1_000_000))).toEqual([
      "just now",
      "1 min ago",
      "2 h ago",
      "1 day ago",
      "2 days ago",
    ]);
  });
});
