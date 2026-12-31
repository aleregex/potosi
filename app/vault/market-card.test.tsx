import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { MockClient, PotosiError, mockBackend, type Address, type Backend, type MarketPrice, type PotosiClient } from "@/lib/potosi";
import { renderScreen, units, worldFor } from "@/tests/render";
import { VaultScreen } from "./vault-screen";

const text = (id: string) => screen.getByTestId(id).textContent;
const found = (id: string) => screen.findByTestId(id).then((element) => element.textContent);

/** The simulated world, with the reading of the pool under the test's control. */
function show(read: () => Promise<MarketPrice>) {
  const world = worldFor("normal");
  class Reader extends MockClient {
    override as(signer: Address): PotosiClient {
      return new Reader(world, signer);
    }
    override marketPrice() {
      return read();
    }
  }
  const backend: Backend = { ...mockBackend(world), client: (account) => new Reader(world, account ?? "visitor") };
  return renderScreen(<VaultScreen />, { world, backend });
}

describe("where you can use your dollars", () => {
  it("shows the rate, the size of the pool and where lending stands", async () => {
    renderScreen(<VaultScreen />, { scenario: "normal" });
    expect(await found("market-rate")).toBe("1 PTSI = 1.0000 USDC");
    expect(text("market-difference")).toBe("at 1 dollar");
    expect(text("market-pool")).toBe("500.00 PTSI and 500.00 USDC in the pool");
    expect(text("market-lending")).toBe("A test pool lends USDC against PTSI.");
    expect(screen.queryByTestId("market-warning")).toBeNull();
    expect(screen.getByTestId("market-card").querySelector("button")).toBeNull();
    expect(text("market-card")).not.toMatch(/peg|AMM|liquidity|bps/i);
  });

  it("shows a small difference without a warning, and follows the pool", async () => {
    const { world } = renderScreen(<VaultScreen />, { scenario: "normal" });
    await screen.findByTestId("market-rate");
    act(() => world.movePool({ ptsi: 5_011_141_815n, usdc: 4_991_492_729n }));
    await waitFor(() => expect(text("market-rate")).toBe("1 PTSI = 0.9961 USDC"));
    expect(text("market-difference")).toBe("0.39% below 1 dollar");
    expect(text("market-pool")).toBe("501.11 PTSI and 499.14 USDC in the pool");
    expect(screen.queryByTestId("market-warning")).toBeNull();

    // Exactly 1% away is not more than 1%.
    act(() => world.movePool({ ptsi: units(100), usdc: units(99) }));
    await waitFor(() => expect(text("market-difference")).toBe("1.00% below 1 dollar"));
    expect(screen.queryByTestId("market-warning")).toBeNull();
  });

  it("warns when PTSI is more than 1% below 1 dollar", async () => {
    const { world } = renderScreen(<VaultScreen />, { scenario: "normal" });
    await screen.findByTestId("market-rate");
    act(() => world.movePool({ ptsi: units(100), usdc: units(98) }));
    expect(await found("market-warning")).toBe(
      "PTSI is trading 2.00% below 1 dollar in the pool. Swapping PTSI for bonds at the vault still gives the official price.",
    );
    expect(screen.getByTestId("market-warning").getAttribute("role")).toBe("alert");
    expect(text("market-difference")).toBe("2.00% below 1 dollar");
  });

  it("warns when PTSI is more than 1% above 1 dollar", async () => {
    const { world } = renderScreen(<VaultScreen />, { scenario: "normal" });
    await screen.findByTestId("market-rate");
    act(() => world.movePool({ ptsi: units(100), usdc: units(103) }));
    expect(await found("market-warning")).toContain("PTSI is trading 3.00% above 1 dollar in the pool.");
    expect(text("market-rate")).toBe("1 PTSI = 1.0300 USDC");
  });

  it("shows the rate large and in the positive colour, and says so in words, within 1% of 1 dollar", async () => {
    const { world } = renderScreen(<VaultScreen />, { scenario: "normal" });
    const rate = await screen.findByTestId("market-rate");
    expect(rate.getAttribute("data-state")).toBe("near");
    expect(rate.className).toContain("text-title");
    expect(rate.className).toContain("text-positive");
    expect(rate.className).not.toContain("text-danger");
    expect(text("market-state")).toBe("within 1% of 1 dollar");

    // Exactly 1% away is still within 1%.
    act(() => world.movePool({ ptsi: units(100), usdc: units(99) }));
    await waitFor(() => expect(text("market-rate")).toBe("1 PTSI = 0.9900 USDC"));
    expect(screen.getByTestId("market-rate").getAttribute("data-state")).toBe("near");
    expect(text("market-state")).toBe("within 1% of 1 dollar");
  });

  it("shows the rate in the danger colour, and says so in words, more than 1% from 1 dollar", async () => {
    const { world } = renderScreen(<VaultScreen />, { scenario: "normal" });
    await screen.findByTestId("market-rate");
    act(() => world.movePool({ ptsi: units(100), usdc: units(95) }));
    await waitFor(() => expect(screen.getByTestId("market-rate").getAttribute("data-state")).toBe("far"));
    const rate = screen.getByTestId("market-rate");
    expect(rate.textContent).toBe("1 PTSI = 0.9500 USDC");
    expect(rate.className).toContain("text-title");
    expect(rate.className).toContain("text-danger");
    expect(rate.className).not.toContain("text-positive");
    expect(text("market-difference")).toBe("5.00% below 1 dollar");
    expect(text("market-state")).toBe("more than 1% from 1 dollar");
    expect(screen.getByTestId("market-warning")).not.toBeNull();

    // Above 1 dollar counts the same way.
    act(() => world.movePool({ ptsi: units(100), usdc: units(103) }));
    await waitFor(() => expect(text("market-rate")).toBe("1 PTSI = 1.0300 USDC"));
    expect(screen.getByTestId("market-rate").getAttribute("data-state")).toBe("far");
    expect(text("market-state")).toBe("more than 1% from 1 dollar");
  });

  it("goes back to the positive colour when the pool returns within 1%", async () => {
    const { world } = renderScreen(<VaultScreen />, { scenario: "normal" });
    await screen.findByTestId("market-rate");
    act(() => world.movePool({ ptsi: units(100), usdc: units(95) }));
    await waitFor(() => expect(screen.getByTestId("market-rate").getAttribute("data-state")).toBe("far"));
    act(() => world.movePool({ ptsi: units(1000), usdc: units(995) }));
    await waitFor(() => expect(screen.getByTestId("market-rate").getAttribute("data-state")).toBe("near"));
    expect(screen.getByTestId("market-rate").className).toContain("text-positive");
    expect(text("market-difference")).toBe("0.50% below 1 dollar");
    expect(text("market-state")).toBe("within 1% of 1 dollar");
    expect(screen.queryByTestId("market-warning")).toBeNull();
  });

  it("says it is reading until the pool answers", async () => {
    show(() => new Promise(() => {}));
    expect(await found("market-loading")).toBe("Reading the pool…");
    expect(screen.queryByTestId("market-rate")).toBeNull();
  });

  it("says the pool could not be read, keeps the vault on screen and tries again", async () => {
    let answers = false;
    const world = worldFor("normal");
    show(async () => {
      if (!answers) throw new PotosiError("NetworkUnavailable");
      return world.marketPrice();
    });
    expect(await found("market-problem")).toContain("Could not read the pool. Try again.");
    expect(screen.queryByTestId("market-rate")).toBeNull();
    expect(screen.queryByTestId("market-loading")).toBeNull();
    expect(text("stat-debt")).toBe("500.00");

    answers = true;
    await userEvent.click(screen.getByTestId("market-retry"));
    expect(await found("market-rate")).toBe("1 PTSI = 1.0000 USDC");
    expect(screen.queryByTestId("market-problem")).toBeNull();
  });

  it("says when there is no pool to read", async () => {
    show(async () => ({ available: false }));
    expect(await found("market-unavailable")).toBe("There is no pool to read right now.");
    expect(screen.queryByTestId("market-rate")).toBeNull();
    expect(screen.queryByTestId("market-problem")).toBeNull();
  });
});
