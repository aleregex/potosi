import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { MockClient, SCALE, decide, formatAmount, keeperInput, maxDebt, type MockWorld } from "@/lib/potosi";
import { TEST_ACCOUNT, renderScreen, slowBackend, units, worldFor } from "@/tests/render";
import { HelperScreen } from "./helper-screen";

/** Friday: owes almost the whole limit. Sunday: the limit fell and the debt is above the trigger. */
function closeToTheLimit(): MockWorld {
  const world = worldFor("empty");
  world.execute(TEST_ACCOUNT, { kind: "deposit", user: TEST_ACCOUNT, amount: units(1_000) });
  world.execute(TEST_ACCOUNT, { kind: "mint", user: TEST_ACCOUNT, amount: units(900) });
  world.advanceToWeekday(0);
  return world;
}

async function expected(world: MockWorld) {
  const client = new MockClient(world, TEST_ACCOUNT);
  const [status, position, balances, price, health] = await Promise.all([
    client.agentOf(TEST_ACCOUNT),
    client.position(TEST_ACCOUNT),
    client.balances(TEST_ACCOUNT),
    client.price(),
    client.health(),
  ]);
  return decide(keeperInput({ status: status!, position, balances, price, health }));
}

async function turnOn(fields: { perAction?: string; perDay?: string } = {}) {
  const user = userEvent.setup();
  await screen.findByTestId("helper-per-action");
  for (const [testId, value] of [
    ["helper-per-action", fields.perAction],
    ["helper-per-day", fields.perDay],
  ] as const) {
    if (value === undefined) continue;
    await user.clear(screen.getByTestId(testId));
    await user.type(screen.getByTestId(testId), value);
  }
  await user.click(screen.getByTestId("helper-on"));
  await screen.findByTestId("helper-status");
  return user;
}

