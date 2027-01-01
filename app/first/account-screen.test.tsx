import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fill } from "@/lib/i18n";
import { COPY } from "@/lib/i18n/load";
import { MockClient, MockWorld, TEST_USDC, TEST_WALLET_BONDS, mockBackend, worthOf, type Desk, type Locale } from "@/lib/potosi";
import { TEST_ACCOUNT as ME, renderScreen, units } from "@/tests/render";
import { takeOpening } from "@/app/ui/places";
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
/** The cards that are the next thing to do: in copper all of them, with no button inside. */
const next = () => [...document.querySelectorAll<HTMLElement>("[data-next]")].map(({ dataset }) => dataset.testid);
/** Everything in copper on the page: the buttons and the highlighted cards. One at most, ever. */
const accents = () => [...copper(), ...next()];

/** Presses a card. The page itself stays: jsdom has nowhere to go. */
const follow = (link: HTMLElement) => {
  link.addEventListener("click", (event) => event.preventDefault(), { once: true });
  fireEvent.click(link);
};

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
    // The card only leads to Loan: it is not the next thing to do, and has no button inside.
    expect(screen.getByTestId("home-borrow-link").getAttribute("href")).toBe("/loan");
    expect(within(screen.getByTestId("home-borrow")).queryByRole("button")).toBeNull();
    expect(accents()).toEqual(["get-usdc"]);
    expect(within(screen.getByTestId("test-money")).getByTestId("get-usdc")).toBeTruthy();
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
    expect(text("home-earn-text")).toBe("1,000 USDC ready · Buy bonds");
    for (const id of ["get-usdc", "test-money"]) expect(screen.queryByTestId(id)).toBeNull();
    // The card of Earn is the next thing to do: all of it leads there, and the form opens over that place.
    expect(accents()).toEqual(["home-earn"]);
    expect(within(screen.getByTestId("home-earn")).queryByRole("button")).toBeNull();
    expect(screen.getByTestId("home-earn-link").getAttribute("href")).toBe("/bonds");
    follow(screen.getByTestId("home-earn-link"));
    expect([takeOpening("/account"), takeOpening("/bonds"), takeOpening("/bonds")]).toEqual([null, "/buy", null]);
    expect(screen.queryByTestId("buy-continue")).toBeNull();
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
    expect(accents()).toEqual(["home-borrow"]);
  });

  it("offers no test bonds where there is no faucet", async () => {
    renderScreen(<AccountScreen />, { backend: { ...mockBackend(worldWith("nothing")), mode: "mainnet", demo: null } });
    await screen.findByTestId("held");
    // On mainnet it starts with money of one's own.
    expect(accents()).toEqual(["go-receive"]);
    expect(screen.getByTestId("home-earn-link")).toBeTruthy();
  });

  it("says with bonds and no debt what they are worth and how much can be borrowed", async () => {
    await show(worldWith("bonds"));
    expect(text("held")).toBe("$1,085.00");
    expect(text("home-earn-text")).toMatch(/^Bonds \$1,085\.00 · \d+\.\d+% a year$/);
    expect(text("home-borrow-text")).toBe("Up to $976.50 · Borrow");
    expect(screen.getByTestId("home-borrow-link").getAttribute("href")).toBe("/loan");
    expect(accents()).toEqual(["home-borrow"]);
  });

  it("says with a debt what is owed and what is left to borrow, and borrowing leaves the figure as it was", async () => {
    await show(worldWith("debt"));
    expect(text("held")).toBe("$1,085.00");
    expect(text("home-borrow-text")).toBe("You owe $300.00 · Up to $676.50 more");
    expect(accents()).toEqual(["go-send"]);
  });

  it("has borrowing in copper while there are no dollars, over the same card, and its form opens there", async () => {
    await show(worldWith("bonds"));
    const card = screen.getByTestId("home-borrow");
    expect([card.dataset.next, within(card).queryByRole("button"), copper()]).toEqual(["true", null, []]);
    // Borrowing is done on Loan: the whole card goes there, and the form opens over that place, never over Home.
    follow(within(card).getByTestId("home-borrow-link"));
    expect([takeOpening("/account"), takeOpening("/loan"), takeOpening("/loan")]).toEqual([null, "/get", null]);
    expect(screen.queryByTestId("get-continue")).toBeNull();
  });

  it("offers to borrow more when the dollars of a loan are gone, and says why when no more can be", async () => {
    const world = worldWith("debt");
    holding(world, 0n, units(300));
    await show(world);
    expect([text("home-borrow-text"), accents()]).toEqual(["You owe $300.00 · Up to $676.50 more · Borrow more", ["home-borrow"]]);
    follow(screen.getByTestId("home-borrow-link"));
    expect(takeOpening("/loan")).toBe("/get");
    cleanup();
    // With no more to borrow the card says only what is owed, and nothing asks for a press that would lead nowhere.
    holding(world, 0n, worthOf(TEST_WALLET_BONDS, world.price()));
    await show(world);
    expect([text("home-borrow-text"), accents()]).toEqual(["You owe $1,085.00", []]);
    follow(screen.getByTestId("home-borrow-link"));
    expect(takeOpening("/loan")).toBeNull();
  });

  it("never has two buttons in copper without bonds: the first steps come before sending", async () => {
    const world = worldWith("nothing");
    // Dollars that somebody sent, in an account that never had bonds.
    vi.spyOn(MockClient.prototype, "balances").mockResolvedValue({ bond: 0n, ptsi: units(5) });
    await show(world);
    expect([accents(), text("held")]).toEqual([["get-usdc"], "$5.00"]);
    cleanup();
    world.usdcFaucet(ME, TEST_USDC);
    await show(world);
    expect([accents(), text("held")]).toEqual([["home-earn"], "$1,005.00"]);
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
      expect(accents()).toEqual(["get-bonds"]);
      expect(document.body.textContent).not.toMatch(/USDC/);
      cleanup();
      // The faucet has no more for it, and its bonds are gone.
      world.faucet(ME);
      await without(world);
      await waitFor(() => expect(accents()).toEqual(["go-send"]));
      cleanup();
      balances.mockResolvedValue({ bond: 0n, ptsi: 0n });
      await without(world);
      await waitFor(() => expect(screen.getByTestId("operations").textContent).not.toBe(""));
      expect(accents()).toEqual([]);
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
    expect(accents()).toEqual(["get-bonds"]);
  });

  it("has one thing in copper in every state, a button or a card, and none where the next step cannot be done", async () => {
    const states: Array<[string, () => MockWorld, string[]]> = [
      ["nothing", () => worldWith("nothing"), ["get-usdc"]],
      ["test USDC and no bonds", () => { const world = worldWith("nothing"); world.usdcFaucet(ME, TEST_USDC); return world; }, ["home-earn"]],
      ["bonds and no dollars", () => worldWith("bonds"), ["home-borrow"]],
      ["dollars", () => worldWith("debt"), ["go-send"]],
    ];
    for (const [name, world, one] of states) {
      await show(world());
      expect([name, accents()]).toEqual([name, one]);
      // A highlighted card has no button inside, and the row of test money is only there with nothing.
      expect([name, document.querySelectorAll("[data-next] button").length, screen.queryByTestId("test-money") !== null]).toEqual([name, 0, name === "nothing"]);
      cleanup();
    }
  });

  it("highlights no card where its step cannot be done: an account that was stopped, or no price to lend at", async () => {
    // Test USDC and no bonds, in an account that the issuer stopped: it cannot buy.
    const stopped = worldWith("nothing");
    stopped.usdcFaucet(ME, TEST_USDC);
    const position = stopped.position(ME);
    vi.spyOn(MockClient.prototype, "position").mockResolvedValue({ ...position, state: "frozen" });
    await show(stopped);
    expect([accents(), screen.getByTestId("home-earn").dataset.next]).toEqual([[], undefined]);
    follow(screen.getByTestId("home-earn-link"));
    expect(takeOpening("/bonds")).toBeNull();
    cleanup();
    vi.restoreAllMocks();
    // Bonds and no dollars, and no price to lend at.
    const world = worldWith("bonds");
    const price = await new MockClient(world, ME).price();
    vi.spyOn(MockClient.prototype, "price").mockResolvedValue({ ...price, mintPrice: null });
    await show(world);
    expect([accents(), screen.getByTestId("home-borrow").dataset.next]).toEqual([[], undefined]);
    follow(screen.getByTestId("home-borrow-link"));
    expect(takeOpening("/loan")).toBeNull();
  });

  it("counts the test USDC in the figure and gives it a line of the sum, over the dollars, with what it is counted at", async () => {
    const world = worldWith("debt");
    world.usdcFaucet(ME, units(250));
    await show(world);
    expect(text("held")).toBe("$1,335.00");
    fireEvent.click(screen.getByTestId("held-open"));
    const sheet = within(screen.getByTestId("sheet"));
    // The sum on top, and under it the lines that make it.
    const total = await sheet.findByTestId("have-total");
    const list = sheet.getByTestId("have-usdc").closest("dl")!;
    expect([total.textContent, total.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING]).toEqual(["$1,335.00", Node.DOCUMENT_POSITION_FOLLOWING]);
    const ids = [...list.querySelectorAll<HTMLElement>("[data-testid]")].map(({ dataset }) => dataset.testid);
    expect(ids).toEqual(["have-bonds", "have-usdc", "have-dollars", "have-owed"]);
    expect([...sheet.getByTestId("have-usdc").children].map(({ textContent }) => textContent)).toEqual(["USDC", "$250.00"]);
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

  it.each(["held-open", "held-info"])("opens from %s what the figure is made of: the total on top and a plain line for each part, without the address", async (opener) => {
    await show(worldWith("debt"));
    fireEvent.click(screen.getByTestId(opener));
    const sheet = within(screen.getByTestId("sheet"));
    expect(sheet.getByTestId("sheet-title").textContent).toBe("What you have");
    const line = (id: string) => [...sheet.getByTestId(id).children].map(({ textContent }) => textContent);
    expect([line("have-bonds"), line("have-dollars"), line("have-owed")]).toEqual([["Bonds", "$1,085.00"], ["Dollars", "$300.00"], ["You owe", "-$300.00"]]);
    expect([sheet.getByTestId("have-total").textContent, sheet.getByTestId("have-total").parentElement!.textContent]).toEqual(["$1,085.00", "You have$1,085.00"]);
    // The address is in Receive and in the profile, not here.
    for (const id of ["have-address", "have-copy"]) expect(sheet.queryByTestId(id)).toBeNull();
    expect(screen.getByTestId("sheet").textContent).not.toContain(ME);
  });

  it("gives a line of the sum only to what is not zero", async () => {
    await show(worldWith("bonds"));
    fireEvent.click(screen.getByTestId("held-open"));
    const sheet = within(screen.getByTestId("sheet"));
    expect((await sheet.findByTestId("have-total")).textContent).toBe("$1,085.00");
    const ids = [...sheet.getByTestId("have-bonds").closest("dl")!.querySelectorAll<HTMLElement>("[data-testid]")].map(({ dataset }) => dataset.testid);
    expect(ids).toEqual(["have-bonds"]);
    expect(sheet.queryByTestId("have-usdc-note")).toBeNull();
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
    expect(text("home-earn-text")).toBe(fill(earn.buy, { usdc: "1.000 USDC" }));
    expect(accents()).toEqual(["home-earn"]);
    fireEvent.click(screen.getByTestId("held-open"));
    expect((await screen.findByTestId("have-usdc-note")).textContent).toBe(COPY[locale].money.parts.usdcNote);
  });
});
