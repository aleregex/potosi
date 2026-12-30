import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MockClient, MockWorld, ORACLE_NAMES, PotosiError, SCALE, TEST_WALLET_BONDS, VAULT_ADDRESS, formatMoney, saleOf, type Operation } from "@/lib/potosi";
import { renderScreen } from "@/tests/render";
import { AccountScreen } from "./account-screen";

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ usePathname: () => "/account", useRouter: () => router }));

const ME = "visitor-1";
let world: MockWorld;

beforeEach(() => {
  vi.restoreAllMocks();
  router.push.mockClear();
  router.replace.mockClear();
  window.sessionStorage.clear();
  world = new MockWorld();
  world.faucet(ME, TEST_WALLET_BONDS);
});

const sheet = () => screen.getByTestId<HTMLDialogElement>("sheet");
const inSheet = () => within(sheet());
const text = async (id: string) => (await screen.findByTestId(id)).textContent;
const show = async () => {
  const shown = renderScreen(<AccountScreen />, { world, account: ME, locale: "es" });
  await screen.findByTestId("rows");
  return shown;
};
const IN_MORE = ["go-deposit", "go-withdraw", "go-yield", "go-exit"];
/** Presses an action, which may be behind the button of the rest. */
const open = async (id: string) => {
  if (!sheet().open && IN_MORE.includes(id)) await userEvent.click(screen.getByTestId("go-more"));
  await userEvent.click(await screen.findByTestId(id));
};
const escape = () => fireEvent.keyDown(document.activeElement!, { key: "Escape" });

/** The chain answers when the test says so. */
function slowly() {
  const submit = MockClient.prototype.submit;
  let settle!: { pass: () => void; fail: (error: Error) => void };
  vi.spyOn(MockClient.prototype, "submit").mockImplementation(async function (this: MockClient, operation: Operation) {
    await new Promise<void>((pass, fail) => (settle = { pass, fail }));
    return submit.call(this, operation);
  });
  return { pass: () => settle.pass(), fail: (error: Error) => settle.fail(error) };
}

