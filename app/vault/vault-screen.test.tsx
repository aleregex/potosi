import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { HOUR, type MockWorld } from "@/lib/potosi";
import { TEST_ACCOUNT, renderScreen, units } from "@/tests/render";
import { VaultScreen } from "./vault-screen";

describe("My vault screen", () => {
  it("offers to create a test account when there is none", async () => {
    const { world } = renderScreen(<VaultScreen />, { account: null });
    expect(screen.getByTestId("account-gate")).toBeTruthy();
    await userEvent.click(screen.getByTestId("enter-demo"));
    const address = (await screen.findByTestId("account-address")).textContent as string;
    expect(address.startsWith("demo-")).toBe(true);
    expect(world.balances(address).bond).toBe(units(10_000));
    expect(screen.getByTestId("stat-bond-balance").textContent).toBe("10,000.00");
  });

  it("renders an empty position", async () => {
    renderScreen(<VaultScreen />, { scenario: "empty" });
    expect((await screen.findByTestId("position-state")).textContent).toBe("Active");
    expect(screen.getByTestId("empty-notice")).toBeTruthy();
    expect(screen.getByTestId("stat-collateral").textContent).toBe("0.00");
    expect(screen.getByTestId("stat-debt").textContent).toBe("0.00");
    expect(screen.getByTestId("limit-percent").textContent).toBe("90%");
    expect(screen.getByTestId("limit-available").textContent).toContain("0.00");
  });

  it("renders a normal position with its limit and room left", async () => {
    renderScreen(<VaultScreen />, { scenario: "normal" });
    expect((await screen.findByTestId("stat-collateral")).textContent).toBe("1,000.00");
    expect(screen.getByTestId("stat-debt").textContent).toBe("500.00");
    expect(screen.getByTestId("stat-ptsi-balance").textContent).toBe("500.00");
    expect(screen.getByTestId("limit-max").textContent).toContain("976.50");
    expect(screen.getByTestId("limit-available").textContent).toContain("476.50");
    expect(screen.queryByTestId("empty-notice")).toBeNull();
    expect(screen.queryByTestId("frozen-notice")).toBeNull();
  });

  it("renders a frozen position and says it can still repay", async () => {
    renderScreen(<VaultScreen />, { scenario: "frozen" });
    expect((await screen.findByTestId("position-state")).textContent).toBe("Frozen");
    expect(screen.getByTestId("frozen-notice").textContent).toContain("It can still pay back");
    expect(screen.getByTestId("limit-available").textContent).toContain("0.00");
  });

  it("says in a frozen position what stopped and what still works", async () => {
    renderScreen(<VaultScreen />, { scenario: "frozen" });
    const notice = (await screen.findByTestId("frozen-notice")).textContent;
    expect(notice).toContain("Stopped: locking bonds, getting dollars, paying, selling and taking bonds out.");
    expect(notice).toContain("Still works: paying back.");
    expect(screen.queryByTestId("unbooked-loss-notice")).toBeNull();
  });

  it("says when bonds are missing from the vault, how many, and that paying back still works", async () => {
    const { world } = renderScreen(<VaultScreen />, { scenario: "normal" });
    await screen.findByTestId("next-step");
    expect(screen.queryByTestId("unbooked-loss-notice")).toBeNull();
    act(() => world.issuerClawback(units(10)));
    const notice = (await screen.findByTestId("unbooked-loss-notice")).textContent;
    expect(notice).toContain("10.00 TBOND less than it should");
    expect(notice).toContain("Stopped for everyone: taking bonds out, getting dollars, paying, selling and swapping PTSI for bonds.");
    expect(notice).toContain("Still works: paying back.");
    // The position itself is not frozen, and there is no room to get more dollars.
    expect(screen.getByTestId("position-state").textContent).toBe("Active");
    expect(screen.getByTestId("limit-available").textContent).toContain("0.00");
    expect(screen.queryByTestId("next-step")).toBeNull();

    act(() => world.adminWriteOffLoss());
    await waitFor(() => expect(screen.queryByTestId("unbooked-loss-notice")).toBeNull());
  });

  it("previews a deposit, applies it on confirm and shows the simulated hash", async () => {
    const user = userEvent.setup();
    const { world } = renderScreen(<VaultScreen />, { scenario: "empty" });
    await user.type(await screen.findByTestId("deposit-amount"), "1000");
    await user.click(screen.getByTestId("deposit-review"));
    const preview = await screen.findByTestId("deposit-preview");
    expect(preview.textContent).toContain("-1,000.00 TBOND");
    expect(preview.textContent).toContain("+1,000.00 TBOND");
    expect(world.position(TEST_ACCOUNT).collateral).toBe(0n); // nothing happened yet
    await user.click(screen.getByTestId("deposit-confirm"));
    expect((await screen.findByTestId("deposit-result")).textContent).toContain("sim-");
    expect(world.position(TEST_ACCOUNT).collateral).toBe(units(1_000));
    await waitFor(() => expect(screen.getByTestId("stat-collateral").textContent).toBe("1,000.00"));
  });

  it("explains a rejection in one sentence and changes nothing", async () => {
    const user = userEvent.setup();
    const { world } = renderScreen(<VaultScreen />, { scenario: "normal" });
    await user.click(await screen.findByTestId("tab-mint"));
    await user.type(screen.getByTestId("mint-amount"), "476.5000001");
    await user.click(screen.getByTestId("mint-review"));
    expect((await screen.findByTestId("mint-rejection")).textContent).toContain("Above the current limit.");
    expect(world.position(TEST_ACCOUNT).debt).toBe(units(500));
  });

  it("mints exactly the room left with the Max shortcut", async () => {
    const user = userEvent.setup();
    const { world } = renderScreen(<VaultScreen />, { scenario: "normal" });
    await user.click(await screen.findByTestId("tab-mint"));
    await user.click(screen.getByTestId("mint-max"));
    await user.click(screen.getByTestId("mint-review"));
    await user.click(await screen.findByTestId("mint-confirm"));
    await screen.findByTestId("mint-result");
    expect(world.position(TEST_ACCOUNT).debt).toBe(9_765_000_000n);
  });

  it("refuses text that is not an amount", async () => {
    const user = userEvent.setup();
    renderScreen(<VaultScreen />, { scenario: "normal" });
    await user.click(await screen.findByTestId("tab-deposit"));
    await user.type(screen.getByTestId("deposit-amount"), "12abc");
    await user.click(screen.getByTestId("deposit-review"));
    expect((await screen.findByTestId("deposit-rejection")).textContent).toContain("Enter an amount");
  });

  /** 1,000 bonds locked and the most dollars they give on Friday. */
  function borrowTheMost(world: MockWorld) {
    world.execute(TEST_ACCOUNT, { kind: "deposit", user: TEST_ACCOUNT, amount: units(1_000) });
    world.execute(TEST_ACCOUNT, { kind: "mint", user: TEST_ACCOUNT, amount: 9_765_000_000n });
  }

  /** The issuer reports a value 1% lower, once an hour. More than 1% a day needs the admin to lift the limit. */
  function lowerPrice(world: MockWorld, reports: number) {
    world.params.maxNavJumpBps = 10_000;
    for (let report = 0; report < reports; report += 1) {
      world.advance(HOUR);
      const { nav } = world.price();
      world.reportNav(nav - nav / 100n, world.now());
    }
  }

  const SOLD_RULE = "take locked bonds worth that amount plus 2%";

  it("says that an old price alone closes nothing when the debt is above the limit", async () => {
    const { world } = renderScreen(<VaultScreen />, { scenario: "empty" });
    borrowTheMost(world);
    world.advanceToWeekday(0);
    const notice = (await screen.findByTestId("over-limit-notice")).textContent;
    expect(screen.getByTestId("above-limit-text").textContent).toContain(
      "you cannot get more dollars or take bonds out until you pay back or the limit rises",
    );
    expect(notice).toContain("Nothing is sold: the limit falls when the official price is old, and that alone never closes an account.");
    expect(notice).not.toContain("24 hours");
    expect(notice).not.toContain(SOLD_RULE);
    expect(screen.queryByTestId("over-close-line-text")).toBeNull();
    expect(screen.getByTestId("limit-percent").textContent).toBe("85%");
    // The notice says what to do, so there is no second suggestion.
    expect(screen.queryByTestId("next-step")).toBeNull();
  });

  it("keeps saying so while a lower price leaves the debt under the close line", async () => {
    const { world } = renderScreen(<VaultScreen />, { scenario: "empty" });
    borrowTheMost(world);
    lowerPrice(world, 2);
    expect((await screen.findByTestId("above-limit-text")).textContent).toContain("Nothing is sold");
    expect(screen.queryByTestId("over-close-line-text")).toBeNull();
  });

  it("warns that anyone may pay back and take bonds once a price fall passes the close line", async () => {
    const { world } = renderScreen(<VaultScreen />, { scenario: "empty" });
    borrowTheMost(world);
    lowerPrice(world, 3);
    const notice = (await screen.findByTestId("over-close-line-text")).textContent;
    expect(notice).toContain("What you owe is above 92% of your locked bonds' value.");
    expect(notice).toContain("Once 24 hours have passed since someone reported it");
    expect(notice).toContain(SOLD_RULE);
    expect(notice).toContain("Pay back or lock more bonds to get under it.");
    expect(screen.queryByTestId("above-limit-text")).toBeNull();
    expect(screen.queryByTestId("next-step")).toBeNull();
  });

  it("says in one sentence where the account stands", async () => {
    const { world } = renderScreen(<VaultScreen />, { scenario: "empty" });
    const status = () => screen.getByTestId("vault-status").textContent;
    await screen.findByTestId("vault-status");
    expect(status()).toBe("You have 10,000.00 bonds in your wallet and nothing locked yet.");
    act(() => void world.execute(TEST_ACCOUNT, { kind: "deposit", user: TEST_ACCOUNT, amount: units(1_000) }));
    await waitFor(() => expect(status()).toBe("You have 1,000.00 bonds locked and owe nothing."));
    act(() => void world.execute(TEST_ACCOUNT, { kind: "mint", user: TEST_ACCOUNT, amount: 9_765_000_000n }));
    await waitFor(() => expect(status()).toBe("You have 976.50 dollars to spend and owe 976.50, backed by 1,000.00 locked bonds."));
    act(() => world.advanceToWeekday(0));
    await waitFor(() => expect(status()).toBe("You owe 976.50 dollars, above today's limit of 922.25."));
    act(() => lowerPrice(world, 3));
    await waitFor(() => expect(status()).toBe("You owe 976.50 dollars, more than 92% of what your locked bonds are worth."));
  });

  it("opens one form at a time and closes it", async () => {
    renderScreen(<VaultScreen />, { scenario: "normal" });
    await userEvent.click(await screen.findByTestId("tab-mint"));
    await userEvent.click(screen.getByTestId("tab-repay"));
    expect(screen.queryByTestId("mint-panel")).toBeNull();
    expect(screen.getByTestId("repay-panel")).toBeTruthy();
    await userEvent.click(screen.getByTestId("action-close"));
    expect(screen.queryByTestId("repay-panel")).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId("tab-repay"));
  });

  const nextStep = async () => (await screen.findByTestId("next-step")).textContent;

  it.each([
    ["empty", "Lock some bonds to start", "tab-deposit"],
    ["normal", "Pay someone, or pay back to unlock your bonds", "tab-repay"],
  ] as const)("says what to do with a %s position and opens that tab", async (scenario, text, tab) => {
    renderScreen(<VaultScreen />, { scenario });
    expect(await nextStep()).toContain(text);
    await userEvent.click(screen.getByTestId("next-step-action"));
    expect(screen.getByTestId(tab).getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(screen.getByTestId(tab));
  });

  it("suggests getting dollars when bonds are locked and nothing is owed", async () => {
    const { world } = renderScreen(<VaultScreen />, { scenario: "empty" });
    world.execute(TEST_ACCOUNT, { kind: "deposit", user: TEST_ACCOUNT, amount: units(1_000) });
    expect(await screen.findByText("Get dollars against your bonds")).toBeTruthy();
    await userEvent.click(screen.getByTestId("next-step-action"));
    expect(screen.getByTestId("tab-mint").getAttribute("aria-selected")).toBe("true");
  });

  it("points to selling bonds when the dollars are spent and something is still owed", async () => {
    const { world } = renderScreen(<VaultScreen />, { scenario: "normal" });
    world.execute(TEST_ACCOUNT, { kind: "pay", user: TEST_ACCOUNT, to: "supplier", amount: units(1) });
    world.execute(TEST_ACCOUNT, { kind: "repay", user: TEST_ACCOUNT, amount: units(500) });
    expect(await screen.findByText(/You have spent your dollars/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sell bonds for dollars" }).getAttribute("href")).toBe("/sell");
    expect(screen.queryByTestId("next-step-action")).toBeNull();
  });

  it("leaves the suggestion to the notices when the position is frozen", async () => {
    renderScreen(<VaultScreen />, { scenario: "frozen" });
    await screen.findByTestId("frozen-notice");
    expect(screen.queryByTestId("next-step")).toBeNull();
  });

  it("names the tabs with plain verbs", async () => {
    renderScreen(<VaultScreen />, { scenario: "empty" });
    await screen.findByTestId("tab-deposit");
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Lock bonds", "Get dollars", "Pay back", "Take bonds out"]);
  });
});
