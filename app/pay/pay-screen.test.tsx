import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ERROR_MESSAGES, toInputValue } from "@/lib/potosi";
import { TEST_ACCOUNT, renderScreen, units, worldFor } from "@/tests/render";
import { PayScreen } from "./pay-screen";

async function review(amount: string) {
  const user = userEvent.setup();
  await user.type(await screen.findByTestId("pay-amount"), amount);
  await user.click(screen.getByTestId("pay-review"));
  return user;
}

describe("Pay screen", () => {
  it("shows the account gate without an account", () => {
    renderScreen(<PayScreen />, { account: null });
    expect(screen.getByTestId("account-gate")).toBeTruthy();
  });

  it("renders an empty position", async () => {
    renderScreen(<PayScreen />, { scenario: "empty" });
    expect((await screen.findByTestId("stat-available")).textContent).toBe("0.00");
    expect(screen.getByTestId("stat-collateral").textContent).toBe("0.00");
    expect((screen.getByTestId("pay-recipient") as HTMLInputElement).value).toBe("supplier-acme");
    expect(screen.queryByTestId("frozen-notice")).toBeNull();
  });

  it("renders a normal position on a weekday", async () => {
    renderScreen(<PayScreen />, { scenario: "normal" });
    expect((await screen.findByTestId("stat-available")).textContent).toBe("476.50");
    expect(screen.getByTestId("stat-collateral").textContent).toBe("1,000.00");
    expect(screen.getByTestId("stat-debt").textContent).toBe("500.00");
    expect(screen.getByTestId("pay-weekday").textContent).toContain("It is Friday.");
    expect(screen.getByTestId("pay-weekday").textContent).not.toContain("Banks are closed");
  });

  it("renders a frozen position and rejects a payment", async () => {
    const { world } = renderScreen(<PayScreen />, { scenario: "frozen" });
    expect(await screen.findByTestId("frozen-notice")).toBeTruthy();
    await review("1");
    expect((await screen.findByTestId("pay-rejection")).textContent).toContain(ERROR_MESSAGES.PositionFrozen);
    expect(world.balances("supplier-acme").ptsi).toBe(0n);
    expect(world.position(TEST_ACCOUNT).debt).toBe(units(500));
  });

  it("previews a payment, delivers it on confirm and shows the simulated hash", async () => {
    const { world } = renderScreen(<PayScreen />, { scenario: "normal" });
    const user = await review("100");
    const preview = await screen.findByTestId("pay-preview");
    expect(preview.textContent).toContain("Paid to supplier-acme");
    expect(preview.textContent).toContain("Your bonds stay in the vault and keep earning.");
    expect(world.balances("supplier-acme").ptsi).toBe(0n);
    await user.click(screen.getByTestId("pay-confirm"));
    expect((await screen.findByTestId("pay-result")).textContent).toContain("sim-");
    expect(world.balances("supplier-acme").ptsi).toBe(units(100));
    expect(world.position(TEST_ACCOUNT).debt).toBe(units(600));
    expect(world.position(TEST_ACCOUNT).collateral).toBe(units(1_000));
    await waitFor(() => expect(screen.getByTestId("stat-debt").textContent).toBe("600.00"));
  });

  it("pays exactly the room left", async () => {
    const world = worldFor("normal");
    const { available } = world.limit(TEST_ACCOUNT);
    renderScreen(<PayScreen />, { world });
    const user = await review(toInputValue(available));
    await user.click(await screen.findByTestId("pay-confirm"));
    await screen.findByTestId("pay-result");
    expect(world.balances("supplier-acme").ptsi).toBe(available);
    expect(world.limit(TEST_ACCOUNT).available).toBe(0n);
  });

  it("rejects one unit more than the room left", async () => {
    const world = worldFor("normal");
    const { available } = world.limit(TEST_ACCOUNT);
    renderScreen(<PayScreen />, { world });
    await review(toInputValue(available + 1n));
    expect((await screen.findByTestId("pay-rejection")).textContent).toContain("Above the current limit.");
    expect(world.balances("supplier-acme").ptsi).toBe(0n);
    expect(world.position(TEST_ACCOUNT).debt).toBe(units(500));
  });

  it("blocks an empty recipient", async () => {
    const { world } = renderScreen(<PayScreen />, { scenario: "normal" });
    await userEvent.clear(await screen.findByTestId("pay-recipient"));
    await review("10");
    expect((await screen.findByTestId("pay-rejection")).textContent).toContain("Enter the recipient address.");
    expect(world.position(TEST_ACCOUNT).debt).toBe(units(500));
  });

  it("rejects a payment with no collateral", async () => {
    const { world } = renderScreen(<PayScreen />, { scenario: "empty" });
    await review("1");
    expect((await screen.findByTestId("pay-rejection")).textContent).toContain("Above the current limit.");
    expect(world.balances("supplier-acme").ptsi).toBe(0n);
    expect(world.position(TEST_ACCOUNT).debt).toBe(0n);
  });

  it("works on a Sunday within the lower limit", async () => {
    const world = worldFor("normal");
    const before = world.limit(TEST_ACCOUNT).available;
    world.advanceToWeekday(0);
    const { available } = world.limit(TEST_ACCOUNT);
    expect(available).toBeLessThan(before);
    renderScreen(<PayScreen />, { world });
    expect((await screen.findByTestId("pay-weekday")).textContent).toBe(
      "It is Sunday. Banks are closed, the bond issuer is not redeeming, and this payment still settles in one step.",
    );
    const user = await review(toInputValue(available));
    await user.click(await screen.findByTestId("pay-confirm"));
    await screen.findByTestId("pay-result");
    expect(world.balances("supplier-acme").ptsi).toBe(available);
  });

  it("does not promise a weekend payment while payments are paused", async () => {
    const world = worldFor("normal");
    world.setReporterHalted(true);
    world.advanceToWeekday(0);
    world.advanceToWeekday(0);
    renderScreen(<PayScreen />, { world });
    expect((await screen.findByTestId("paused-notice")).textContent).toContain(ERROR_MESSAGES.StalePrice);
    expect(screen.getByTestId("pay-weekday").textContent).not.toContain("still settles");
  });
});
