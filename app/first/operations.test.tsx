import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MockClient, MockWorld, SCALE, TEST_WALLET_BONDS } from "@/lib/potosi";
import { renderScreen } from "@/tests/render";
import { AccountScreen } from "./account-screen";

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
  it("are the last five, and all of them after one press", async () => {
    operations(8);
    show();
    expect(await rows()).toBe(5);
    const more = screen.getByTestId("operations-all");
    expect([more.textContent, more.getAttribute("aria-expanded")]).toEqual(["Show all 8", "false"]);
    fireEvent.click(more);
    expect(await rows()).toBe(8);
    expect([more.textContent, more.getAttribute("aria-expanded")]).toEqual(["Show fewer", "true"]);
    fireEvent.click(more);
    expect(await rows()).toBe(5);
  });

  it("have no button for more when there are no more", async () => {
    operations(5);
    show();
    expect(await rows()).toBe(5);
    expect(screen.queryByTestId("operations-all")).toBeNull();
  });

  it("are grey rows while they are read, never a list that looks empty", async () => {
    vi.spyOn(MockClient.prototype, "activityOf").mockReturnValue(new Promise(() => {}));
    show();
    const loading = await screen.findByTestId("operations-loading");
    expect(within(loading).getByRole("status").textContent).toBe("Reading your account");
    expect(within(screen.getByTestId("operations")).queryByText(/yet/)).toBeNull();
  });
});

describe("what the account cannot do yet", () => {
  it("says why under each action, which opens all the same", async () => {
    world = new MockWorld();
    show();
    const others = await screen.findByTestId("rows");
    expect(within(others).getAllByRole("button").map(({ textContent }) => textContent)).toEqual(["Take outNeeds bonds", "Give backNothing owed", "SellNeeds bonds", "More"]);
    for (const button of within(others).getAllByRole("button")) expect(button.getAttribute("aria-disabled")).toBeNull();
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
