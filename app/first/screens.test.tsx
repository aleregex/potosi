import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Suspense, type ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MockClient, MockWorld, PotosiError, SCALE, TEST_WALLET_BONDS, mockBackend, saveRefusal, tabStore, type Locale } from "@/lib/potosi";
import { renderScreen } from "@/tests/render";
import { AccountScreen } from "./account-screen";
import { EnterScreen } from "./enter-screen";
import { FreeScreen } from "./free-screen";
import { GetScreen } from "./get-screen";
import { GiveBackScreen } from "./give-back-screen";
import { ReceiptScreen } from "./receipt-screen";
import { RefusedScreen } from "./refused-screen";

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const ME = "visitor-1";
let world: MockWorld;

beforeEach(() => {
  router.push.mockClear();
  router.replace.mockClear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/");
  world = new MockWorld();
  world.faucet(ME, TEST_WALLET_BONDS);
});

const text = async (id: string) => (await screen.findByTestId(id)).textContent;
const show = (ui: ReactElement, locale: Locale = "es", account: string | null = ME) => renderScreen(ui, { world, account, locale });
const run = (kind: "deposit" | "mint" | "repay", dollars: number) => world.execute(ME, { kind, user: ME, amount: BigInt(dollars) * SCALE });
const take = (dollars: number) => {
  run("deposit", 1_000);
  return run("mint", dollars);
};

describe("screen 0, enter", () => {
  it("shows the rate, the share and the cost, and offers only what works", async () => {
    show(<EnterScreen />, "es", null);
    await waitFor(async () => expect(await text("enter-rate")).toBe("2,9%"));
    expect(await text("enter-share")).toBe("90%");
    expect(await text("enter-cost")).toBe("$0");
    for (const id of ["enter-passkey", "enter-wallet"]) expect(screen.getByTestId(id).getAttribute("aria-disabled")).toBe("true");
    expect(await text("enter-note")).toContain("solo funciona la billetera de prueba");
    await userEvent.click(screen.getByTestId("enter-test"));
    expect(router.push).toHaveBeenCalledWith("/account");
  });

  it("offers the fingerprint and the wallet on testnet", async () => {
    const connect = vi.fn(async () => ME);
    const create = vi.fn(async () => ME);
    const passkey = { create, signIn: vi.fn(async () => ME), signOut: async () => {}, current: () => null, known: () => false };
    const wallet = { connect, disconnect: () => {}, current: () => null };
    renderScreen(<EnterScreen />, { backend: { ...mockBackend(world), mode: "testnet", demo: null, passkey, wallet }, account: null, locale: "es" });
    await userEvent.click(await screen.findByTestId("enter-passkey"));
    expect(create).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByTestId("enter-wallet"));
    expect(connect).toHaveBeenCalledTimes(1);
  });
});

describe("screen 1, account", () => {
  it("states the account before anything is taken", async () => {
    show(<AccountScreen />);
    expect(await text("value")).toBe("$1.085,00");
    expect(await text("available")).toBe("$976,50");
    expect(await text("limit-share")).toBe("Tope 90% de tu inversión");
    expect(await text("owed")).toBe("$0,00");
    expect(await text("chart-caption")).toBe("Valor de tu inversión, últimos 30 días");
    await waitFor(() => expect(screen.getByTestId("operations").textContent).toContain("Todavía no hay ninguna."));
    expect(screen.queryByTestId("go-give-back")).toBeNull();
  });

  it("lists the operations, newest first, and offers to give back", async () => {
    take(300);
    show(<AccountScreen />, "en");
    expect(await text("available")).toBe("$676.50");
    await waitFor(() => expect(screen.getAllByTestId("operation").map((row) => row.dataset.kind)).toEqual(["mint", "deposit"]));
    expect(screen.getByTestId("go-give-back")).toBeTruthy();
  });

  it("says that nothing can be taken when the price is too old", async () => {
    world.advance(5 * 24 * 3_600);
    vi.spyOn(MockClient.prototype, "price").mockImplementation(async function (this: MockClient) {
      return { ...this.world.price(), mintPrice: null, mintPriceError: "StalePrice" as const, maxLtvBps: 0 };
    });
    show(<AccountScreen />);
    expect(await text("paused")).toContain("no se pueden sacar dólares");
    expect(await text("available")).toBe("$0,00");
  });

  it("sends whoever has no account to the start", async () => {
    show(<AccountScreen />, "es", null);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
  });
});

describe("screen 2, get", () => {
  const amount = () => screen.getByTestId<HTMLInputElement>("get-amount");

  it("never lets the amount pass the limit", async () => {
    show(<GetScreen />);
    await screen.findByTestId("get-amount");
    expect(screen.getAllByTestId("get-choice").map(({ textContent }) => textContent)).toEqual(["100", "300", "500", "976"]);
    expect(await text("get-receive")).toBe("$300,00");
    fireEvent.change(amount(), { target: { value: "5000" } });
    expect(amount().value).toBe("$976,50");
    expect(await text("get-owe")).toBe("$976,50");
    fireEvent.change(amount(), { target: { value: "" } });
    expect(screen.getByTestId("get-submit").getAttribute("aria-disabled")).toBe("true");
  });

  it("keeps the bonds, delivers the dollars and opens the receipt", async () => {
    show(<GetScreen />);
    await userEvent.click(await screen.findByTestId("get-submit"));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(expect.stringMatching(/^\/receipt\/sim-/)));
    expect(world.position(ME)).toMatchObject({ collateral: TEST_WALLET_BONDS, debt: 300n * SCALE });
  });

  it("does not take the dollars twice when the first answer was lost", async () => {
    const submit = MockClient.prototype.submit;
    const spy = vi.spyOn(MockClient.prototype, "submit").mockImplementation(async function (this: MockClient, operation) {
      const receipt = await submit.call(this, operation);
      if (operation.kind === "mint") throw new PotosiError("Unconfirmed");
      return receipt;
    });
    show(<GetScreen />);
    await userEvent.click(await screen.findByTestId("get-submit"));
    expect((await screen.findByTestId("get-submit-problem")).textContent).toContain("Puede que sí pase");
    const calls = spy.mock.calls.length;
    await userEvent.click(screen.getByTestId("get-submit"));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(expect.stringMatching(/^\/receipt\/sim-/)));
    expect(spy.mock.calls.length).toBe(calls);
    expect(world.position(ME).debt).toBe(300n * SCALE);
  });
});