describe("the sheet of the account", () => {
  it.each([
    ["go-deposit", "deposit-submit", "Guardar 1.000 bonos"],
    ["go-get", "get-submit", "Sacar $300"],
  ])("opens the form of %s over the account, without leaving it", async (id, submit, label) => {
    await show();
    expect(sheet().open).toBe(false);
    await open(id);
    expect(sheet().open).toBe(true);
    expect(sheet().getAttribute("aria-label")).toBeTruthy();
    expect((await inSheet().findByTestId(submit)).textContent).toBe(label);
    expect(inSheet().queryByRole("main")).toBeNull();
    expect(inSheet().queryByTestId("back")).toBeNull();
    expect(router.push).not.toHaveBeenCalled();
  });

  it.each([
    ["Esc", escape],
    ["its button", () => fireEvent.click(screen.getByTestId("sheet-close"))],
    [
      "a press outside",
      () => {
        fireEvent.pointerDown(sheet());
        fireEvent.click(sheet());
      },
    ],
  ])("closes with %s, and the keyboard goes back to the button that opened it", async (_, close) => {
    await show();
    await open("go-deposit");
    await inSheet().findByTestId("deposit-submit");
    expect(sheet().contains(document.activeElement)).toBe(true);
    act(() => void close());
    expect(sheet().open).toBe(false);
    expect(screen.queryByTestId("deposit-submit")).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId("go-more"));
  });

  it("stays when a press begins inside and ends outside", async () => {
    await show();
    await open("go-deposit");
    fireEvent.pointerDown(await inSheet().findByTestId("deposit-amount"));
    fireEvent.click(sheet());
    expect(sheet().open).toBe(true);
  });

  it("goes from the form to the receipt and back to the account, in the same place", async () => {
    await show();
    await open("go-deposit");
    await userEvent.click(await inSheet().findByTestId("deposit-submit"));
    expect(await text("receipt-amount")).toBe("1.000 bonos");
    expect(world.position(ME).collateral).toBe(1_000n * SCALE);
    expect((await screen.findByTestId("back-to-account")).textContent).toBe("Listo");
    await open("back-to-account");
    expect(sheet().open).toBe(false);
    await waitFor(async () => expect(await text("row-bonds-text")).toBe("Guardados en Potosí, rindiendo."));
    expect([router.push.mock.calls, router.replace.mock.calls]).toEqual([[], []]);
  });

  it("goes on to withdrawing once nothing is owed", async () => {
    world.execute(ME, { kind: "deposit", user: ME, amount: 1_000n * SCALE });
    world.execute(ME, { kind: "mint", user: ME, amount: 300n * SCALE });
    await show();
    await open("go-give-back");
    await userEvent.click(await inSheet().findByTestId("give-back-submit"));
    await userEvent.click(await inSheet().findByTestId("receipt-withdraw"));
    expect(await inSheet().findByTestId("withdraw-submit")).toBeTruthy();
    expect(world.position(ME)).toMatchObject({ debt: 0n, collateral: 1_000n * SCALE });
  });

  it("buys with test USDC, which it also gives", async () => {
    await show();
    await open("buy-bonds");
    await userEvent.click(await inSheet().findByTestId("get-usdc"));
    await waitFor(() => expect(inSheet().getByTestId("buy-submit").getAttribute("aria-disabled")).toBeNull());
    await userEvent.click(inSheet().getByTestId("buy-submit"));
    expect(await text("receipt-paid")).toBe("1.000 USDC");
    // One press did both: what was bought is deposited, and the wallet keeps what it had.
    const bought = BigInt((await text("receipt-amount"))!.replace(/\D/g, ""));
    expect(await text("receipt-deposited")).toBe("Ya están guardados y rindiendo.");
    expect(world.position(ME).collateral).toBeGreaterThan(0n);
    expect(world.position(ME).collateral.toString()).toContain(bought.toString().replace(/0+$/, ""));
    expect(world.balances(ME).bond).toBe(TEST_WALLET_BONDS);
    expect(world.desk(ME).usdc).toBe(0n);
    expect(router.push).not.toHaveBeenCalled();
  });

  it("shows the two steps of buying, one after the other", async () => {
    world.usdcFaucet(ME, 1_000n * SCALE);
    const chain = slowly();
    await show();
    await open("buy-bonds");
    expect(screen.queryByTestId("steps")).toBeNull();
    await userEvent.click(await inSheet().findByTestId("buy-submit"));
    await waitFor(() => expect(screen.getByTestId("steps").dataset.at).toBe("deposit"));
    expect(within(screen.getByTestId("steps")).getAllByRole("listitem").map(({ dataset }) => dataset.state)).toEqual(["done", "now"]);
    expect(world.position(ME).collateral).toBe(0n);
    await act(async () => chain.pass());
    expect(await text("receipt-deposited")).toBeTruthy();
    expect(world.position(ME).collateral).toBeGreaterThan(0n);
  });

  it("says that the bonds are in the wallet when only the purchase went through, and deposits them from there", async () => {
    world.usdcFaucet(ME, 1_000n * SCALE);
    const chain = slowly();
    await show();
    await open("buy-bonds");
    await userEvent.click(await inSheet().findByTestId("buy-submit"));
    await waitFor(() => expect(screen.getByTestId("steps").dataset.at).toBe("deposit"));
    await act(async () => chain.fail(new PotosiError("NetworkUnavailable")));
    expect(await text("receipt-waiting")).toContain("Todavía no están guardados");
    expect(screen.queryByTestId("receipt-deposited")).toBeNull();
    expect(world.position(ME).collateral).toBe(0n);
    expect(world.balances(ME).bond).toBeGreaterThan(TEST_WALLET_BONDS);
    vi.restoreAllMocks();
    const next = inSheet().getByTestId("receipt-next");
    expect(next.textContent).toBe("Guardarlos");
    await userEvent.click(next);
    expect(await inSheet().findByTestId("deposit-submit")).toBeTruthy();
  });

  it("sells deposited bonds: what is received and the fee before, and the same dollars after", async () => {
    world.execute(ME, { kind: "deposit", user: ME, amount: 1_000n * SCALE });
    const quote = saleOf(100n * SCALE, world.price().sellPrice!);
    await show();
    await open("go-sell");
    fireEvent.change(await inSheet().findByTestId("sell-amount"), { target: { value: "100" } });
    expect(await text("sell-fee")).toBe(formatMoney(quote.fee, "es"));
    expect(await text("sell-receive")).toBe(formatMoney(quote.out, "es"));
    expect(quote.fee).toBeGreaterThan(0n);
    await userEvent.click(inSheet().getByTestId("sell-submit"));
    expect(await text("receipt-amount")).toBe("100 bonos");
    expect(await text("receipt-got")).toBe(formatMoney(quote.out, "es"));
    expect(world.balances(ME)).toEqual({ bond: 0n, ptsi: quote.out });
    expect(world.position(ME)).toMatchObject({ collateral: 900n * SCALE, debt: 0n });
  });

  it("says where the bonds are when they left for the wallet and were not sold, and sells them on the second try", async () => {
    world.execute(ME, { kind: "deposit", user: ME, amount: 1_000n * SCALE });
    const submit = MockClient.prototype.submit;
    const spy = vi.spyOn(MockClient.prototype, "submit").mockImplementation(async function (this: MockClient, operation: Operation) {
      if (operation.kind === "sell") throw new PotosiError("NetworkUnavailable");
      return submit.call(this, operation);
    });
    await show();
    await open("go-sell");
    fireEvent.change(await inSheet().findByTestId("sell-amount"), { target: { value: "100" } });
    await userEvent.click(inSheet().getByTestId("sell-submit"));
    expect((await inSheet().findByRole("alert")).textContent).toContain("Tus bonos están en tu billetera, pero no se vendieron.");
    expect(world.balances(ME)).toEqual({ bond: 100n * SCALE, ptsi: 0n });
    spy.mockRestore();
    await userEvent.click(inSheet().getByTestId("sell-submit"));
    expect(await text("receipt-amount")).toBe("100 bonos");
    expect(world.position(ME).collateral).toBe(900n * SCALE);
    expect(world.balances(ME).bond).toBe(0n);
  });

  it("does not sell more than a debt leaves free, nor anything without a price", async () => {
    world.execute(ME, { kind: "deposit", user: ME, amount: 1_000n * SCALE });
    world.execute(ME, { kind: "mint", user: ME, amount: 500n * SCALE });
    const shown = await show();
    await open("go-sell");
    fireEvent.change(await inSheet().findByTestId("sell-amount"), { target: { value: "500" } });
    expect(await text("sell-amount-problem")).toContain("487,96 bonos");
    expect(inSheet().getByTestId("sell-submit").getAttribute("aria-disabled")).toBe("true");
    shown.unmount();
    vi.spyOn(MockClient.prototype, "price").mockImplementation(async function (this: MockClient) {
      return { ...this.world.price(), sellPrice: null };
    });
    await show();
    await open("go-sell");
    expect(await text("first-text")).toBe("Ahora no se puede vender: no hay un precio al día.");
    expect(await text("sell-value")).toBe("—");
    await userEvent.click(inSheet().getByTestId("sell-submit"));
    expect(world.balances(ME)).toEqual({ bond: 0n, ptsi: 500n * SCALE });
    expect(world.position(ME)).toMatchObject({ collateral: 1_000n * SCALE, debt: 500n * SCALE });
  });

  /** An account with 1.000 bonds deposited and $300 in the wallet. */
  const withDollars = () => {
    world.execute(ME, { kind: "deposit", user: ME, amount: 1_000n * SCALE });
    world.execute(ME, { kind: "mint", user: ME, amount: 300n * SCALE });
  };
  const failSources = () => ORACLE_NAMES.forEach((name) => world.tamperOracle(name, { failing: true }));

  it("leaves in an emergency: what is given, received and lost before, and the same bonds after", async () => {
    withDollars();
    await show();
    await open("go-exit");
    expect((await inSheet().findByTestId("sheet-title")).textContent).toBe("Salida de emergencia");
    expect(sheet().textContent).toContain("Funciona aunque fallen las fuentes de precio. Cuesta hasta 0,5% más.");
    expect(inSheet().getByTestId("exit-submit").getAttribute("aria-disabled")).toBe("true");
    fireEvent.change(inSheet().getByTestId("exit-amount"), { target: { value: "100" } });
    // By hand, from the official value of 1.0850000 an hour old: see exiting.test.ts.
    expect([await text("exit-give"), await text("exit-receive"), await text("exit-extra")]).toEqual(["$100,00", "91,61 bonos", "0,45 bonos"]);
    await userEvent.click(inSheet().getByTestId("exit-submit"));
    expect(await text("receipt-amount")).toBe("$100");
    expect(await text("receipt-got")).toBe("91,61 bonos");
    expect(await text("receipt-dollars")).toBe("$200,00");
    expect(world.balances(ME)).toEqual({ bond: 916_153_435n, ptsi: 200n * SCALE });
    expect(world.position(ME)).toMatchObject({ collateral: 1_000n * SCALE, debt: 300n * SCALE });
    expect(router.push).not.toHaveBeenCalled();
  });

  it("leaves with everything while no price source answers", async () => {
    withDollars();
    failSources();
    await show();
    await open("go-exit");
    await userEvent.click(await inSheet().findByTestId("exit-amount-max"));
    expect(inSheet().getByTestId<HTMLInputElement>("exit-amount").value).toBe("300");
    expect(await text("exit-extra")).toBe("el cambio normal está cerrado");
    await userEvent.click(inSheet().getByTestId("exit-submit"));
    expect(await text("receipt-amount")).toBe("$300");
    expect(world.balances(ME).ptsi).toBe(0n);
  });

  it.each<[string, () => unknown, string, string]>([
    ["no dollars", () => {}, "No tienes dólares para cambiar.", "first-go-get"],
    ["a frozen wallet", () => (withDollars(), world.issuerFreeze(ME)), "Quien emite los bonos detuvo esta cuenta.", "check-again"],
    ["a frozen vault", () => (withDollars(), world.issuerFreeze(VAULT_ADDRESS)), "Ahora no pueden salir bonos de Potosí.", "check-again"],
    [
      "nothing to pay with",
      () => {
        world = new MockWorld({ seed: false });
        world.faucet(ME, TEST_WALLET_BONDS);
        withDollars();
      },
      "Potosí no tiene bonos para cambiar ahora.",
      "check-again",
    ],
  ])("with %s the emergency exit opens, says why, and sends nothing", async (_, prepare, why, way) => {
    prepare();
    const sent = vi.spyOn(MockClient.prototype, "submit");
    await show();
    await open("go-exit");
    expect(await text("first-text")).toBe(why);
    expect(inSheet().getAllByRole("button").filter(({ className }) => className.includes("bg-ink")).map(({ dataset }) => dataset.testid)).toEqual([way]);
    expect(inSheet().getByTestId<HTMLInputElement>("exit-amount").disabled).toBe(true);
    const submit = inSheet().getByTestId("exit-submit");
    expect(submit.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(submit);
    expect(sent).not.toHaveBeenCalled();
  });

  it("opens the receipt of an operation over the account", async () => {
    world.execute(ME, { kind: "deposit", user: ME, amount: 400n * SCALE });
    await show();
    const [row] = await screen.findAllByTestId("operation");
    await userEvent.click(within(row).getByRole("button"));
    expect(await text("receipt-amount")).toBe("400 bonos");
    expect(router.push).not.toHaveBeenCalled();
  });

  it("draws the growth of the period that is picked, and marks the projection", async () => {
    world.advance(10 * 24 * 3_600);
    await show();
    const growth = await screen.findByTestId("growth");
    expect(growth.dataset).toMatchObject({ of: "yours", known: "all", unit: "day" });
    await open("growth-by-month");
    expect(screen.getByTestId("growth").dataset.unit).toBe("month");
    expect(await text("growth-caption")).toBe("Este mes, hasta ahora");
    fireEvent.change(screen.getByTestId("growth-day"), { target: { value: "8" } });
    expect(await text("growth-caption")).toMatch(/, esperado$/);
    expect(await text("growth-legend")).toContain("Esperado al ritmo de hoy, no garantizado");
  });

  it("can be put away while an operation runs, says so, and comes back with the result", async () => {
    const chain = slowly();
    await show();
    await open("go-deposit");
    await userEvent.click(await inSheet().findByTestId("deposit-submit"));
    act(() => void escape());
    expect(sheet().open).toBe(false);
    expect(await text("running")).toContain("en camino");
    // Any action leads back to the one that runs, and never starts a second one.
    await open("go-get");
    expect(sheet().open).toBe(true);
    expect(screen.queryByTestId("get-submit")).toBeNull();
    act(() => void fireEvent.click(screen.getByTestId("sheet-close")));
    await act(async () => chain.pass());
    expect(await text("receipt-amount")).toBe("1.000 bonos");
    expect(sheet().open).toBe(true);
    expect(screen.queryByTestId("running")).toBeNull();
    expect(world.position(ME).collateral).toBe(1_000n * SCALE);
  });

  it("comes back with what failed too, and nothing moved", async () => {
    const chain = slowly();
    await show();
    await open("go-deposit");
    await userEvent.click(await inSheet().findByTestId("deposit-submit"));
    act(() => void escape());
    await act(async () => chain.fail(new PotosiError("NetworkUnavailable")));
    await waitFor(() => expect(sheet().open).toBe(true));
    expect(inSheet().getByRole("alert")).toBeTruthy();
    expect(world.position(ME).collateral).toBe(0n);
  });

  it("shows how the bonds earn", async () => {
    await show();
    await open("go-yield");
    expect(await inSheet().findByTestId("bond-value")).toBeTruthy();
  });

  it("has one solid button, and none of its actions is underlined", async () => {
    await show();
    for (const id of ["go-deposit", "go-get", "buy-bonds", "go-sell"]) {
      await open(id);
      await waitFor(() => expect(inSheet().getAllByRole("button").length).toBeGreaterThan(1));
      const all = [...document.querySelectorAll<HTMLElement>("button, a, summary")];
      expect(all.filter(({ className }) => className.includes("underline"))).toEqual([]);
      expect(inSheet().getAllByRole("button").filter(({ className }) => className.includes("bg-ink"))).toHaveLength(1);
      act(() => void escape());
    }
  });

  /** An account in a state in which the action cannot be done, what its sheet says, and where its one button leads. */
  const NEW = "visitor-2";
  const deposited = () => void world.execute(ME, { kind: "deposit", user: ME, amount: 1_000n * SCALE });
  const allTaken = () => {
    deposited();
    world.execute(ME, { kind: "mint", user: ME, amount: 9_765_000_000n });
  };
  const oldPrice = () =>
    vi.spyOn(MockClient.prototype, "price").mockImplementation(async function (this: MockClient) {
      return { ...this.world.price(), mintPrice: null, sellPrice: null, mintPriceError: "StalePrice" as const, maxLtvBps: 0 };
    });
  const stopped = () => {
    deposited();
    world.issuerFreeze(ME);
  };
  it.each<[string, string, string, string, () => unknown, string, string]>([
    ["nothing", "buy-bonds", "buy", NEW, () => {}, "Tienes 0 USDC.", "get-usdc"],
    ["nothing", "go-get", "get", NEW, () => {}, "Para sacar dólares hacen falta bonos.", "first-go-buy"],
    ["nothing", "go-give-back", "give-back", NEW, () => {}, "No debes nada.", "first-go-buy"],
    ["nothing", "go-sell", "sell", NEW, () => {}, "Todavía no tienes bonos para vender.", "first-go-buy"],
    ["nothing", "go-deposit", "deposit", NEW, () => {}, "Todavía no tienes bonos en tu billetera.", "first-go-buy"],
    ["nothing", "go-withdraw", "withdraw", NEW, () => {}, "No tienes bonos guardados.", "first-go-buy"],
    ["bonds in the wallet", "go-give-back", "give-back", ME, () => {}, "No debes nada.", "first-go-get"],
    ["bonds in the wallet", "go-withdraw", "withdraw", ME, () => {}, "No tienes bonos guardados.", "first-go-deposit"],
    ["every bond deposited", "go-deposit", "deposit", ME, deposited, "Ya guardaste todos tus bonos.", "first-go-get"],
    ["every dollar out", "go-get", "get", ME, allTaken, "No te queda nada por sacar.", "first-go-giveBack"],
    ["every dollar out", "go-withdraw", "withdraw", ME, allTaken, "Tus bonos respaldan los $976,50 que debes.", "first-go-giveBack"],
    ["every dollar out", "go-sell", "sell", ME, allTaken, "Tus bonos respaldan lo que debes. Devuelve dólares para poder venderlos.", "first-go-giveBack"],
    ["an old price", "go-get", "get", ME, oldPrice, "Ahora no se pueden sacar dólares.", "check-again"],
    ["a stopped account", "go-deposit", "deposit", ME, stopped, "Quien emite los bonos detuvo esta cuenta.", "check-again"],
    ["a stopped account", "buy-bonds", "buy", ME, stopped, "Quien emite los bonos detuvo esta cuenta.", "check-again"],
  ])("with %s, %s opens the whole form, says what is missing, and sends nothing", async (_, id, form, account, prepare, why, way) => {
    prepare();
    const sent = [vi.spyOn(MockClient.prototype, "submit"), vi.spyOn(MockClient.prototype, "buyBonds"), vi.spyOn(MockWorld.prototype, "execute"), vi.spyOn(MockWorld.prototype, "buyBonds")];
    const had = JSON.stringify([world.position(account), world.balances(account)], (_key, value) => (typeof value === "bigint" ? String(value) : value));
    renderScreen(<AccountScreen />, { world, account, locale: "es" });
    await screen.findByTestId("rows");
    if (!IN_MORE.includes(id)) expect(screen.getByTestId(id).getAttribute("aria-disabled")).toBeNull();
    await open(id);
    expect(sheet().open).toBe(true);
    expect((await inSheet().findByTestId("first-text")).textContent).toBe(why);
    // One button that can be pressed looks like the main one, and it is the way there.
    expect(inSheet().getAllByRole("button").filter(({ className }) => className.includes("bg-ink")).map(({ dataset }) => dataset.testid)).toEqual([way]);
    const field = inSheet().getByTestId<HTMLInputElement>(`${form}-amount`);
    const slider = inSheet().getByTestId<HTMLInputElement>(`${form}-amount-slider`);
    const submit = inSheet().getByTestId(`${form}-submit`);
    expect([field.disabled, slider.disabled, inSheet().getByTestId<HTMLButtonElement>(`${form}-amount-max`).disabled]).toEqual([true, true, true]);
    expect(submit.getAttribute("aria-disabled")).toBe("true");
    // Not even when the browser is made to press, type and drag.
    fireEvent.change(field, { target: { value: "1" } });
    fireEvent.change(slider, { target: { value: "50" } });
    await act(async () => fireEvent.click(submit));
    fireEvent.keyDown(submit, { key: "Enter" });
    await userEvent.click(submit);
    expect(submit.getAttribute("aria-disabled")).toBe("true");
    for (const spy of sent) expect(spy).not.toHaveBeenCalled();
    expect(JSON.stringify([world.position(account), world.balances(account)], (_key, value) => (typeof value === "bigint" ? String(value) : value))).toBe(had);
  });

  it("leads from what is missing to where it is, in the same sheet", async () => {
    renderScreen(<AccountScreen />, { world, account: NEW, locale: "es" });
    await screen.findByTestId("rows");
    await open("go-get");
    const way = await inSheet().findByTestId("first-go-buy");
    expect(way.textContent).toBe("Primero compra bonos");
    await userEvent.click(way);
    await userEvent.click(await inSheet().findByTestId("get-usdc"));
    await waitFor(() => expect(inSheet().getByTestId("buy-submit").getAttribute("aria-disabled")).toBeNull());
    expect(inSheet().queryByTestId("first")).toBeNull();
    expect(router.push).not.toHaveBeenCalled();
  });

  it("gives the address for dollars that are somewhere else", async () => {
    deposited();
    world.execute(ME, { kind: "pay", user: ME, to: "shop", amount: 300n * SCALE });
    await show();
    await open("go-give-back");
    expect(await text("first-text")).toBe("No tienes dólares en esta billetera.");
    expect(await text("wallet-address")).toBe(ME);
  });

  it("chooses with the bar a share of what there is, which the field then says", async () => {
    await show();
    await open("go-get");
    const slider = await inSheet().findByTestId<HTMLInputElement>("get-amount-slider");
    const field = inSheet().getByTestId<HTMLInputElement>("get-amount");
    // $300 of $976,50.
    expect([field.value, slider.value]).toEqual(["300", "31"]);
    expect(slider.getAttribute("aria-label")).toBe("Cantidad en dólares");
    fireEvent.change(slider, { target: { value: "50" } });
    expect([field.value, slider.value, slider.getAttribute("aria-valuetext")]).toEqual(["488,25", "50", "$488,25, el 50% de lo que se puede"]);
    expect([await text("get-owe"), await text("get-submit"), await text("get-use")]).toEqual(["$488,25", "Sacar $488,25", "50%"]);
    expect(inSheet().getByTestId("get-amount-track").dataset.near).toBeUndefined();
    fireEvent.change(slider, { target: { value: "100" } });
    expect([field.value, await text("get-use")]).toEqual(["976,50", "100%"]);
    expect(inSheet().getByTestId("get-amount-track").dataset.near).toBe("true");
    // What is typed moves the bar, and too much of it is refused as before.
    fireEvent.change(field, { target: { value: "97,65" } });
    expect(slider.value).toBe("10");
    fireEvent.change(field, { target: { value: "977" } });
    expect([slider.value, inSheet().getByTestId("get-submit").getAttribute("aria-disabled")]).toEqual(["100", "true"]);
    fireEvent.change(slider, { target: { value: "0" } });
    expect([field.value, await text("get-submit")]).toEqual(["", "Escribe una cantidad"]);
    fireEvent.change(slider, { target: { value: "25" } });
    await userEvent.click(inSheet().getByTestId("get-submit"));
    expect(await text("receipt-amount")).toBe("$244,12");
    expect(world.position(ME).debt).toBe(2_441_200_000n);
  });

  it("draws the part of the limit that is taken already before what can be added", async () => {
    deposited();
    world.execute(ME, { kind: "mint", user: ME, amount: 300n * SCALE });
    await show();
    await open("go-get");
    expect((await inSheet().findByTestId("get-amount-before")).style.width).toBe("31%");
    fireEvent.change(inSheet().getByTestId("get-amount-slider"), { target: { value: "100" } });
    expect([await text("get-owe"), await text("get-use")]).toEqual(["$976,50", "100%"]);
  });

  it("proposes no more than half, whatever the limit is", async () => {
    world.faucet(ME, 460n * SCALE);
    await show();
    await open("go-get");
    expect((await inSheet().findByTestId<HTMLInputElement>("get-amount")).value).toBe("712,84");
    expect(inSheet().queryByTestId("get-near")).toBeNull();
  });

  it("keeps every sheet to three lines and one short one, with the rest folded away", async () => {
    world.usdcFaucet(ME, 1_000n * SCALE);
    world.execute(ME, { kind: "deposit", user: ME, amount: 600n * SCALE });
    world.execute(ME, { kind: "mint", user: ME, amount: 100n * SCALE });
    await show();
    for (const id of ["buy-bonds", "go-get", "go-give-back", "go-sell", "go-deposit", "go-withdraw", "go-exit"]) {
      await open(id);
      const lines = await inSheet().findByTestId("lines");
      expect(lines.children.length).toBeLessThanOrEqual(3);
      const said = [...sheet().querySelectorAll("p")].filter((one) => one.closest("details") === null && !one.classList.contains("sr-only") && one.textContent !== "" && !one.dataset.testid?.endsWith("-hint"));
      expect(said.length).toBeLessThanOrEqual(1);
      expect(said.map(({ textContent }) => textContent!.length).every((length) => length < 110)).toBe(true);
      for (const details of sheet().querySelectorAll("details")) expect(details.open).toBe(false);
      act(() => void escape());
    }
  });

  it("keeps what matters about the test money in the details of buying", async () => {
    world.usdcFaucet(ME, 1_000n * SCALE);
    await show();
    await open("buy-bonds");
    const details = await inSheet().findByTestId("details");
    expect(details.textContent).toContain("Aquí los vende un puesto de prueba nuestro");
    expect(details.textContent).toContain("no vale dinero");
    expect(within(details).getByTestId("get-usdc")).toBeTruthy();
  });

  it("gives receipts of three lines at most, and the date for an older operation", async () => {
    world.execute(ME, { kind: "deposit", user: ME, amount: 400n * SCALE });
    world.execute(ME, { kind: "mint", user: ME, amount: 100n * SCALE });
    await show();
    const [newest, older] = await screen.findAllByTestId("operation");
    await userEvent.click(within(newest).getByRole("button"));
    const lines = () => [...inSheet().getByTestId("receipt").querySelectorAll<HTMLElement>("[data-testid]")].map(({ dataset, textContent }) => [dataset.testid, textContent]);
    expect(lines()).toEqual([["receipt-amount", "$100"], ["receipt-owed", "$100,00"], ["receipt-dollars", "$100,00"]]);
    act(() => void escape());
    await userEvent.click(within(older).getByRole("button"));
    expect(lines().map(([id]) => id)).toEqual(["receipt-amount", "receipt-date"]);
  });
});
