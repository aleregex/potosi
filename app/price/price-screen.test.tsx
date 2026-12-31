import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ERROR_MESSAGES } from "@/lib/potosi";
import { renderScreen, type Scenario } from "@/tests/render";
import { PriceScreen } from "./price-screen";

const text = (testId: string) => screen.getByTestId(testId).textContent;
const markerX = () => Number(screen.getByTestId("chart-now-marker").getAttribute("x1"));

describe("Price screen", () => {
  it.each<Scenario>(["empty", "normal", "frozen"])("renders in the %s scenario", async (scenario) => {
    renderScreen(<PriceScreen />, { scenario });
    expect((await screen.findByTestId("price-limit")).textContent).toBe("90%");
    expect(screen.getByTestId("price-chart").getAttribute("aria-label")).toBeTruthy();
    expect(screen.getByTestId("limit-chart").getAttribute("aria-label")).toBeTruthy();
  });

  it("says that only a debt over the close line can be closed", async () => {
    renderScreen(<PriceScreen />);
    await screen.findByTestId("price-limit");
    const rule = screen.getByText(/The locked bonds are Treasury bonds/).textContent;
    expect(rule).toContain("that alone never closes an account");
    expect(rule).toContain("is above 92% of its locked bonds' value 24 hours or more after someone reported it above that line");
    expect(rule).toContain("a weekend or a missing price report cannot");
  });

  it("renders without a demo account", async () => {
    renderScreen(<PriceScreen />, { account: null });
    expect((await screen.findByTestId("price-limit")).textContent).toBe("90%");
    expect(text("price-age")).toBe("1 h");
    expect(text("price-median")).toBe("1.0850000");
    expect(text("price-mint")).toBe("1.0850000");
    expect(screen.queryByTestId("account-gate")).toBeNull();
  });

  it("lowers the limit and moves the marker as the clock moves over the weekend", async () => {
    const { world } = renderScreen(<PriceScreen />);
    await screen.findByTestId("price-limit");
    const start = markerX();
    world.advanceToWeekday(0);
    await waitFor(() => expect(text("price-limit")).toBe("85%"));
    expect(markerX()).toBeGreaterThan(start);
  });

  it("keeps the marker inside the chart past the simulated week", async () => {
    const { world } = renderScreen(<PriceScreen />);
    await screen.findByTestId("price-limit");
    world.advance(30 * 24 * 3600);
    await waitFor(() => expect(markerX()).toBe(352));
  });

  it("says paused once the official price is older than 96 hours", async () => {
    const { world } = renderScreen(<PriceScreen />);
    await screen.findByTestId("price-limit");
    world.setReporterHalted(true);
    world.advance(100 * 3600);
    await waitFor(() => expect(text("price-limit")).toBe("paused"));
  });

  it("drops an oracle that is far off", async () => {
    const { world } = renderScreen(<PriceScreen />);
    await screen.findByTestId("price-mint");
    world.tamperOracle("RedStone", { multiplierBps: 20000 });
    await waitFor(() => expect(text("oracle-row-RedStone")).toContain("out of range"));
    // RedStone was the middle reading. With two left the lower one counts, so
    // the mint price can only move down, never toward the tampered value.
    expect(text("price-mint")).toBe("1.0847830");
    expect(text("price-median")).toBe("1.0847830");
  });

  it("explains why there is no mint price when two oracles fail", async () => {
    const { world } = renderScreen(<PriceScreen />);
    await screen.findByTestId("price-mint");
    world.tamperOracle("RedStone", { failing: true });
    world.tamperOracle("Chainlink", { failing: true });
    await waitFor(() => expect(text("price-mint")).toBe(ERROR_MESSAGES.NotEnoughOracles));
    expect(text("price-median")).toBe("unavailable");
    expect(text("oracle-row-Chainlink")).toContain("failed");
  });
});
