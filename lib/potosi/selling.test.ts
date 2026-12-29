import { describe, expect, it, vi } from "vitest";
import { MockClient } from "./mock/client";
import { MockWorld } from "./mock/world";
import { PotosiError } from "./errors";
import { missingToSell, mostToSell, saleOf, sellBonds } from "./selling";
import type { Statement } from "./statement";
import { SCALE } from "./units";

const ME = "visitor-1";
const units = (count: number) => BigInt(count) * SCALE;
const statement = (change: Partial<Statement>) => ({ bonds: units(1_000), wallet: 0n, kept: units(1_000), owed: 0n, ...change }) as Statement;
const PRICE = { sellPrice: SCALE };

describe("selling bonds", () => {
  it("says what stands in the way", () => {
    expect(missingToSell(statement({}), "active", PRICE, units(1_000))).toBeNull();
    expect(missingToSell(statement({}), "frozen", PRICE, units(1_000))).toBe("stopped");
    expect(missingToSell(statement({ bonds: 0n, kept: 0n }), "active", PRICE, 0n)).toBe("bonds");
    expect(missingToSell(statement({}), "active", { sellPrice: null }, units(1_000))).toBe("price");
    expect(missingToSell(statement({ owed: units(900) }), "active", PRICE, 0n)).toBe("giveBack");
    expect(missingToSell(statement({}), "active", PRICE, 0n)).toBe("halted");
    expect(mostToSell(statement({ wallet: units(5) }), units(10))).toBe(units(15));
  });

  it("withdraws only what the wallet lacks, and pays exactly what was quoted", async () => {
    const world = new MockWorld();
    world.faucet(ME, units(1_000));
    world.execute(ME, { kind: "deposit", user: ME, amount: units(900) });
    const quote = saleOf(units(300), world.price().sellPrice!);
    const steps: string[] = [];
    await sellBonds(new MockClient(world, ME), ME, units(300), (step) => steps.push(step));
    expect(steps).toEqual(["withdraw", "sell"]);
    expect(world.position(ME).collateral).toBe(units(700));
    expect(world.balances(ME)).toEqual({ bond: 0n, ptsi: quote.out });
  });

  it("does not withdraw again after a failure between the two", async () => {
    const world = new MockWorld();
    world.faucet(ME, units(1_000));
    world.execute(ME, { kind: "deposit", user: ME, amount: units(1_000) });
    const client = new MockClient(world, ME);
    const submit = client.submit.bind(client);
    const spy = vi.spyOn(client, "submit").mockImplementation(async (operation) => {
      if (operation.kind === "sell") throw new PotosiError("NetworkUnavailable");
      return submit(operation);
    });
    await expect(sellBonds(client, ME, units(100))).rejects.toThrow();
    spy.mockRestore();
    const steps: string[] = [];
    await sellBonds(client, ME, units(100), (step) => steps.push(step));
    expect(steps).toEqual(["sell"]);
    expect(world.position(ME).collateral).toBe(units(900));
  });
});
