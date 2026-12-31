import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Suspense, type ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DESK_STOCK } from "@/lib/potosi/mock/world";
import { HOUR, MockClient, MockWorld, PotosiError, SCALE, TEST_USDC, TEST_USDC_CAP, TEST_WALLET_BONDS, mockBackend, type Backend, type Desk, type Locale } from "@/lib/potosi";
import { renderScreen } from "@/tests/render";
import { BondsScreen } from "./bonds-screen";
import { BuyScreen } from "./buy-screen";
import { ReceiptScreen } from "./receipt-screen";
import { StartScreen } from "./start-screen";

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => router }));

const ME = "visitor-1";
let world: MockWorld;

beforeEach(() => {
  vi.restoreAllMocks();
  router.push.mockClear();
  router.replace.mockClear();
  window.sessionStorage.clear();
  world = new MockWorld();
});

const show = (ui: ReactElement, locale: Locale = "es") => renderScreen(ui, { world, account: ME, locale });
const text = async (id: string) => (await screen.findByTestId(id)).textContent;
const press = async (id: string) => {
  const button = await screen.findByTestId(id);
  await act(async () => fireEvent.click(button));
};
const type = async (amount: string) => fireEvent.change(await screen.findByTestId("buy-amount"), { target: { value: amount } });

describe("buying bonds", () => {
  it("says that the USDC it gives is test USDC, in both languages", async () => {
    const { unmount } = show(<BuyScreen />);
    expect(await text("get-usdc")).toBe("Recibir 1.000 USDC de prueba");
    unmount();
    show(<BuyScreen />, "en");
    expect(await text("get-usdc")).toBe("Get 1,000 test USDC");
  });

  it("is the same form with no USDC, with the faucet in the place of Continue, which then takes its place back", async () => {
    show(<BuyScreen />);
    // The form is the one of always: the field, how much there is, and what would come.
    expect(await text("buy-amount-hint")).toBe("Tienes 0 USDC en tu billetera.");
    expect([screen.getByTestId<HTMLInputElement>("buy-amount").value, await text("buy-receive")]).toEqual(["", "0 bonos"]);
    // One button at the foot, and it is the faucet: nothing leads to a summary of nothing.
    expect(within(screen.getByTestId("sheet-foot")).getAllByRole("button").map(({ dataset }) => dataset.testid)).toEqual(["get-usdc"]);
    for (const id of ["buy-continue", "buy-submit"]) expect(screen.queryByTestId(id)).toBeNull();
    expect(world.grantsTo(ME)).toEqual([]);
    await press("get-usdc");
    await waitFor(() => expect(screen.getByTestId("buy-continue").getAttribute("aria-disabled")).toBeNull());
    expect(screen.queryByTestId("get-usdc")).toBeNull();
    expect(world.desk(ME).usdc).toBe(TEST_USDC);
    expect(screen.getByTestId<HTMLInputElement>("buy-amount").value).toBe("1.000");
    await press("buy-continue");
    expect(await text("buy-pay")).toBe("1.000 USDC");
  });

  it("shows what is paid, what is received and the value, for what is typed", async () => {
    world.usdcFaucet(ME, TEST_USDC);
    show(<BuyScreen />);
    expect((await screen.findByTestId<HTMLInputElement>("buy-amount")).value).toBe("1.000");
    await type("108,5");
    // While it is typed, only what comes.
    expect(await text("lines")).toBe("Recibes99,99 bonos");
    await press("buy-continue");
    expect([await text("buy-pay"), await text("buy-receive"), await text("buy-value"), await text("buy-fee")]).toEqual(["108,50 USDC", "99,99\u00a0bonos", "$1,0850", "Ninguna"]);
    // One button sends, and the way back is the arrow beside the title.
    expect([await text("sheet-foot"), world.grantsTo(ME)]).toEqual(["Confirmar", []]);
    await press("step-back");
    expect(screen.getByTestId<HTMLInputElement>("buy-amount").value).toBe("108,5");
    fireEvent.click(screen.getByTestId("buy-amount-max"));
    await press("buy-continue");
    expect(await text("buy-pay")).toBe("1.000 USDC");
  });

  it("buys, and its receipt says what was paid and what came", async () => {
    world.usdcFaucet(ME, TEST_USDC);
    const { unmount } = show(<BuyScreen />);
    await type("500");
    await press("buy-continue");
    expect(world.grantsTo(ME)).toEqual([]);
    await press("buy-submit");
    const [bought] = world.grantsTo(ME);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/receipt/${bought.hash}`));
    expect(bought.paid).toBe(500n * SCALE);
    expect(world.desk(ME).usdc).toBe(500n * SCALE);
    unmount();

    const params = Promise.resolve({ hash: bought.hash });
    await act(async () => {
      show(
        <Suspense>
          <ReceiptScreen params={params} />
        </Suspense>,
      );
    });
    expect(await screen.findByRole("heading", { level: 1 })).toHaveProperty("textContent", "Exitoso");
    // What was done is the label over the figure.
    expect(screen.getByTestId("receipt-amount").parentElement!.textContent).toBe("Compraste460,82\u00a0bonos");
    expect(await text("receipt-paid")).toBe("500 USDC");
    expect(await text("stamp")).toBe("Entregado");
    expect(await text("receipt-amount")).toBe("460,82\u00a0bonos");
    // Every digit is one gesture away.
    expect(screen.getByTestId("receipt-amount").title).toMatch(/^460,82\d+ bonos$/);
    expect(screen.getByTestId("mark").dataset.mark).toBe("done");
  });

  it("leads to setting them aside while the bonds wait in the wallet, and to the bonds once they are", async () => {
    world.usdcFaucet(ME, TEST_USDC);
    const receiptOf = async (hash: string) => {
      const params = Promise.resolve({ hash });
      let shown!: ReturnType<typeof show>;
      await act(async () => {
        shown = show(
          <Suspense>
            <ReceiptScreen params={params} />
          </Suspense>,
        );
      });
      await screen.findByTestId("receipt");
      return shown;
    };
    const first = world.buyBonds(ME, ME, 100n * SCALE, 0n);
    const shown = await receiptOf(first.hash);
    const next = screen.getByTestId("receipt-next");
    expect([next.textContent, next.getAttribute("href")]).toEqual(["Bloquearlos", "/deposit"]);
    expect(screen.getByTestId("back-to-account").className).not.toContain("bg-primary");
    shown.unmount();

    const second = world.buyBonds(ME, ME, 100n * SCALE, 0n);
    world.execute(ME, { kind: "deposit", user: ME, amount: world.balances(ME).bond });
    for (const { hash } of [first, second]) {
      const later = await receiptOf(hash);
      expect(screen.queryByTestId("receipt-next")).toBeNull();
      expect(screen.getByTestId("back-to-account").className).toContain("bg-primary");
      later.unmount();
    }
  });

  it("refuses more than there is, in the wallet or in the desk, and an amount that buys nothing", async () => {
    world.usdcFaucet(ME, TEST_USDC);
    show(<BuyScreen />);
    await type("1.000,01");
    expect(await text("buy-amount-problem")).toBe("Es más de lo que tienes: 1.000 USDC en tu billetera.");
    expect(screen.getByTestId("buy-continue").getAttribute("aria-disabled")).toBe("true");
    await type("0,0000001");
    expect(await text("buy-continue")).toBe("Escribe una cantidad");
  });

  it("offers no more than the desk has left", async () => {
    const [stock, desk] = [10n * SCALE, MockClient.prototype.desk];
    vi.spyOn(MockClient.prototype, "desk").mockImplementation(async function (this: MockClient, user) {
      return { ...(await desk.call(this, user)), stock } as Desk;
    });
    world.usdcFaucet(ME, TEST_USDC);
    show(<BuyScreen />);
    await type("11");
    expect(await text("buy-amount-problem")).toContain("Es más de lo que el puesto puede venderte ahora: hasta 10,85");
  });

  it("explains a value that moved, and moves nothing", async () => {
    world.usdcFaucet(ME, TEST_USDC);
    vi.spyOn(MockClient.prototype, "buyBonds").mockRejectedValue(new PotosiError("BelowMinimum"));
    show(<BuyScreen />);
    await press("buy-continue");
    await press("buy-submit");
    expect(await text("buy-submit-problem")).toBe("El valor del bono acaba de cambiar y ahora recibirías menos de lo que viste. No se movió nada.");
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("says when the faucet has given all it gives", async () => {
    // Everything the faucet gives was taken and spent: the form offers it again, and the faucet refuses.
    world.usdcFaucet(ME, TEST_USDC_CAP);
    world.buyBonds(ME, ME, world.desk(ME).usdc, 0n);
    expect(world.desk(ME).usdc).toBe(0n);
    show(<BuyScreen />);
    await press("get-usdc");
    expect(await text("get-usdc-problem")).toBe("Esta cuenta ya recibió todo el USDC de prueba que se le puede dar.");
    expect(world.desk(ME).usdc).toBe(0n);
  });

  it("sells nothing at an old value or without bonds, and says why in the line under the amount", async () => {
    world.setReporterHalted(true);
    world.advance(96 * HOUR);
    const { unmount } = show(<BuyScreen />);
    expect(await text("buy-amount-hint")).toBe("El valor oficial es demasiado viejo para vender a ese precio. Cuando esté al día, los compras aquí.");
    // No price is shown where there is none, and there is no way to the summary.
    expect(await text("buy-receive")).toBe("0 bonos");
    expect(screen.getByTestId("buy-continue").getAttribute("aria-disabled")).toBe("true");
    await press("buy-continue");
    expect(screen.queryByTestId("buy-submit")).toBeNull();
    expect(world.grantsTo(ME)).toEqual([]);
    unmount();
    world = new MockWorld();
    vi.spyOn(MockClient.prototype, "desk").mockResolvedValue({ available: true, contract: "sim-desk", simulated: true, price: SCALE, stock: 0n, usdc: SCALE });
    show(<BuyScreen />);
    expect(await text("buy-amount-hint")).toBe("Al puesto de prueba no le quedan bonos.");
    expect(screen.getByTestId("buy-continue").getAttribute("aria-disabled")).toBe("true");
    await press("buy-continue");
    expect(screen.queryByTestId("buy-submit")).toBeNull();
    expect(world.grantsTo(ME)).toEqual([]);
  });

  it("opens with stock for everybody", () => expect(world.desk(ME).stock).toBe(DESK_STOCK));
});

describe("the ways to the desk", () => {
  /** Testnet while no desk is recorded: `SorobanClient.sellsBonds` is false then. */
  class NoDesk extends MockClient {
    override readonly sellsBonds = false;
    override async desk(): Promise<Desk> {
      return { available: false };
    }
  }
  const without = (ui: ReactElement, locale: Locale) => {
    const backend: Backend = { ...mockBackend(world), mode: "testnet", demo: null, client: (account) => new NoDesk(world, account ?? "visitor") };
    return renderScreen(ui, { world, account: ME, backend, locale });
  };

  it("are a button on the first step and one on the bonds", async () => {
    const { unmount } = show(<StartScreen />);
    const link = await screen.findByTestId("buy-bonds");
    expect(link.textContent).toBe("Comprar con USDC de prueba");
    expect(link.getAttribute("href")).toBe("/buy");
    // The free test bonds stay the main button of the step.
    expect(screen.getByTestId("get-bonds").className).toContain("bg-primary");
    unmount();
    world.faucet(ME, TEST_WALLET_BONDS);
    show(<BondsScreen />);
    expect(within(await screen.findByTestId("main-buttons")).getByTestId("buy-bonds").textContent).toBe("Comprar");
  });

  it.each(["es", "en"] as const)("are not there without a desk, and no screen speaks of one (%s)", async (locale) => {
    const start = without(<StartScreen />, locale);
    await screen.findByTestId("get-bonds");
    expect(document.body.textContent).not.toMatch(/USDC|puesto|\bdesk\b/i);
    start.unmount();
    world.faucet(ME, TEST_WALLET_BONDS);
    const bonds = without(<BondsScreen />, locale);
    await screen.findByTestId("main-buttons");
    expect(document.body.textContent).not.toMatch(/USDC|puesto|\bdesk\b/i);
    bonds.unmount();
    without(<BuyScreen />, locale);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/bonds"));
    expect(document.body.textContent).not.toMatch(/USDC|puesto|\bdesk\b/i);
  });
});
