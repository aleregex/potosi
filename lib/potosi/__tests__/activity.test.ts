import { describe, expect, it } from "vitest";
import { activityText, timeAgo } from "../activity";
import { MockClient } from "../mock/client";
import { MockWorld } from "../mock/world";
import { DAY } from "../params";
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

  it("lists dollars that were sent for both, each from their side, and not as the vault's", async () => {
    const { client } = await used();
    const { hash } = await client.send("demo-A", "demo-B", units(5));
    const [sent] = (await client.activityOf("demo-A")).items;
    const received = (await client.activityOf("demo-B")).items;
    expect(sent).toMatchObject({ kind: "send", account: "demo-A", party: "demo-B", amount: units(5), moved: 0n, hash });
    expect(received).toMatchObject([{ kind: "receive", account: "demo-B", party: "demo-A", amount: units(5), moved: 0n, hash }]);
    expect([sent, received[0]].map(activityText)).toEqual(["Sent 5.00 dollars", "Received 5.00 dollars"]);
    expect((await client.activityOf("somebody else")).items).toEqual([]);
    expect((await client.recentActivity(20)).items.some(({ kind }) => kind === "send" || kind === "receive")).toBe(false);
    // They were issued before: nothing is counted again.
    expect((await client.usage()).counted.issued).toBe((await used().then((other) => other.client.usage())).counted.issued);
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

  describe("what others do to the bonds of an account", () => {
    /** owner owes 970 against 1,000 locked bonds, which friend has in dollars. Nobody has a reserve. */
    function loan() {
      const world = new MockWorld({ seed: false });
      world.setReporterHalted(true);
      world.faucet("owner", units(1_000));
      world.execute("owner", { kind: "deposit", user: "owner", amount: units(1_000) });
      world.execute("owner", { kind: "pay", user: "owner", to: "friend", amount: units(970) });
      return world;
    }

    it("lists a swap against a loan on both sides, each with its own bonds", async () => {
      const world = loan();
      const client = new MockClient(world, "friend");
      const { effects, takenFromTarget } = await client.redeemFrom("friend", units(100), "owner");
      const taken = units(1_000) - world.position("owner").collateral;
      expect(takenFromTarget).toBe(taken);
      expect(taken).toBe(effects.bondDelta + effects.fee);
      const [[given], [lost]] = [(await client.activityOf("friend")).items, (await client.activityOf("owner")).items];
      expect(given).toMatchObject({ kind: "redeem_from", account: "friend", moved: effects.bondDelta });
      expect(lost).toEqual({ ...given, moved: -taken });
      // Nothing else changed the total of the owner's bonds.
      expect((await client.activityOf("owner")).items.map(({ moved }) => moved)).toEqual([-taken, 0n, 0n, units(1_000)]);
      expect((await client.recentActivity(5)).items.every(({ moved }) => moved === undefined)).toBe(true);
    });

    it("says of a swap without a loan nothing about one", async () => {
      const world = loan();
      world.faucet("friend", units(1_000));
      const client = new MockClient(world, "friend");
      await client.sell("friend", units(500));
      const receipt = await client.redeem("friend", units(100));
      expect(Object.hasOwn(receipt, "takenFromTarget")).toBe(false);
      expect((await client.activityOf("friend")).items[0]).toMatchObject({ kind: "redeem", moved: receipt.effects.bondDelta });
      expect((await client.activityOf("friend")).items[0].counterpart).toBeUndefined();
    });

    it("lists a loan that was closed, and not that it was reported", async () => {
      const world = loan();
      expect(world.closedLoans()).toEqual([]);
      for (let step = 0; step < 4; step += 1) {
        world.advance(DAY);
        world.reportNav(world.price().nav - world.price().nav / 100n, world.now());
      }
      world.close("friend", "owner");
      expect(world.closedLoans()).toEqual([]);
      world.advance(DAY);
      const closing = world.close("friend", "owner");
      if (closing.result !== "closed") throw new Error("it was not closed");
      const { paid, seized } = closing;
      const record = { user: "owner", caller: "friend", paid, seized, time: world.now(), hash: "sim-close-1", after: 2 };
      expect(world.closedLoans()).toEqual([record]);
      // The list is a copy, and the world keeps its own after it is loaded again.
      world.closedLoans().pop();
      const again = MockWorld.restore(world.save())!;
      expect(again.closedLoans()).toEqual([record]);
      const client = new MockClient(again, "owner");
      expect((await client.activityOf("owner")).items[0]).toMatchObject({ kind: "close", amount: paid, other: seized, moved: -seized });
      expect((await client.activityOf("friend")).items[0]).toMatchObject({ kind: "close", account: "owner", moved: seized });
      expect((await client.usage()).counted.closes).toBe(1);
    });

    it("opens a world that was saved before closed loans were written down", () => {
      const saved = JSON.parse(loan().save());
      delete saved.closed;
      expect(MockWorld.restore(JSON.stringify(saved))!.closedLoans()).toEqual([]);
    });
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
