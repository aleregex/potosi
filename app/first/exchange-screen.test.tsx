import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PotosiError, MockWorld, SCALE, mockBackend, quoteOf, type Backend, type ExchangeKind, type ExchangeQuote, type Standing } from "@/lib/potosi";
import { TEST_ACCOUNT, goOn, renderScreen, units } from "@/tests/render";
import { AccountScreen } from "./account-screen";
import { BondsScreen } from "./bonds-screen";
import { LoanScreen } from "./loan-screen";

vi.mock("next/navigation", () => ({ usePathname: () => "/account", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const TRUST = "USTRY:GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC";
const quoteExchange = vi.fn<(user: string, kind: ExchangeKind, amount: bigint) => Promise<ExchangeQuote>>();
const exchange = vi.fn();
const standing = (over: Partial<Standing> = {}): Standing => ({ account: { cap: units(35), used: 0n }, total: { cap: units(60), used: units(34) }, room: units(26), trustsBond: false, trustsUsdc: true, usdc: 0n, ...over });

/** The simulated rules with the caps, the USDC and the swaps of mainnet. */
function mainnet(world: MockWorld, own: Standing): Backend {
  const backend = { ...mockBackend(world), mode: "mainnet", demo: null } as Backend;
  const make = backend.client;
  return { ...backend, client: (who) => Object.assign(make(who), { standing: async () => own, quoteExchange, exchange }) };
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  quoteExchange.mockImplementation(async (_user, kind, amount) =>
    quoteOf({ kind, amount, receives: (amount * 96n) / 100n, reference: SCALE, pool: kind.startsWith("to_") ? { ptsi: units(30), usdc: units(30) } : null, trust: kind === "buy_bond" ? TRUST : null }),
  );
  exchange.mockRejectedValue(new PotosiError("WalletDeclined"));
});

const rich = (bonds = 0) => {
  const world = new MockWorld();
  if (bonds > 0) world.faucet(TEST_ACCOUNT, units(bonds));
  return world;
};
const text = (id: string) => screen.getByTestId(id).textContent;

describe("the way through on mainnet", () => {
  it("starts with buying bonds when there is USDC, and buys with the terms, the least and two steps in view", async () => {
    renderScreen(<AccountScreen />, { backend: mainnet(rich(), standing({ usdc: 14_147_540n })) });
    await waitFor(() => expect(screen.getByTestId("home-earn").dataset.next).toBe("true"));
    expect(text("home-earn-text")).toBe("1.4147 USDC ready · Buy bonds");
    expect(screen.getByTestId("go-send").dataset.lacks).toBeUndefined();
  });

  it("quotes what was typed, says what it costs, and sends nothing without the press", async () => {
    renderScreen(<BondsScreen />, { backend: mainnet(rich(), standing({ usdc: 14_147_540n })) });
    await userEvent.click(await screen.findByTestId("buy-bonds"));
    expect((await screen.findByTestId("bond-terms")).textContent).toContain("freeze");
    const field = await screen.findByTestId<HTMLInputElement>("exchange-amount");
    await userEvent.clear(field);
    await userEvent.type(field, "1");
    await waitFor(() => expect(text("exchange-receive")).toContain("0.96 bonds"));
    expect(quoteExchange).toHaveBeenLastCalledWith(TEST_ACCOUNT, "buy_bond", SCALE);
    await goOn("exchange");
    expect([text("exchange-least"), text("exchange-cost"), screen.getByTestId("steps-ahead").children.length]).toEqual([expect.stringContaining("0.9552 bonds"), expect.stringContaining("4%"), 2]);
    expect(text("exchange-trust")).toContain("USTRY");
    expect(exchange).not.toHaveBeenCalled();
  });

  it("sends the quote that was on screen, and explains a refusal", async () => {
    renderScreen(<BondsScreen />, { backend: mainnet(rich(), standing({ usdc: SCALE })) });
    await userEvent.click(await screen.findByTestId("buy-bonds"));
    await waitFor(() => expect(screen.getByTestId("exchange-continue").getAttribute("aria-disabled")).toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 10));
    await goOn("exchange");
    await new Promise((resolve) => setTimeout(resolve, 350));
    await userEvent.click(screen.getByTestId("exchange-submit"));
    await waitFor(() => expect(exchange).toHaveBeenCalledOnce());
    expect(exchange.mock.calls[0].slice(0, 2)).toEqual([TEST_ACCOUNT, expect.objectContaining({ kind: "buy_bond", amount: SCALE, least: 9_552_000n })]);
    expect((await screen.findAllByText(/did not approve/)).length).toBeGreaterThan(0);
  });

  it("leads to USDC when there is none, and to unlocking when every bond is locked", async () => {
    const nothing = renderScreen(<BondsScreen />, { backend: mainnet(rich(), standing()) });
    await userEvent.click(await screen.findByTestId("buy-bonds"));
    expect((await screen.findByTestId("exchange-way")).textContent).toBe("Receive USDC");
    nothing.unmount();
    const world = rich(10);
    world.execute(TEST_ACCOUNT, { kind: "deposit", user: TEST_ACCOUNT, amount: units(10) });
    renderScreen(<BondsScreen />, { backend: mainnet(world, standing()) });
    await userEvent.click(await screen.findByTestId("go-sell"));
    expect((await screen.findByTestId("exchange-way")).textContent).toBe("Unlock bonds");
  });

  it("borrows with the bonds locked or not, and goes from dollars to USDC, each with its own button", async () => {
    const world = rich(10);
    const held = renderScreen(<AccountScreen />, { backend: mainnet(world, standing()) });
    await waitFor(() => expect(screen.getByTestId("home-borrow").dataset.next).toBe("true"));
    expect(screen.getByTestId("home-earn").dataset.next).toBeUndefined();
    held.unmount();
    world.execute(TEST_ACCOUNT, { kind: "deposit", user: TEST_ACCOUNT, amount: units(10) });
    const locked = renderScreen(<AccountScreen />, { backend: mainnet(world, standing()) });
    await waitFor(() => expect(screen.getByTestId("home-borrow").dataset.next).toBe("true"));
    locked.unmount();
    world.execute(TEST_ACCOUNT, { kind: "mint", user: TEST_ACCOUNT, amount: units(1) });
    const borrowed = renderScreen(<AccountScreen />, { backend: mainnet(world, standing()) });
    await userEvent.click(await screen.findByTestId("home-convert-link"));
    await waitFor(() => expect(text("exchange-receive")).toContain("0.96 USDC"));
    expect(screen.getByTestId("convert-flip")).toBeTruthy();
    borrowed.unmount();
    world.execute(TEST_ACCOUNT, { kind: "send", user: TEST_ACCOUNT, to: "somebody", amount: units(1) });
    renderScreen(<AccountScreen />, { backend: mainnet(world, standing({ usdc: 9_600_000n })) });
    expect((await screen.findByTestId("home-bank")).textContent).toContain("0.96 USDC ready");
  });

  it("goes from a purchase to dollars in one flow of two approvals, and counts the bonds in the wallet", async () => {
    const world = rich();
    const own = standing({ usdc: 2n * SCALE });
    const backend = mainnet(world, own);
    exchange.mockImplementationOnce(async () => {
      world.faucet(TEST_ACCOUNT, SCALE);
      own.usdc = SCALE;
      return { kind: "buy_bond", user: TEST_ACCOUNT, gave: SCALE, got: SCALE, hash: "bought", time: 1, simulated: false, explorerUrl: null };
    });
    // The list tells the purchase as the network does, and then the loan.
    const make = backend.client;
    backend.client = (who) => {
      const client = make(who);
      const read = client.activityOf.bind(client);
      return Object.assign(client, {
        activityOf: async (account: string) => {
          const feed = await read(account);
          return { ...feed, items: feed.items.map((item) => (item.kind === "faucet" ? { ...item, kind: "buy" as const, hash: "bought", other: SCALE } : item)) };
        },
      });
    };
    renderScreen(<BondsScreen />, { backend });
    await userEvent.click(await screen.findByTestId("buy-bonds"));
    await waitFor(() => expect(screen.getByTestId("exchange-continue").getAttribute("aria-disabled")).toBeNull());
    await goOn("exchange");
    await new Promise((resolve) => setTimeout(resolve, 350));
    await userEvent.click(screen.getByTestId("exchange-submit"));
    const onward = await screen.findByTestId("receipt-onward");
    expect([onward.textContent, screen.queryByTestId("receipt-next")]).toEqual(["Borrow dollars", null]);
    expect([text("receipt-dollars"), text("receipt-usdc")]).toEqual([expect.stringContaining("$1.08"), expect.stringContaining("1 USDC")]);
    await userEvent.click(onward);
    const field = await screen.findByTestId("get-amount");
    await userEvent.clear(field);
    await userEvent.type(field, "0.5");
    await goOn("get");
    expect([text("get-twice"), screen.getByTestId("steps-ahead").children.length]).toEqual([expect.stringContaining("two approvals"), 2]);
    await new Promise((resolve) => setTimeout(resolve, 350));
    await userEvent.click(screen.getByTestId("get-submit"));
    await waitFor(() => expect(world.position(TEST_ACCOUNT)).toMatchObject({ collateral: SCALE, debt: SCALE / 2n }));
    expect((await screen.findByTestId("receipt-onward")).textContent).toBe("Convert to USDC");
  });

  it("leads from sending to a bank to the conversion while there are dollars of Potosí", async () => {
    const world = rich(10);
    world.execute(TEST_ACCOUNT, { kind: "deposit", user: TEST_ACCOUNT, amount: units(10) });
    world.execute(TEST_ACCOUNT, { kind: "mint", user: TEST_ACCOUNT, amount: units(1) });
    renderScreen(<AccountScreen />, { backend: mainnet(world, standing()) });
    await userEvent.click(await screen.findByTestId("go-send"));
    expect(await screen.findByTestId("send-convert-way")).toBeTruthy();
    await userEvent.click(screen.getByTestId("send-local-way"));
    await userEvent.click(await screen.findByTestId("bank-convert"));
    expect(await screen.findByTestId("exchange-amount")).toBeTruthy();
  });

  it("refuses over a cap in the contract's words, and says what is left for everybody", async () => {
    const world = rich(100);
    world.execute(TEST_ACCOUNT, { kind: "deposit", user: TEST_ACCOUNT, amount: units(100) });
    renderScreen(<LoanScreen />, { backend: mainnet(world, standing({ total: { cap: units(60), used: units(58) }, room: units(2) })) });
    expect((await screen.findByTestId("cap-left")).textContent).toBe("2 PTSI left for everybody");
    await userEvent.click(await screen.findByTestId("go-get"));
    const field = await screen.findByTestId("get-amount");
    await userEvent.clear(field);
    await userEvent.type(field, "3");
    expect((await screen.findByTestId("get-amount-problem")).textContent).toContain("reached the most dollars it can hand out");
  });

  it("has no such swaps off mainnet", async () => {
    renderScreen(<AccountScreen />);
    await userEvent.click(await screen.findByTestId("go-send"));
    await screen.findByTestId("send-local-way");
    expect(screen.queryByTestId("send-convert-way")).toBeNull();
    expect(quoteExchange).not.toHaveBeenCalled();
  });
});
