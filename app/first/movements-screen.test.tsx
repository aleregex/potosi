import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MockWorld, SCALE, TEST_USDC, TEST_WALLET_BONDS } from "@/lib/potosi";
import { renderScreen } from "@/tests/render";
import { MovementsScreen } from "./movements-screen";

vi.mock("next/navigation", () => ({ usePathname: () => "/movements", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const ME = "visitor-1";
const SHOP = "the-shop";
let world: MockWorld;

beforeEach(() => {
  window.sessionStorage.clear();
  world = new MockWorld();
});

const show = () => renderScreen(<MovementsScreen />, { world, account: ME, locale: "en" });
const kinds = () => screen.queryAllByTestId("operation").map(({ dataset }) => dataset.kind);
const chips = () => within(screen.getByTestId("movement-filter")).getAllByRole("button");
const pressed = () => chips().filter((chip) => chip.getAttribute("aria-pressed") === "true").map(({ textContent }) => textContent);
const press = (id: string) => fireEvent.click(screen.getByTestId(`filter-${id}`));

/** Bought, locked twice, borrowed, sent, paid somebody, paid back and unlocked: newest first in the list. */
function busy() {
  world.usdcFaucet(ME, TEST_USDC);
  world.buyBonds(ME, ME, 500n * SCALE, 0n);
  world.execute(ME, { kind: "deposit", user: ME, amount: 100n * SCALE });
  world.execute(ME, { kind: "deposit", user: ME, amount: 200n * SCALE });
  world.execute(ME, { kind: "mint", user: ME, amount: 50n * SCALE });
  world.execute(ME, { kind: "send", user: ME, to: SHOP, amount: 5n * SCALE });
  world.execute(ME, { kind: "pay", user: ME, to: SHOP, amount: 3n * SCALE });
  world.execute(ME, { kind: "repay", user: ME, amount: 10n * SCALE });
  world.execute(ME, { kind: "withdraw", user: ME, amount: SCALE });
}
const ALL = ["withdraw", "repay", "pay", "send", "mint", "deposit", "deposit", "buy"];

describe("the filter of the activity", () => {
  it("has a chip for each kind that is in the list, after All, and starts with everything", async () => {
    busy();
    show();
    await screen.findAllByTestId("operation");
    const filter = screen.getByRole("group", { name: "Show" });
    expect(filter).toBe(screen.getByTestId("movement-filter"));
    // In the order of the chips, not of the list. What was paid to somebody is with what was sent, and nothing was sold or received.
    expect(chips().map(({ textContent }) => textContent)).toEqual(["All", "Bought", "Borrowed", "Paid back", "Locked", "Unlocked", "Sent"]);
    expect(pressed()).toEqual(["All"]);
    expect(kinds()).toEqual(ALL);
    // Each says whether it is on, and takes the keyboard.
    for (const chip of chips()) expect([chip.getAttribute("type"), chip.hasAttribute("aria-pressed"), chip.tabIndex]).toEqual(["button", true, 0]);
  });

  it("narrows the list to one kind, and to several at once", async () => {
    busy();
    show();
    await screen.findAllByTestId("operation");
    press("deposit");
    expect([kinds(), pressed()]).toEqual([["deposit", "deposit"], ["Locked"]]);
    press("mint");
    expect([kinds(), pressed()]).toEqual([["mint", "deposit", "deposit"], ["Borrowed", "Locked"]]);
    press("send");
    // Sent has both the dollars sent and the ones paid to somebody.
    expect(kinds()).toEqual(["pay", "send", "mint", "deposit", "deposit"]);
    expect(pressed()).toEqual(["Borrowed", "Locked", "Sent"]);
  });

  it("takes a kind out again with a second press, and All turns every one off", async () => {
    busy();
    show();
    await screen.findAllByTestId("operation");
    press("deposit");
    press("mint");
    press("deposit");
    expect([kinds(), pressed()]).toEqual([["mint"], ["Borrowed"]]);
    press("mint");
    // With none on, it is everything again, and All says so.
    expect([kinds(), pressed()]).toEqual([ALL, ["All"]]);
    press("buy");
    press("repay");
    press("all");
    expect([kinds(), pressed()]).toEqual([ALL, ["All"]]);
  });

  it("only narrows what was read: the days stay, without the ones that have nothing left, and a row still opens its receipt", async () => {
    world.faucet(ME, TEST_WALLET_BONDS);
    world.execute(ME, { kind: "deposit", user: ME, amount: 100n * SCALE });
    world.advance(24 * 3_600);
    world.execute(ME, { kind: "mint", user: ME, amount: 50n * SCALE });
    world.execute(ME, { kind: "deposit", user: ME, amount: 7n * SCALE });
    show();
    await screen.findAllByTestId("operation");
    const days = () => screen.getAllByTestId("operations-day").map((day) => [within(day).getByRole("heading").textContent, within(day).getAllByTestId("operation").length]);
    expect(days()).toEqual([["Today", 2], ["Yesterday", 2]]);
    press("mint");
    expect(days()).toEqual([["Today", 1]]);
    press("deposit");
    expect(days()).toEqual([["Today", 2], ["Yesterday", 1]]);
    const [first] = screen.getAllByTestId("operation");
    fireEvent.click(within(first).getByRole("button"));
    expect(screen.getByTestId<HTMLDialogElement>("sheet").open).toBe(true);
    expect((await screen.findByTestId("receipt-amount")).textContent).toBe("7\u00a0bonds");
  });

  it("is not there for a list of one kind, nor for an empty one", async () => {
    world.faucet(ME, TEST_WALLET_BONDS);
    const one = show();
    await screen.findAllByTestId("operation");
    expect(screen.queryByTestId("movement-filter")).toBeNull();
    one.unmount();
    world = new MockWorld();
    show();
    await screen.findByTestId("activity-empty");
    expect(screen.queryByTestId("movement-filter")).toBeNull();
  });

  it("offers Received to whoever was sent dollars", async () => {
    busy();
    world.faucet(SHOP, TEST_WALLET_BONDS);
    world.execute(SHOP, { kind: "deposit", user: SHOP, amount: SCALE });
    renderScreen(<MovementsScreen />, { world, account: SHOP, locale: "en" });
    await screen.findAllByTestId("operation");
    // Test bonds that were given have no chip: they are in the list only while everything is.
    expect(chips().map(({ textContent }) => textContent)).toEqual(["All", "Locked", "Received"]);
    expect(kinds()).toContain("faucet");
    press("receive");
    expect(kinds()).toEqual(["receive"]);
  });
});
