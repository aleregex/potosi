import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ERROR_MESSAGES } from "@/lib/potosi";
import { TEST_ACCOUNT, renderScreen, units } from "@/tests/render";
import { SellScreen } from "./sell-screen";

async function review(amount: string) {
  const user = userEvent.setup();
  await user.type(await screen.findByTestId("sell-amount"), amount);
  await user.click(screen.getByTestId("sell-review"));
  return user;
}

describe("Sell screen", () => {
  it("shows the account gate without an account", () => {
    renderScreen(<SellScreen />, { account: null });
    expect(screen.getByTestId("account-gate")).toBeTruthy();
  });

  it("shows the fee, the price and an example before anything is typed", async () => {
    renderScreen(<SellScreen />, { scenario: "empty" });
    const fee = await screen.findByTestId("sell-fee");
    expect(fee.textContent).toContain("Fee 0.2%");
    expect(fee.textContent).toContain("$1.0850036");
    expect(screen.getByTestId("sell-example").textContent).toContain("1,082.83 PTSI");
    expect(screen.getByTestId("stat-bond-balance").textContent).toBe("10,000.00");
    expect(screen.getByTestId("stat-ptsi-balance").textContent).toBe("0.00");
  });

  it("renders a normal position", async () => {
    renderScreen(<SellScreen />, { scenario: "normal" });
    expect((await screen.findByTestId("stat-bond-balance")).textContent).toBe("9,000.00");
    expect(screen.getByTestId("stat-ptsi-balance").textContent).toBe("500.00");
    expect(screen.queryByTestId("frozen-notice")).toBeNull();
    expect(screen.queryByTestId("paused-notice")).toBeNull();
  });

  it("renders a frozen position and rejects a sale", async () => {
    const { world } = renderScreen(<SellScreen />, { scenario: "frozen" });
    expect(await screen.findByTestId("frozen-notice")).toBeTruthy();
    const before = world.balances(TEST_ACCOUNT);
    await review("10");
    expect((await screen.findByTestId("sell-rejection")).textContent).toContain(ERROR_MESSAGES.PositionFrozen);
    expect(world.balances(TEST_ACCOUNT)).toEqual(before);
  });

  it("sells 1,000 bonds for exactly 1,082.83 PTSI", async () => {
    const { world } = renderScreen(<SellScreen />, { scenario: "empty" });
    const user = await review("1000");
    const preview = await screen.findByTestId("sell-preview");
    expect(preview.textContent).toContain("+1,082.83 PTSI");
    expect(preview.textContent).toContain("2.17 PTSI");
    expect(world.balances(TEST_ACCOUNT).ptsi).toBe(0n);
    await user.click(screen.getByTestId("sell-confirm"));
    expect((await screen.findByTestId("sell-result")).textContent).toContain("sim-");
    expect(world.balances(TEST_ACCOUNT)).toEqual({ bond: units(9_000), ptsi: 10_828_335_928n });
    await waitFor(() => expect(screen.getByTestId("stat-ptsi-balance").textContent).toBe("1,082.83"));
  });

  it("rejects selling more than the wallet holds", async () => {
    const { world } = renderScreen(<SellScreen />, { scenario: "empty" });
    await review("10000.0000001");
    expect((await screen.findByTestId("sell-rejection")).textContent).toContain(ERROR_MESSAGES.InsufficientBalance);
    expect(world.balances(TEST_ACCOUNT)).toEqual({ bond: units(10_000), ptsi: 0n });
  });

  it("warns and rejects a sale when the data is stale", async () => {
    const { world } = renderScreen(<SellScreen />, { scenario: "empty" });
    await screen.findByTestId("sell-example");
    world.setReporterHalted(true);
    world.advance(100 * 3600);
    expect((await screen.findByTestId("paused-notice")).textContent).toContain(ERROR_MESSAGES.StalePrice);
    expect(screen.queryByTestId("sell-example")).toBeNull();
    await review("10");
    expect((await screen.findByTestId("sell-rejection")).textContent).toContain(ERROR_MESSAGES.StalePrice);
    expect(world.balances(TEST_ACCOUNT)).toEqual({ bond: units(10_000), ptsi: 0n });
  });
});
