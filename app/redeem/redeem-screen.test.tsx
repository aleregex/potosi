import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { DEFAULT_PARAMS, ERROR_MESSAGES, formatAmount, redeemQuote } from "@/lib/potosi";
import { TEST_ACCOUNT, renderScreen, units, worldFor } from "@/tests/render";
import { RedeemScreen } from "./redeem-screen";

async function review(amount: string) {
  const user = userEvent.setup();
  await user.type(await screen.findByTestId("redeem-amount"), amount);
  await user.click(screen.getByTestId("redeem-review"));
  return user;
}

describe("Redeem screen", () => {
  it("shows the account gate without an account", () => {
    renderScreen(<RedeemScreen />, { account: null });
    expect(screen.getByTestId("account-gate")).toBeTruthy();
  });

  it("renders an empty account with the rate and an example", async () => {
    const { world } = renderScreen(<RedeemScreen />, { scenario: "empty" });
    const rate = await screen.findByTestId("redeem-rate");
    const { navAccrued } = world.price();
    expect(rate.textContent).toContain("1 PTSI = 1 dollar of bond");
    expect(rate.textContent).toContain(`$${formatAmount(navAccrued, { minDecimals: 7 })}`);
    expect(rate.textContent).toContain("Fee 0.1%");
    expect(rate.textContent).toContain(formatAmount(redeemQuote(units(100), navAccrued, DEFAULT_PARAMS).out));
    expect(screen.getByTestId("redeem-available").textContent).toContain("works even when getting new dollars is paused");
    expect(screen.getByTestId("stat-ptsi-balance").textContent).toBe("0.00");
  });

  it("renders a normal position", async () => {
    renderScreen(<RedeemScreen />, { scenario: "normal" });
    expect((await screen.findByTestId("stat-ptsi-balance")).textContent).toBe("500.00");
    expect(screen.getByTestId("stat-bond-balance").textContent).toBe("9,000.00");
    expect(screen.queryByTestId("frozen-notice")).toBeNull();
  });

  it("renders a frozen account and rejects its redemption", async () => {
    const { world } = renderScreen(<RedeemScreen />, { scenario: "frozen" });
    expect(await screen.findByTestId("frozen-notice")).toBeTruthy();
    expect(screen.queryByTestId("redeem-available")).toBeNull();
    const before = world.balances(TEST_ACCOUNT);
    await review("100");
    expect((await screen.findByTestId("redeem-rejection")).textContent).toContain(ERROR_MESSAGES.PositionFrozen);
    expect(world.balances(TEST_ACCOUNT)).toEqual(before);
  });

  it("redeems 100 PTSI for the quoted bonds", async () => {
    const world = worldFor("normal");
    const { out } = redeemQuote(units(100), world.price().navAccrued, DEFAULT_PARAMS);
    const before = world.balances(TEST_ACCOUNT);
    renderScreen(<RedeemScreen />, { world });
    const user = await review("100");
    expect((await screen.findByTestId("redeem-preview")).textContent).toContain(`+${formatAmount(out)} TBOND`);
    expect(world.balances(TEST_ACCOUNT)).toEqual(before);
    await user.click(screen.getByTestId("redeem-confirm"));
    expect((await screen.findByTestId("redeem-result")).textContent).toContain("sim-");
    expect(world.balances(TEST_ACCOUNT)).toEqual({ bond: before.bond + out, ptsi: units(400) });
    await waitFor(() => expect(screen.getByTestId("stat-ptsi-balance").textContent).toBe("400.00"));
  });

  it("rejects a redemption with no PTSI", async () => {
    const { world } = renderScreen(<RedeemScreen />, { scenario: "empty" });
    await review("100");
    expect((await screen.findByTestId("redeem-rejection")).textContent).toContain(ERROR_MESSAGES.InsufficientBalance);
    expect(world.balances(TEST_ACCOUNT)).toEqual({ bond: units(10_000), ptsi: 0n });
  });

  it("still redeems when the data is stale", async () => {
    const world = worldFor("normal");
    world.setReporterHalted(true);
    world.advance(100 * 3600);
    const { out } = redeemQuote(units(100), world.price().navAccrued, DEFAULT_PARAMS);
    const before = world.balances(TEST_ACCOUNT);
    renderScreen(<RedeemScreen />, { world });
    const user = await review("100");
    await user.click(await screen.findByTestId("redeem-confirm"));
    await screen.findByTestId("redeem-result");
    expect(world.balances(TEST_ACCOUNT)).toEqual({ bond: before.bond + out, ptsi: units(400) });
  });
});
