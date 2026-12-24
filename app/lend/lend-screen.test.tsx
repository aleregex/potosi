import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { MockClient, PotosiError, mockBackend, type Address, type Backend, type Lending, type PotosiClient } from "@/lib/potosi";
import { TEST_ACCOUNT, renderScreen, units, worldFor, type Scenario } from "@/tests/render";
import { LendScreen } from "./lend-screen";

const text = (id: string) => screen.getByTestId(id).textContent;
const found = (id: string) => screen.findByTestId(id).then((element) => element.textContent);

/** The simulated world, with the reading of the pool under the test's control. */
function show(read: (real: () => Promise<Lending>) => Promise<Lending>, scenario: Scenario = "normal", mode: "mock" | "testnet" = "mock") {
  const world = worldFor(scenario);
  class Reader extends MockClient {
    override as(signer: Address): PotosiClient {
      return new Reader(world, signer);
    }
    override lending(user: Address | null) {
      return read(() => super.lending(user));
    }
  }
  const backend: Backend = { ...mockBackend(world), mode, client: (account) => new Reader(world, account ?? "visitor") };
  return renderScreen(<LendScreen />, { world, backend });
}

async function act(id: string, value: string) {
  const user = userEvent.setup();
  await user.click(screen.getByTestId(`lend-tab-${id}`));
  await user.type(screen.getByTestId(`lend-${id}-amount`), value);
  await user.click(screen.getByTestId(`lend-${id}-review`));
  return user;
}

describe("Lending screen", () => {
  it("says what the pool holds before there is an account", async () => {
    renderScreen(<LendScreen />, { account: null });
    await waitFor(() => expect(text("lend-headline")).toBe("The lending pool holds 200.00 PTSI and has lent out 0.00 USDC."));
    expect(screen.getByTestId("account-gate")).toBeTruthy();
    expect(screen.queryByTestId("lend-tab-supply")).toBeNull();
    expect(document.body.textContent).toContain("A simulated lending pool");
  });

  it("supplies, borrows and refuses a loan over the limit in the pool's words", async () => {
    const { world } = renderScreen(<LendScreen />);
    await screen.findByTestId("lend-tab-supply");
    let user = await act("supply", "100");
    await user.click(await screen.findByTestId("lend-supply-confirm"));
    expect(await found("lend-supply-result")).toContain("sim-");
    await waitFor(() => expect(text("lend-supplied")).toBe("100.00"));
    expect(text("lend-wallet-ptsi")).toBe("400.00");

    user = await act("borrow", "60");
    await user.click(await screen.findByTestId("lend-borrow-confirm"));
    expect(await found("lend-borrow-result")).toContain("sim-");
    await waitFor(() => expect(text("lend-owed")).toBe("60.00"));
    expect(text("lend-headline")).toContain("has lent out 60.00 USDC");

    await user.click(screen.getByTestId("lend-borrow-again"));
    await user.type(screen.getByTestId("lend-borrow-amount"), "10");
    await user.click(screen.getByTestId("lend-borrow-review"));
    expect(await found("lend-borrow-rejection")).toContain(
      "The pool refused: you would owe more than your supplied PTSI allows. Nothing changed. Its error: InvalidHf, 1205.",
    );
    expect(world.lending(TEST_ACCOUNT)).toMatchObject({ account: { owed: units(60) } });
    expect(screen.queryByTestId("lend-interest")).toBeNull();
    expect(document.body.textContent).not.toMatch(/\bLTV\b|bps|liquidat|\bposition\b|collateral/i);
  });

  it("sends somebody with no PTSI to the overview", async () => {
    renderScreen(<LendScreen />, { scenario: "empty" });
    expect(await found("lend-empty")).toContain("You have no PTSI yet");
    expect(screen.queryByTestId("lend-tab-supply")).toBeNull();
  });

  it("says it is reading until the pool answers", async () => {
    show(() => new Promise(() => {}));
    expect(await found("lend-loading")).toBe("Reading the pool…");
    expect(text("lend-headline")).toBe("Lending");
  });

  it("says the pool could not be read, and tries again", async () => {
    let answers = false;
    show(async (real) => {
      if (!answers) throw new PotosiError("NetworkUnavailable");
      return real();
    });
    expect(await found("lend-failed")).toContain("Could not read the pool");
    expect(screen.queryByTestId("lend-pool-ptsi")).toBeNull();
    answers = true;
    await userEvent.click(screen.getByTestId("lend-retry"));
    await waitFor(() => expect(text("lend-supplied")).toBe("0.00"));
    expect(screen.queryByTestId("lend-failed")).toBeNull();
  });

  it("says when no pool is recorded, and when the pool's price is too old", async () => {
    show(async () => ({ available: false }));
    expect(await found("lend-none")).toBe("No lending pool is recorded for this deployment.");
  });

  it("says why the pool is not lending", async () => {
    show(async (real) => ({ ...((await real()) as Extract<Lending, { available: true }>), lends: false, priceAgeSecs: 30 * 3600 }));
    expect(await found("lend-closed")).toContain("refuses one older than a day");
  });

  it("offers the swap for the interest when the wallet is short of the debt, on a network only", async () => {
    const short = async (real: () => Promise<Lending>) => {
      const read = (await real()) as Extract<Lending, { available: true }>;
      return { ...read, account: { ...read.account!, supplied: units(100), owed: 600_000_001n, usdcWallet: units(60) } };
    };
    show(short, "normal", "testnet");
    expect(await found("lend-interest")).toContain("5.00 of its test XLM");
    expect(text("lend-owed")).toBe("60.0000001");
  });
});
