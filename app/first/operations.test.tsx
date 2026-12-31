import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MockClient, MockWorld, SCALE, TEST_WALLET_BONDS } from "@/lib/potosi";
import { renderScreen } from "@/tests/render";
import { AccountScreen } from "./account-screen";
import { OperationsScreen } from "./operations-screen";

vi.mock("next/navigation", () => ({ usePathname: () => "/account", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const ME = "visitor-1";
let world: MockWorld;

beforeEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
  world = new MockWorld();
  world.faucet(ME, TEST_WALLET_BONDS);
});

/** With the bonds that came, that many operations in all. */
const operations = (count: number) => {
  for (let done = 1; done < count; done += 1) world.execute(ME, { kind: "deposit", user: ME, amount: SCALE });
};
const show = () => renderScreen(<AccountScreen />, { world, account: ME, locale: "en" });
const rows = async () => (await screen.findAllByTestId("operation")).length;

describe("the operations of an account", () => {
  it("are the last three, with the way to all of them", async () => {
    operations(8);
    show();
    expect(await rows()).toBe(3);
    const more = screen.getByTestId("operations-all");
    expect([more.textContent, more.getAttribute("href")]).toEqual(["Show all 8", "/operations"]);
  });

  it("have no way to more when there are no more", async () => {
    operations(3);
    show();
    expect(await rows()).toBe(3);
    expect(screen.queryByTestId("operations-all")).toBeNull();
  });

  it("are all on their own screen, by day, each with its receipt", async () => {
    operations(5);
    world.advance(24 * 3_600);
    world.execute(ME, { kind: "withdraw", user: ME, amount: SCALE });
    renderScreen(<OperationsScreen />, { world, account: ME, locale: "en" });
    expect(await rows()).toBe(6);
    const days = screen.getAllByTestId("operations-day");
    expect(days.map((day) => [within(day).getByRole("heading").textContent, within(day).getAllByTestId("operation").length])).toEqual([["Today", 1], ["Yesterday", 5]]);
    const [first] = screen.getAllByTestId("operation");
    expect(first.textContent).toContain("Done.");
    fireEvent.click(within(first).getByRole("button"));
    expect(screen.getByTestId<HTMLDialogElement>("sheet").open).toBe(true);
    expect((await screen.findByTestId("receipt-amount")).textContent).toBe("1 bond");
    fireEvent.click(screen.getByTestId("back-to-account"));
    expect(screen.getByTestId<HTMLDialogElement>("sheet").open).toBe(false);
  });

  it("are not there yet for a new account, whose activity says what will be and leads to the account", async () => {
    renderScreen(<OperationsScreen />, { world: new MockWorld(), account: ME, locale: "en" });
    const empty = await screen.findByTestId("activity-empty");
    expect(within(empty).getByRole("heading").textContent).toBe("Nothing yet");
    expect(empty.textContent).toContain("will appear here");
    expect(within(empty).getByRole("link").getAttribute("href")).toBe("/account");
    expect(screen.queryByTestId("operation")).toBeNull();
  });

  it("are grey rows while they are read, never a list that looks empty", async () => {
    vi.spyOn(MockClient.prototype, "activityOf").mockReturnValue(new Promise(() => {}));
    show();
    const loading = await screen.findByTestId("operations-loading");
    expect(within(loading).getByRole("status").textContent).toBe("Reading your account");
    expect(within(screen.getByTestId("operations")).queryByText(/will appear here/)).toBeNull();
  });
});

describe("what the account cannot do yet", () => {
  it("is a drawing and a word like the others, only quieter, and tells a screen reader why", async () => {
    world = new MockWorld();
    show();
    const buttons = within(await screen.findByTestId("rows")).getAllByRole("button");
    expect(buttons.map(({ textContent }) => textContent)).toEqual(["Take out", "Give back", "Sell", "More"]);
    const why = (button: HTMLElement) => {
      const id = button.getAttribute("aria-describedby");
      return id && document.getElementById(id);
    };
    expect(buttons.map((button) => (why(button) || null)?.textContent ?? null)).toEqual(["Needs bonds", "Nothing owed", "Needs bonds", null]);
    // What it says is for the screen reader alone.
    for (const button of buttons) expect((why(button) || null)?.hidden ?? true).toBe(true);
    expect(buttons.map(({ className }) => className.includes("text-muted"))).toEqual([true, true, true, false]);
    // All of them open, with the keyboard too.
    for (const button of buttons) expect([button.getAttribute("aria-disabled"), button.hasAttribute("disabled"), button.tabIndex]).toEqual([null, false, 0]);
  });

  it("comes after the growth of the bonds, which is the first thing under what they are worth", async () => {
    const order = () => [...screen.getByRole("main").querySelectorAll<HTMLElement>("[data-testid]")].filter((part) => !part.closest("[data-testid=growth] *")).map(({ dataset }) => dataset.testid).filter((id) => ["certificate", "growth", "growth-empty", "main-buttons", "rows", "row-dollars", "operations"].includes(id!));
    operations(2);
    const some = show();
    await screen.findByTestId("growth");
    expect(order()).toEqual(["certificate", "growth", "main-buttons", "rows", "row-dollars", "operations"]);
    some.unmount();
    world = new MockWorld();
    show();
    await screen.findByTestId("growth-empty");
    expect(order()).toEqual(["certificate", "growth-empty", "main-buttons", "rows", "row-dollars", "operations"]);
  });

  it("shows each action once", async () => {
    operations(2);
    show();
    await screen.findByTestId("rows");
    for (const id of ["buy-bonds", "go-get", "go-give-back", "go-sell", "go-more"]) expect(screen.getAllByTestId(id)).toHaveLength(1);
    expect(within(screen.getByTestId("rows")).getAllByRole("button").map(({ dataset }) => dataset.testid)).toEqual(["go-give-back", "go-sell", "go-more"]);
  });
});

describe("the drawings", () => {
  it("say nothing by themselves, and what is only a drawing has a name", async () => {
    show();
    await screen.findByTestId("rows");
    for (const drawing of document.querySelectorAll("svg")) expect(drawing.getAttribute("aria-hidden") ?? drawing.getAttribute("role")).toMatch(/^(true|img)$/);
    for (const button of document.querySelectorAll("button, a, summary")) expect((button.textContent + (button.getAttribute("aria-label") ?? "")).trim()).not.toBe("");
  });
});
