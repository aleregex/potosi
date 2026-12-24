import { render, type RenderResult } from "@testing-library/react";
import type { ReactElement } from "react";
import { PotosiProvider } from "@/app/potosi-provider";
import { MockWorld, SCALE, type Address } from "@/lib/potosi";

export const TEST_ACCOUNT: Address = "demo-TEST";
export const units = (whole: number) => BigInt(whole) * SCALE;

export type Scenario = "empty" | "normal" | "frozen";

/**
 * A seeded world with the test account in one of the three states every
 * screen must render: an empty position, a normal one and a frozen one.
 */
export function worldFor(scenario: Scenario): MockWorld {
  const world = new MockWorld();
  world.faucet(TEST_ACCOUNT);
  if (scenario !== "empty") {
    world.execute(TEST_ACCOUNT, { kind: "deposit", user: TEST_ACCOUNT, amount: units(1_000) });
    world.execute(TEST_ACCOUNT, { kind: "mint", user: TEST_ACCOUNT, amount: units(500) });
  }
  if (scenario === "frozen") {
    world.issuerFreeze(TEST_ACCOUNT);
    world.execute("anyone", { kind: "sync_freeze", user: TEST_ACCOUNT });
  }
  return world;
}

/** Renders a screen inside the provider, signed in as the test account unless `account` is null. */
export function renderScreen(
  ui: ReactElement,
  options: { world?: MockWorld; scenario?: Scenario; account?: Address | null } = {},
): RenderResult & { world: MockWorld } {
  const world = options.world ?? worldFor(options.scenario ?? "normal");
  const account = options.account === null ? undefined : (options.account ?? TEST_ACCOUNT);
  const result = render(
    <PotosiProvider world={world} account={account}>
      {ui}
    </PotosiProvider>,
  );
  return Object.assign(result, { world });
}