describe("screen 3, receipt", () => {
  const open = async (hash: string) => {
    await act(async () => {
      show(
        <Suspense>
          <ReceiptScreen params={Promise.resolve({ hash })} />
        </Suspense>,
      );
    });
  };

  it("finds the operation again by its transaction", async () => {
    const { hash } = take(300);
    await open(hash);
    expect(await text("receipt-amount")).toBe("$300,00");
    expect(await text("stamp")).toBe("Entregado");
    expect(await text("receipt-kept")).toBe("$1.085,00");
    expect(await text("receipt-owed")).toBe("$300,00");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Listo. 300 dólares en tu billetera.");
  });

  it("does not make one up", async () => {
    await open("sim-9999");
    expect(await text("receipt-missing")).toBe("No encontramos esta operación en tu cuenta.");
    expect(screen.queryByTestId("stamp")).toBeNull();
  });
});

describe("screen 4, give back", () => {
  it("gives everything back and goes to the free bonds", async () => {
    take(300);
    show(<GiveBackScreen />);
    const button = await screen.findByTestId("give-back-submit");
    expect(button.textContent).toBe("Devolver 300");
    await userEvent.click(button);
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/free"));
    expect(router.replace).not.toHaveBeenCalled();
    expect(world.position(ME).debt).toBe(0n);
  });

  it("gives back a part, with its own receipt", async () => {
    take(300);
    show(<GiveBackScreen />);
    await userEvent.click(await screen.findByTestId("give-back-part"));
    fireEvent.change(screen.getByTestId("give-back-amount"), { target: { value: "100,50" } });
    expect(await text("give-back-submit")).toBe("Devolver 100,50");
    await userEvent.click(screen.getByTestId("give-back-submit"));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(expect.stringMatching(/^\/receipt\//)));
    expect(world.position(ME).debt).toBe(1_995_000_000n);
  });

  it("says what the bonds earned while they were kept", async () => {
    take(300);
    world.advance(2 * 24 * 3_600);
    show(<GiveBackScreen />);
    await waitFor(async () => expect(await text("earned-kept")).toMatch(/^Ganaron \$0,\d\d mientras/));
  });

  it("has nothing to give back without a debt", async () => {
    show(<GiveBackScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/account"));
  });
});

describe("screens 5 and 6, free and refused", () => {
  it("asks for a tenth more than the limit and is refused", async () => {
    take(300);
    run("repay", 300);
    const before = world.balances(ME).ptsi;
    show(<FreeScreen />);
    expect(await text("trap")).toBe("Con 1.085 en bonos se puede usar hasta 976. Prueba pedir 1.074 y mira qué pasa.");
    await userEvent.click(screen.getByTestId("ask-too-much"));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/refused"));
    expect(world.balances(ME).ptsi).toBe(before);
    expect(world.position(ME).debt).toBe(0n);
  });

  it("does not call a request refused when the vault would have allowed it", async () => {
    take(300);
    run("repay", 300);
    vi.spyOn(MockClient.prototype, "simulate").mockResolvedValue({} as never);
    show(<FreeScreen />);
    await userEvent.click(await screen.findByTestId("ask-too-much"));
    expect(await screen.findByTestId("ask-too-much-problem")).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
  });

  it("states the refused request and the three operations", async () => {
    take(300);
    run("repay", 300);
    saveRefusal(tabStore(), ME, { asked: 1_074n * SCALE, limit: 9_765_000_000n, received: 0n, code: 4 });
    show(<RefusedScreen />);
    expect(await text("refused-asked")).toBe("$1.074,00");
    expect(await text("refused-limit")).toBe("$976,50");
    expect(await text("refused-received")).toBe("$0,00");
    expect(await text("stamp")).toBe("Rechazado");
    expect(await text("more-attacks")).toBe("Ver 4 ataques más");
    await waitFor(() => expect(screen.getAllByTestId("operation").map((row) => row.dataset.kind)).toEqual(["deposit", "mint", "repay"]));
  });

  it("claims no request that was not made", async () => {
    take(300);
    run("repay", 300);
    window.history.replaceState(null, "", "/refused?skip");
    show(<RefusedScreen />);
    await screen.findByTestId("more-attacks");
    expect(screen.queryByTestId("request")).toBeNull();
    expect(document.body.textContent).not.toContain("Pediste");
  });

  it("goes back to the account while something is owed", async () => {
    take(300);
    show(<FreeScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/account"));
  });
});