describe("Helper screen", () => {
  it("shows the account gate without an account", () => {
    renderScreen(<HelperScreen />, { account: null });
    expect(screen.getByTestId("account-gate")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Helper");
  });

  it("says what the helper can and cannot do, and offers defaults", async () => {
    renderScreen(<HelperScreen />);
    const powers = await screen.findByTestId("helper-powers");
    const [can, cannot] = [...powers.querySelectorAll("ul")].map((list) => list.children.length);
    expect([can, cannot]).toEqual([2, 6]);
    const value = (id: string) => (screen.getByTestId(id) as HTMLInputElement).value;
    expect([value("helper-per-action"), value("helper-per-day"), value("helper-days")]).toEqual(["100", "300", "7"]);
    expect(screen.queryByTestId("helper-check")).toBeNull();
    expect(document.body.textContent).not.toMatch(/\bagent\b|collateral|\bmint/i);
  });

  it("turns on with the limits and the bond allowance, and off again", async () => {
    const { world } = renderScreen(<HelperScreen />);
    const before = world.price().now;
    const user = await turnOn();
    const status = world.agentOf(TEST_ACCOUNT)!;
    expect(status.agent).toMatch(/^helper-[0-9A-F]{4}$/);
    expect(status.limits).toEqual({ maxPerOp: units(100), maxPerDay: units(300), expiresAt: before + 7 * 86_400 });
    // Eight UTC days are touched by seven days from a Friday evening.
    expect(status.allowance).toBe(units(2_400));
    expect(screen.getByTestId("helper-address").textContent).toBe(status.agent);
    expect(screen.getByTestId("helper-left-add").textContent).toBe("300.00 TBOND");

    await user.click(screen.getByTestId("helper-off"));
    await screen.findByTestId("helper-on");
    expect(world.agentOf(TEST_ACCOUNT)).toBeNull();
    expect(screen.queryByTestId("helper-check")).toBeNull();
  });

  it("refuses limits that make no sense", async () => {
    const { world } = renderScreen(<HelperScreen />);
    const user = userEvent.setup();
    await user.clear(await screen.findByTestId("helper-per-day"));
    await user.type(screen.getByTestId("helper-per-day"), "50");
    await user.click(screen.getByTestId("helper-on"));
    expect((await screen.findByTestId("helper-problem")).textContent).toContain("cannot be less than");
    expect(world.agentOf(TEST_ACCOUNT)).toBeNull();
  });

  it("checks, acts once, and then says why it does nothing", async () => {
    const world = closeToTheLimit();
    renderScreen(<HelperScreen />, { world });
    const user = await turnOn({ perAction: "500", perDay: "500" });
    const decision = await expected(world);
    expect(decision.action?.kind).toBe("topup");

    await user.click(screen.getByTestId("helper-check"));
    expect((await screen.findByTestId("helper-reason")).textContent).toBe(decision.reason);
    expect(screen.getByTestId("helper-result").textContent).toContain("sim-");
    const { collateral, debt } = world.position(TEST_ACCOUNT);
    expect(collateral).toBe(units(1_000) + decision.action!.amount);
    const price = world.price();
    expect(debt * 10_000n <= maxDebt(collateral, price.mintPrice!, price.maxLtvBps) * 8_500n).toBe(true);
    await waitFor(() => expect(screen.getByTestId("stat-collateral").textContent).toBe(formatAmount(collateral)));

    await user.click(screen.getByTestId("helper-check"));
    await waitFor(() => expect(screen.getByTestId("helper-what").textContent).toBe("Nothing to do"));
    expect(screen.getByTestId("helper-reason").textContent).toContain("only acts above 95%");
    expect(screen.getByTestId("helper-history").children).toHaveLength(2);
    expect(world.position(TEST_ACCOUNT).collateral).toBe(collateral);
  });

  it("keeps to the most per action", async () => {
    const world = closeToTheLimit();
    renderScreen(<HelperScreen />, { world });
    const user = await turnOn({ perAction: "1" });
    await user.click(screen.getByTestId("helper-check"));
    expect((await screen.findByTestId("helper-reason")).textContent).toContain("the most per action");
    expect(world.position(TEST_ACCOUNT).collateral).toBe(units(1_001));
  });

  it("offers to allow bonds again when the allowance is gone", async () => {
    const world = closeToTheLimit();
    renderScreen(<HelperScreen />, { world });
    const user = await turnOn();
    world.execute(TEST_ACCOUNT, { kind: "approve_topups", user: TEST_ACCOUNT, amount: 0n, expiresAt: 0 });
    await user.click(await screen.findByTestId("helper-allow"));
    await waitFor(() => expect(screen.queryByTestId("helper-no-allowance")).toBeNull());
    expect(world.agentOf(TEST_ACCOUNT)!.allowance).toBeGreaterThan(100n * SCALE);
  });

  it("does not run the helper in the page on testnet", async () => {
    const { backend, world, finish } = slowBackend();
    const entering = backend.enter();
    finish();
    const address = await entering;
    world.execute(address, {
      kind: "set_agent",
      user: address,
      agent: "helper-elsewhere",
      limits: { maxPerOp: SCALE, maxPerDay: SCALE, expiresAt: world.now() + 100 },
    });
    renderScreen(<HelperScreen />, { backend, account: address, world });
    expect((await screen.findByTestId("helper-elsewhere")).textContent).toBe(
      "On testnet this page cannot sign as the helper, so it cannot act from here.",
    );
    expect((screen.getByTestId("helper-check") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId("helper-off") as HTMLButtonElement).disabled).toBe(false);
  });

  it("makes its own key on testnet, lets it act and lists what it sent", async () => {
    const { backend, world, finish, release } = slowBackend();
    const entering = backend.enter();
    finish();
    const address = await entering;
    // Owes almost all of the limit, so the rule has something to do.
    world.execute(address, { kind: "deposit", user: address, amount: units(1_000) });
    world.execute(address, { kind: "mint", user: address, amount: units(900) });
    world.advanceToWeekday(0);
    let made: string | null = null;
    const helperKey = { current: () => made, create: async () => (made = "helper-mine") };
    release();
    renderScreen(<HelperScreen />, { backend: { ...backend, helperKey }, account: address, world });
    const user = userEvent.setup();
    await screen.findByRole("heading", { level: 1, name: "Nobody is helping this account yet." });
    await user.click(await screen.findByTestId("helper-on"));
    await screen.findByTestId("helper-status");
    expect(world.agentOf(address)!.agent).toBe("helper-mine");
    expect(screen.queryByTestId("helper-elsewhere")).toBeNull();
    expect(screen.getByTestId("helper-check").textContent).toBe("Let the helper act now");
    expect(screen.getByTestId("helper-off").textContent).toBe("Remove the helper");
    expect(screen.getByTestId("helper-log-empty")).toBeTruthy();

    await user.click(screen.getByTestId("helper-check"));
    expect((await screen.findByTestId("helper-log-row")).textContent).toContain("to the locked bonds");
    expect(world.history().at(-1)!.signer).toBe("helper-mine");
  });
});
