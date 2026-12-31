import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fill } from "@/lib/i18n";
import { COPY } from "@/lib/i18n/load";
import { MockClient, MockWorld, TEST_USDC, TEST_WALLET_BONDS, mockBackend, worthOf, type Desk, type Locale } from "@/lib/potosi";
import { TEST_ACCOUNT as ME, renderScreen, units } from "@/tests/render";
import { AccountScreen } from "./account-screen";

vi.mock("next/navigation", () => ({ usePathname: () => "/account", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

afterEach(() => vi.restoreAllMocks());

/** An account with nothing, with a thousand bonds, or with 300 dollars borrowed against them. */
function worldWith(state: "nothing" | "bonds" | "debt"): MockWorld {
  const world = new MockWorld();
  if (state === "nothing") return world;
  world.faucet(ME, TEST_WALLET_BONDS);
  if (state === "debt") {
    world.execute(ME, { kind: "deposit", user: ME, amount: TEST_WALLET_BONDS });
    world.execute(ME, { kind: "mint", user: ME, amount: units(300) });
  }
  return world;
}

async function show(world: MockWorld, locale: Locale = "en") {
  const shown = renderScreen(<AccountScreen />, { world, locale });
  await screen.findByTestId("held");
  return shown;
}
const text = (id: string) => screen.getByTestId(id).textContent;
const copper = () => [...document.querySelectorAll<HTMLElement>("a, button")].filter(({ className }) => /(^| )bg-primary( |$)/.test(className)).map(({ dataset }) => dataset.testid);

/** The account with this many dollars in the wallet and this much owed, whatever the rules would have allowed. */
function holding(world: MockWorld, ptsi: bigint, debt: bigint) {
  const { bond } = world.balances(ME);
  const position = world.position(ME);
  vi.spyOn(MockClient.prototype, "balances").mockResolvedValue({ bond, ptsi });
  vi.spyOn(MockClient.prototype, "position").mockResolvedValue({ ...position, debt });
}

describe("Home", () => {
  it("offers an empty account test USDC, as its one main button, and nothing to borrow yet", async () => {
    await show(worldWith("nothing"));
    expect(text("held")).toBe("$0.00");
    expect(text("home-earn-text")).toMatch(/^Treasury bonds earn \d+\.\d+% a year\.$/);
    expect(screen.getByTestId("home-earn-link").getAttribute("href")).toBe("/bonds");
    expect(text("home-borrow-text")).toBe("Get bonds first.");
    expect(within(screen.getByTestId("home-borrow")).queryByRole("link")).toBeNull();
    expect(copper()).toEqual(["get-usdc"]);
    expect(text("get-usdc")).toBe("Get 1,000 test USDC");
    // Nothing here gives bonds for nothing.
    expect(screen.queryByTestId("get-bonds")).toBeNull();
  });

  it("gives the test USDC there and counts it in the figure, and then its main button is buying bonds", async () => {
    const world = worldWith("nothing");
    await show(world);
    await userEvent.click(screen.getByTestId("get-usdc"));
    await waitFor(() => expect(text("held")).toBe("$1,000.00"));
    expect([world.desk(ME).usdc, world.balances(ME).bond]).toEqual([TEST_USDC, 0n]);
    expect(text("home-earn-text")).toBe("1,000 USDC ready to buy bonds.");
    expect(screen.queryByTestId("get-usdc")).toBeNull();
    expect([copper(), text("home-buy")]).toEqual([["home-buy"], "Buy bonds"]);
    fireEvent.click(screen.getByTestId("home-buy"));
    expect(await within(screen.getByTestId("sheet")).findByTestId("buy-continue")).toBeTruthy();
  });

  it("goes on to borrowing once the bonds are bought, and what the account has is what it paid", async () => {
    const world = worldWith("nothing");
    world.usdcFaucet(ME, TEST_USDC);
    const { bonds } = world.buyBonds(ME, ME, TEST_USDC, 0n);
    await show(world);
    expect(world.desk(ME).usdc).toBe(0n);
    // The desk keeps what does not make a whole unit of a bond: under a cent.
    expect(text("held")).toBe(units(1_000) === worthOf(bonds, world.price()) ? "$1,000.00" : "$999.99");
    expect(text("home-earn-text")).toMatch(/^Bonds \$(1,000\.00|999\.99) · /);
    expect(copper()).toEqual(["home-get"]);
  });

  it("offers no test bonds where there is no faucet", async () => {
    renderScreen(<AccountScreen />, { backend: { ...mockBackend(worldWith("nothing")), mode: "mainnet", demo: null } });
    await screen.findByTestId("held");
    expect(copper()).toEqual([]);
    expect(screen.getByTestId("home-earn-link")).toBeTruthy();
  });

  it("says with bonds and no debt what they are worth and how much can be borrowed", async () => {
    await show(worldWith("bonds"));
    expect(text("held")).toBe("$1,085.00");
    expect(text("home-earn-text")).toMatch(/^Bonds \$1,085\.00 · \d+\.\d+% a year$/);
    expect(text("home-borrow-text")).toBe("Up to $976.50. No interest.");
    expect(screen.getByTestId("home-borrow-link").getAttribute("href")).toBe("/loan");
    expect(copper()).toEqual(["home-get"]);
  });

  it("says with a debt what is owed and what is left to borrow, and borrowing leaves the figure as it was", async () => {
    await show(worldWith("debt"));
    expect(text("held")).toBe("$1,085.00");
    expect(text("home-borrow-text")).toBe("You owe $300.00 · Up to $676.50 more");
    expect(copper()).toEqual(["go-send"]);
  });

  it("has borrowing in copper while there are no dollars, over the same card, and its form opens there", async () => {
    await show(worldWith("bonds"));
    const button = within(screen.getByTestId("home-borrow")).getByTestId("home-get");
    expect([button.textContent, button.closest("a")]).toEqual(["Borrow", null]);
    fireEvent.click(button);
    expect(await within(screen.getByTestId("sheet")).findByTestId("get-continue")).toBeTruthy();
  });

  it("offers to borrow more when the dollars of a loan are gone, and says why when no more can be", async () => {
    const world = worldWith("debt");
    holding(world, 0n, units(300));
    await show(world);
    expect([text("home-get"), copper()]).toEqual(["Borrow more", ["home-get"]]);
    cleanup();
    holding(world, 0n, worthOf(TEST_WALLET_BONDS, world.price()));
    await show(world);
    expect(copper()).toEqual(["home-get"]);
    expect(document.getElementById(screen.getByTestId("home-get").getAttribute("aria-describedby")!)!.textContent).toBe("Not now");
  });

  it("never has two buttons in copper without bonds: the first steps come before sending", async () => {
    const world = worldWith("nothing");
    // Dollars that somebody sent, in an account that never had bonds.
    vi.spyOn(MockClient.prototype, "balances").mockResolvedValue({ bond: 0n, ptsi: units(5) });
    await show(world);
    expect([copper(), text("held")]).toEqual([["get-usdc"], "$5.00"]);
    cleanup();
    world.usdcFaucet(ME, TEST_USDC);
    await show(world);
    expect([copper(), text("held")]).toEqual([["home-buy"], "$1,005.00"]);
  });

  describe("where nobody sells bonds", () => {
    /** Testnet while no desk is recorded: `SorobanClient.sellsBonds` is false then. */
    class NoDesk extends MockClient {
      override readonly sellsBonds = false;
      override async desk(): Promise<Desk> {
        return { available: false };
      }
    }
    const without = async (world: MockWorld) => {
      renderScreen(<AccountScreen />, { world, backend: { ...mockBackend(world), mode: "testnet", demo: null, client: (account) => new NoDesk(world, account ?? "visitor") } });
      await screen.findByTestId("held");
    };

    it("gives the free test bonds as before, then sends, and then has nothing in copper", async () => {
      const world = worldWith("nothing");
      const balances = vi.spyOn(MockClient.prototype, "balances").mockResolvedValue({ bond: 0n, ptsi: units(5) });
      await without(world);
      expect(copper()).toEqual(["get-bonds"]);
      expect(document.body.textContent).not.toMatch(/USDC/);
      cleanup();
      // The faucet has no more for it, and its bonds are gone.
      world.faucet(ME);
      await without(world);
      await waitFor(() => expect(copper()).toEqual(["go-send"]));
      cleanup();
      balances.mockResolvedValue({ bond: 0n, ptsi: 0n });
      await without(world);
      await waitFor(() => expect(screen.getByTestId("operations").textContent).not.toBe(""));
      expect(copper()).toEqual([]);
    });

    it("has no line for USDC in the sum", async () => {
      await without(worldWith("debt"));
      fireEvent.click(screen.getByTestId("held-open"));
      const sheet = within(screen.getByTestId("sheet"));
      await sheet.findByTestId("have-total");
      for (const id of ["have-usdc", "have-usdc-note"]) expect(sheet.queryByTestId(id)).toBeNull();
    });
  });

  it("gives the free test bonds where the desk has sold everything, so that nobody is left without a way", async () => {
    const world = worldWith("nothing");
    vi.spyOn(MockClient.prototype, "desk").mockResolvedValue({ available: true, contract: "sim-desk", simulated: true, price: world.price().navAccrued, stock: 0n, usdc: 0n });
    await show(world);
    expect(copper()).toEqual(["get-bonds"]);
  });

  it("counts the test USDC in the figure and gives it a line of the sum, over the dollars, with what it is counted at", async () => {
    const world = worldWith("debt");
    world.usdcFaucet(ME, units(250));
    await show(world);
    expect(text("held")).toBe("$1,335.00");
    fireEvent.click(screen.getByTestId("held-open"));
    const sheet = within(screen.getByTestId("sheet"));
    const ids = [...(await sheet.findByTestId("have-total")).closest("dl")!.querySelectorAll<HTMLElement>("[data-testid]")].map(({ dataset }) => dataset.testid);
    expect(ids).toEqual(["have-bonds", "have-usdc", "have-dollars", "have-owed", "have-total"]);
    expect([...sheet.getByTestId("have-usdc").children].map(({ textContent }) => textContent)).toEqual(["+", "USDC", "$250.00"]);
    expect(within(sheet.getByTestId("have-total")).getByText("$1,335.00")).toBeTruthy();
    expect(sheet.getByTestId("have-usdc-note").textContent).toBe("The USDC is test USDC, counted at one dollar.");
  });

  it("shows a figure under zero with its sign and in red, on the page and in the sheet", async () => {
    const world = worldWith("debt");
    holding(world, 0n, worthOf(TEST_WALLET_BONDS, world.price()) + units(115));
    await show(world);
    expect(text("held")).toBe("-$115.00");
    expect(screen.getByTestId("held").className).toContain("text-danger");
    fireEvent.click(screen.getByTestId("held-open"));
    const total = within(screen.getByTestId("have-total")).getByText("-$115.00");
    expect(total.className).toContain("text-danger");
  });

  it("writes less than a cent under zero as zero", async () => {
    const world = worldWith("debt");
    holding(world, 0n, worthOf(TEST_WALLET_BONDS, world.price()) + 5n);
    await show(world);
    expect(text("held")).toBe("$0.00");
    expect(screen.getByTestId("held").className).not.toContain("text-danger");
  });

  it("says no amount to borrow when there is no price to lend at", async () => {
    const world = worldWith("bonds");
    const price = await new MockClient(world, ME).price();
    vi.spyOn(MockClient.prototype, "price").mockResolvedValue({ ...price, mintPrice: null });
    await show(world);
    expect(text("home-borrow-text")).toBe("Not now");
  });

  it.each(["held-open", "held-info"])("opens from %s what the figure is made of, with the address to copy", async (opener) => {
    const user = userEvent.setup();
    const written = vi.spyOn(navigator.clipboard, "writeText");
    await show(worldWith("debt"));
    fireEvent.click(screen.getByTestId(opener));
    const sheet = within(screen.getByTestId("sheet"));
    expect(sheet.getByTestId("sheet-title").textContent).toBe("What you have");
    const line = (id: string) => [...sheet.getByTestId(id).children].map(({ textContent }) => textContent);
    expect([line("have-bonds"), line("have-dollars"), line("have-owed"), line("have-total")]).toEqual([["", "Bonds", "$1,085.00"], ["+", "Dollars", "$300.00"], ["−", "You owe", "$300.00"], ["=", "You have", "$1,085.00"]]);
    expect(sheet.getByTestId("have-address").textContent).toContain(COPY.en.money.address);
    await user.click(sheet.getByTestId("have-copy"));
    expect(written.mock.calls).toEqual([[ME]]);
  });

  it("shows nothing of the wallet on the page", async () => {
    await show(worldWith("debt"));
    for (const id of ["tokens", "held-where", "account-custody", "ptsi-contract"]) expect(screen.queryByTestId(id)).toBeNull();
    expect(screen.getByRole("main").textContent).not.toContain(ME);
  });

  it.each(["es", "pt"] as const)("says the same in %s", async (locale) => {
    const { title, earn, borrow } = COPY[locale].money;
    await show(worldWith("nothing"), locale);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(title);
    expect(within(screen.getByTestId("home-earn-link")).getByRole("heading").textContent).toBe(earn.title);
    expect(text("home-borrow-text")).toBe(borrow.first);
    expect(text("get-usdc")).toBe(fill(COPY[locale].buy.getUsdc, { amount: "1.000" }));
    cleanup();
    const world = worldWith("nothing");
    world.usdcFaucet(ME, TEST_USDC);
    await show(world, locale);
    expect(text("home-earn-text")).toBe(fill(earn.ready, { usdc: "1.000 USDC" }));
    expect(text("home-buy")).toBe(COPY[locale].bonds.buy);
    fireEvent.click(screen.getByTestId("held-open"));
    expect((await screen.findByTestId("have-usdc-note")).textContent).toBe(COPY[locale].money.parts.usdcNote);
  });
});
