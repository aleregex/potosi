import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MockClient, MockWorld, ORACLE_NAMES, PotosiError, SCALE, TEST_WALLET_BONDS, VAULT_ADDRESS, addressEnds, formatMoney, saleOf, type Operation } from "@/lib/potosi";
import { mockBackend } from "@/lib/potosi/backend";
import { confirmIt, goOn, renderScreen } from "@/tests/render";
import { AccountScreen } from "./account-screen";
import { AccountSheet, useAccountSheet } from "./account-sheet";
import { BondsScreen } from "./bonds-screen";
import { GiveBackScreen } from "./give-back-screen";
import { LoanScreen } from "./loan-screen";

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
/** What it says. The strong figures keep their unit beside them with a space that does not break: here it is a plain one. */
const text = async (id: string) => (await screen.findByTestId(id)).textContent!.replaceAll("\u00a0", " ");
/** The buttons in copper that can be pressed. One that cannot is grey, whatever its look. */
/** What the receipt in view says was done, over its figure. Its title is one word, the same for all. */
const did = () => inSheet().getByTestId("receipt-amount").previousElementSibling!.textContent;
const copper = () => inSheet().getAllByRole("button").filter(({ className }) => className.includes("bg-primary") && !className.includes("!bg-desk"));
/** Every sheet there is, one button each: for a state of the account in which no place offers it. */
const PATHS: Record<string, string> = { "buy-bonds": "/buy", "go-sell": "/sell", "go-get": "/get", "go-give-back": "/give-back", "go-deposit": "/deposit", "go-withdraw": "/withdraw", "go-exit": "/exit" };
function Anywhere() {
  const state = useAccountSheet("/loan");
  return (
    <main data-testid="main-buttons">
      {Object.entries(PATHS).map(([id, path]) => (
        <button key={id} type="button" data-testid={id} onClick={(event) => state.show(path, event.currentTarget)}>
          {path}
        </button>
      ))}
      <AccountSheet state={state} />
    </main>
  );
}
const PLACES = { bonds: <BondsScreen />, loan: <LoanScreen />, account: <AccountScreen />, anywhere: <Anywhere /> };
/** Where each action is. */
const placeOf = (id: string) => (id === "buy-bonds" || id === "go-sell" ? "bonds" : id === "go-send" || id === "go-receive" ? "account" : "loan");
const show = async (place: keyof typeof PLACES = "loan", account = ME) => {
  const shown = renderScreen(PLACES[place], { world, account, locale: "es" });
  await screen.findByTestId("main-buttons");
  return shown;
};
/** A small loan, with part of the bonds: only with one does the loan offer to move bonds by hand. */
const owing = () => {
  world.execute(ME, { kind: "deposit", user: ME, amount: 100n * SCALE });
  world.execute(ME, { kind: "mint", user: ME, amount: 10n * SCALE });
};
const ADJUST = ["go-deposit", "go-withdraw"];
/** Presses an action. Moving bonds by hand is behind a row of the loan. */
const open = async (id: string) => {
  if (ADJUST.includes(id) && !sheet().open && screen.queryByTestId(id) === null) await userEvent.click(screen.getByTestId("go-adjust"));
  await userEvent.click(await screen.findByTestId(id));
  // Receive and Send first ask which way: here it is an address of Stellar.
  if (id === "go-send" || id === "go-receive") await userEvent.click(await screen.findByTestId(`${id.slice(3)}-address-way`));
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

describe("the sheet of the three places", () => {
  it.each([
    ["go-deposit", "deposit", "Tendrás bloqueados1.000 bonos"],
    ["go-get", "get", "Deberás$310,00"],
  ])("opens the form of %s over the place, without leaving it", async (id, form, result) => {
    owing();
    await show();
    expect(sheet().open).toBe(false);
    await open(id);
    await waitFor(() => expect(sheet().open).toBe(true));
    expect(sheet().getAttribute("aria-label")).toBeTruthy();
    expect((await inSheet().findByTestId("lines")).textContent).toBe(result);
    expect(inSheet().getByTestId(`${form}-continue`).textContent).toBe("Continuar");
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
    await open("go-get");
    await inSheet().findByTestId("get-continue");
    expect(sheet().contains(document.activeElement)).toBe(true);
    act(() => void close());
    await waitFor(() => expect(sheet().open).toBe(false));
    await waitFor(() => expect(screen.queryByTestId("get-continue")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("go-get")));
  });

  it("stays when a press begins inside and ends outside", async () => {
    owing();
    await show();
    await open("go-deposit");
    fireEvent.pointerDown(await inSheet().findByTestId("deposit-amount"));
    fireEvent.click(sheet());
    expect(sheet().open).toBe(true);
  });

  it("goes from the form to the receipt and back to where it was opened", async () => {
    owing();
    await show();
    await open("go-deposit");
    await confirmIt("deposit");
    expect(await text("receipt-amount")).toBe("900 bonos");
    expect(world.position(ME).collateral).toBe(1_000n * SCALE);
    expect((await screen.findByTestId("back-to-account")).textContent).toBe("Listo");
    await open("back-to-account");
    await waitFor(() => expect(sheet().open).toBe(false));
    await waitFor(async () => expect(await text("aside")).toBe("1.000 bloqueados"));
    expect([router.push.mock.calls, router.replace.mock.calls]).toEqual([[], []]);
  });

  it("goes on to withdrawing once nothing is owed", async () => {
    world.execute(ME, { kind: "deposit", user: ME, amount: 1_000n * SCALE });
    world.execute(ME, { kind: "mint", user: ME, amount: 300n * SCALE });
    await show();
    await open("go-give-back");
    await confirmIt("give-back");
    await userEvent.click(await inSheet().findByTestId("receipt-withdraw"));
    expect(await inSheet().findByTestId("withdraw-continue")).toBeTruthy();
    expect(world.position(ME)).toMatchObject({ debt: 0n, collateral: 1_000n * SCALE });
  });

  it("buys with test USDC, which it also gives", async () => {
    await show("bonds");
    await open("buy-bonds");
    await userEvent.click(await inSheet().findByTestId("get-usdc"));
    await waitFor(() => expect(inSheet().getByTestId("buy-continue").getAttribute("aria-disabled")).toBeNull());
    await confirmIt("buy");
    expect(await text("receipt-paid")).toBe("1.000 USDC");
    // One press did both: what was bought is deposited, and the wallet keeps what it had.
    const bought = BigInt((await text("receipt-amount"))!.replace(/\D/g, ""));
    expect(await text("receipt-deposited")).toBe("Ya están bloqueados y rindiendo.");
    expect(world.position(ME).collateral).toBeGreaterThan(0n);
    expect(world.position(ME).collateral.toString()).toContain(bought.toString().replace(/0+$/, ""));
    expect(world.balances(ME).bond).toBe(TEST_WALLET_BONDS);
    expect(world.desk(ME).usdc).toBe(0n);
    expect(router.push).not.toHaveBeenCalled();
  });

  it("shows the two steps of buying, one after the other", async () => {
    world.usdcFaucet(ME, 1_000n * SCALE);
    const chain = slowly();
    await show("bonds");
    await open("buy-bonds");
    expect(screen.queryByTestId("steps")).toBeNull();
    await confirmIt("buy");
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
    await show("bonds");
    await open("buy-bonds");
    await confirmIt("buy");
    await waitFor(() => expect(screen.getByTestId("steps").dataset.at).toBe("deposit"));
    await act(async () => chain.fail(new PotosiError("NetworkUnavailable")));
    expect(await text("receipt-waiting")).toContain("Están en tu billetera, rindiendo.");
    expect(screen.queryByTestId("receipt-deposited")).toBeNull();
    expect(world.position(ME).collateral).toBe(0n);
    expect(world.balances(ME).bond).toBeGreaterThan(TEST_WALLET_BONDS);
    vi.restoreAllMocks();
    const next = inSheet().getByTestId("receipt-next");
    expect(next.textContent).toBe("Bloquearlos");
    await userEvent.click(next);
    expect(await inSheet().findByTestId("deposit-continue")).toBeTruthy();
  });

  it("sells deposited bonds: what is received and the fee before, and the same dollars after", async () => {
    world.execute(ME, { kind: "deposit", user: ME, amount: 1_000n * SCALE });
    const quote = saleOf(100n * SCALE, world.price().sellPrice!);
    await show("bonds");
    await open("go-sell");
    fireEvent.change(await inSheet().findByTestId("sell-amount"), { target: { value: "100" } });
    expect(await text("lines")).toBe(`Recibes unos${formatMoney(quote.out, "es")}`);
    await goOn("sell");
    expect(await text("sell-bonds")).toBe("100 bonos");
    expect(await text("sell-fee")).toBe(formatMoney(quote.fee, "es"));
    expect(await text("sell-receive")).toBe(formatMoney(quote.out, "es"));
    expect(quote.fee).toBeGreaterThan(0n);
    await userEvent.click(inSheet().getByTestId("sell-submit"));
    expect(await text("receipt-amount")).toBe("100 bonos");
    expect(await text("receipt-got")).toBe(formatMoney(quote.out, "es"));
    expect(world.balances(ME)).toEqual({ bond: 0n, ptsi: quote.out });
    expect(await text("receipt-kept")).toBe("900 bonos");
    expect(world.position(ME)).toMatchObject({ collateral: 900n * SCALE, debt: 0n });
  });

  it("says after a sale from the wallet the locked bonds as they were, which it did not touch, and the dollars there are now", async () => {
    world.execute(ME, { kind: "deposit", user: ME, amount: 400n * SCALE });
    const quote = saleOf(100n * SCALE, world.price().sellPrice!);
    await show("bonds");
    await open("go-sell");
    fireEvent.change(await inSheet().findByTestId("sell-amount"), { target: { value: "100" } });
    await confirmIt("sell");
    expect(await text("receipt-amount")).toBe("100 bonos");
    expect(await text("receipt-dollars")).toBe(formatMoney(quote.out, "es"));
    expect(await text("receipt-kept")).toBe("400 bonos");
    expect(world.position(ME)).toMatchObject({ collateral: 400n * SCALE, debt: 0n });
  });

  it("says where the bonds are when they left for the wallet and were not sold, and sells them on the second try", async () => {
    world.execute(ME, { kind: "deposit", user: ME, amount: 1_000n * SCALE });
    const submit = MockClient.prototype.submit;
    const spy = vi.spyOn(MockClient.prototype, "submit").mockImplementation(async function (this: MockClient, operation: Operation) {
      if (operation.kind === "sell") throw new PotosiError("NetworkUnavailable");
      return submit.call(this, operation);
    });
    await show("bonds");
    await open("go-sell");
    fireEvent.change(await inSheet().findByTestId("sell-amount"), { target: { value: "100" } });
    await confirmIt("sell");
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
    const shown = await show("bonds");
    await open("go-sell");
    fireEvent.change(await inSheet().findByTestId("sell-amount"), { target: { value: "500" } });
    expect(await text("sell-amount-problem")).toContain("487,96 bonos");
    expect(inSheet().getByTestId("sell-continue").getAttribute("aria-disabled")).toBe("true");
    shown.unmount();
    vi.spyOn(MockClient.prototype, "price").mockImplementation(async function (this: MockClient) {
      return { ...this.world.price(), sellPrice: null };
    });
    await show("bonds");
    await open("go-sell");
    expect(await text("sell-amount-hint")).toBe("Ahora no se puede vender: no hay un precio al día.");
    expect(inSheet().getByTestId("sell-continue").getAttribute("aria-disabled")).toBe("true");
    await goOn("sell");
    expect(screen.queryByTestId("sell-submit")).toBeNull();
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
    await show("anywhere");
    await open("go-exit");
    await waitFor(() => expect(inSheet().getByTestId("sheet-title").textContent).toBe("Salida de emergencia"));
    expect(inSheet().getByTestId("exit-continue").getAttribute("aria-disabled")).toBe("true");
    fireEvent.change(inSheet().getByTestId("exit-amount"), { target: { value: "100" } });
    await goOn("exit");
    expect(sheet().textContent).toContain("Funciona aunque fallen las fuentes de precio. Cuesta hasta 0,5% más.");
    // By hand, from the official value of 1.0850000 an hour old: see exiting.test.ts.
    expect([await text("exit-give"), await text("exit-receive"), await text("exit-extra")]).toEqual(["$100", "91,61 bonos", "0,45 bonos"]);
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
    await goOn("exit");
    expect(await text("exit-extra")).toBe("el cambio normal está cerrado");
    await userEvent.click(inSheet().getByTestId("exit-submit"));
    expect(await text("receipt-amount")).toBe("$300");
    expect(world.balances(ME).ptsi).toBe(0n);
  });

  it.each<[string, () => unknown, string]>([
    ["no dollars", () => {}, "Tienes $0,00 en tu billetera."],
    ["a frozen wallet", () => (withDollars(), world.issuerFreeze(ME)), "Quien emite los bonos detuvo esta cuenta."],
    ["a frozen vault", () => (withDollars(), world.issuerFreeze(VAULT_ADDRESS)), "Ahora no pueden salir bonos de Potosí."],
    [
      "nothing to pay with",
      () => {
        world = new MockWorld({ seed: false });
        world.faucet(ME, TEST_WALLET_BONDS);
        withDollars();
      },
      "Potosí no tiene bonos para cambiar ahora.",
    ],
  ])("with %s the emergency exit opens the same form, says why under the amount, and sends nothing", async (_, prepare, why) => {
    prepare();
    const sent = vi.spyOn(MockClient.prototype, "submit");
    await show("anywhere");
    await open("go-exit");
    expect(await text("exit-amount-hint")).toBe(why);
    // Nothing in copper can be pressed: the one button is there, in grey.
    expect(copper()).toEqual([]);
    const submit = inSheet().getByTestId("exit-continue");
    expect([submit.textContent, submit.getAttribute("aria-disabled")]).toEqual(["Continuar", "true"]);
    // Not even with an amount typed: it is more than there is.
    fireEvent.change(inSheet().getByTestId("exit-amount"), { target: { value: "1" } });
    expect(await text("exit-amount-problem")).toBeTruthy();
    await userEvent.click(submit);
    expect(submit.getAttribute("aria-disabled")).toBe("true");
    expect(inSheet().queryByTestId("exit-submit")).toBeNull();
    expect(sent).not.toHaveBeenCalled();
  });

  it("opens the receipt of an operation over the place", async () => {
    world.execute(ME, { kind: "deposit", user: ME, amount: 400n * SCALE });
    await show("account");
    const [row] = await screen.findAllByTestId("operation");
    await userEvent.click(within(row).getByRole("button"));
    expect(await text("receipt-amount")).toBe("400 bonos");
    expect(router.push).not.toHaveBeenCalled();
  });

  it("draws the growth of the period that is picked, and marks the projection", async () => {
    world.advance(10 * 24 * 3_600);
    await show("bonds");
    const growth = await screen.findByTestId("growth");
    expect(growth.dataset).toMatchObject({ of: "yours", known: "all", unit: "day" });
    await open("growth-by-month");
    await waitFor(() => expect(screen.getByTestId("growth").dataset.unit).toBe("month"));
    await waitFor(async () => expect(await text("growth-caption")).toBe("Este mes, hasta ahora"));
    fireEvent.change(screen.getByTestId("growth-day"), { target: { value: "8" } });
    expect(await text("growth-caption")).toMatch(/, esperado$/);
    expect(await text("growth-legend")).toContain("Esperado al ritmo de hoy, no garantizado");
  });

  it("can be put away while an operation runs, says so, and comes back with the result", async () => {
    owing();
    const chain = slowly();
    await show();
    await open("go-deposit");
    await confirmIt("deposit");
    act(() => void escape());
    await waitFor(() => expect(sheet().open).toBe(false));
    expect(await text("running")).toContain("en camino");
    // Any action leads back to the one that runs, and never starts a second one.
    await open("go-get");
    await waitFor(() => expect(sheet().open).toBe(true));
    expect(screen.queryByTestId("get-continue")).toBeNull();
    act(() => void fireEvent.click(screen.getByTestId("sheet-close")));
    await act(async () => chain.pass());
    expect(await text("receipt-amount")).toBe("900 bonos");
    await waitFor(() => expect(sheet().open).toBe(true));
    await waitFor(() => expect(screen.queryByTestId("running")).toBeNull());
    expect(world.position(ME).collateral).toBe(1_000n * SCALE);
  });

  it("comes back with what failed too, and nothing moved", async () => {
    owing();
    const chain = slowly();
    await show();
    await open("go-deposit");
    await confirmIt("deposit");
    act(() => void escape());
    await act(async () => chain.fail(new PotosiError("NetworkUnavailable")));
    await waitFor(() => expect(sheet().open).toBe(true));
    expect(await inSheet().findByRole("alert")).toBeTruthy();
    expect(world.position(ME).collateral).toBe(100n * SCALE);
  });

  it("shows how the bonds earn", async () => {
    await show("bonds");
    await open("growth-how");
    expect(await inSheet().findByTestId("bond-value")).toBeTruthy();
  });

  it("has one button in copper, and none of its actions is underlined", async () => {
    owing();
    for (const id of ["go-deposit", "go-get", "buy-bonds", "go-sell", "go-send", "go-receive"]) {
      const shown = await show(placeOf(id));
      await open(id);
      await waitFor(() => expect(inSheet().getAllByRole("button").length).toBeGreaterThan(1));
      const all = [...sheet().querySelectorAll<HTMLElement>("button, a, summary")];
      expect(all.filter(({ className }) => className.includes("underline"))).toEqual([]);
      await waitFor(() => expect(inSheet().getAllByRole("button").filter(({ className }) => className.includes("bg-primary"))).toHaveLength(1));
      shown.unmount();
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
  it.each<[string, string, string, string, () => unknown, string, string[]]>([
    ["nothing", "buy-bonds", "buy", NEW, () => {}, "Tienes 0 USDC en tu billetera.", ["get-usdc"]],
    ["nothing", "go-get", "get", NEW, () => {}, "Puedes pedir hasta $0,00.", []],
    ["nothing", "go-give-back", "give-back", NEW, () => {}, "Debes $0,00 y tienes $0,00 en tu billetera.", []],
    ["nothing", "go-sell", "sell", NEW, () => {}, "Puedes vender hasta 0 bonos.", []],
    ["nothing", "go-deposit", "deposit", NEW, () => {}, "Tienes 0 bonos en tu billetera.", []],
    ["nothing", "go-withdraw", "withdraw", NEW, () => {}, "Tienes 0 bonos bloqueados.", []],
    ["bonds in the wallet", "go-give-back", "give-back", ME, () => {}, "Debes $0,00 y tienes $0,00 en tu billetera.", []],
    ["bonds in the wallet", "go-withdraw", "withdraw", ME, () => {}, "Tienes 0 bonos bloqueados.", []],
    ["every bond deposited", "go-deposit", "deposit", ME, deposited, "Tienes 0 bonos en tu billetera.", []],
    ["every dollar out", "go-get", "get", ME, allTaken, "No te queda nada por pedir.", []],
    ["every dollar out", "go-withdraw", "withdraw", ME, allTaken, "Tus bonos respaldan los $976,50 que debes.", []],
    ["every dollar out", "go-sell", "sell", ME, allTaken, "Tus bonos respaldan lo que debes. Devuelve dólares para poder venderlos.", []],
    ["an old price", "go-get", "get", ME, oldPrice, "Ahora no se pueden pedir dólares.", []],
    ["a stopped account", "go-deposit", "deposit", ME, stopped, "Quien emite los bonos detuvo esta cuenta.", []],
    ["a stopped account", "buy-bonds", "buy", ME, stopped, "Quien emite los bonos detuvo esta cuenta.", []],
  ])("with %s, %s opens the same form as ever, says what is missing under the amount, and sends nothing", async (_, id, form, account, prepare, why, ways) => {
    prepare();
    const sent = [vi.spyOn(MockClient.prototype, "submit"), vi.spyOn(MockClient.prototype, "buyBonds"), vi.spyOn(MockWorld.prototype, "execute"), vi.spyOn(MockWorld.prototype, "buyBonds")];
    const had = JSON.stringify([world.position(account), world.balances(account)], (_key, value) => (typeof value === "bigint" ? String(value) : value));
    // The loan offers giving back and moving bonds by hand only while something is owed. With nothing at all it only leads to the bonds.
    const offered = account !== NEW && (id === "go-get" || placeOf(id) !== "loan" || world.position(ME).debt > 0n);
    await show(offered ? placeOf(id) : "anywhere", account);
    if (!offered || !ADJUST.includes(id)) expect(screen.getByTestId(id).getAttribute("aria-disabled")).toBeNull();
    await open(id);
    await waitFor(() => expect(sheet().open).toBe(true));
    expect(await text(`${form}-amount-hint`)).toBe(why);
    // The form is whole: the field, the bar, one line of result and one button at the foot. No other design for an account without.
    expect(inSheet().getByTestId("lines").children.length).toBe(1);
    expect(inSheet().queryByTestId("first")).toBeNull();
    // Nothing in copper can be pressed, but the faucet of the test USDC where that is what is missing: it stands where Continue is.
    expect(copper().map(({ dataset }) => dataset.testid)).toEqual(ways);
    const field = inSheet().getByTestId<HTMLInputElement>(`${form}-amount`);
    const slider = inSheet().getByTestId<HTMLInputElement>(`${form}-amount-slider`);
    const submit = inSheet().queryByTestId(`${form}-continue`);
    expect(submit === null).toBe(ways.length > 0);
    expect(inSheet().getByTestId("sheet-foot").querySelectorAll("button")).toHaveLength(1);
    if (submit !== null) expect([submit.textContent, submit.getAttribute("aria-disabled")]).toEqual(["Continuar", "true"]);
    // Not even when the browser is made to press, type and drag: any amount is more than there is.
    fireEvent.change(field, { target: { value: "1" } });
    expect(inSheet().getByTestId(`${form}-amount-problem`).textContent).toBeTruthy();
    fireEvent.change(slider, { target: { value: "50" } });
    fireEvent.click(inSheet().getByTestId(`${form}-amount-max`));
    expect(field.value).toBe("");
    if (submit !== null) {
      await act(async () => fireEvent.click(submit));
      fireEvent.keyDown(submit, { key: "Enter" });
      await userEvent.click(submit);
      expect(submit.getAttribute("aria-disabled")).toBe("true");
    }
    expect(inSheet().queryByTestId(`${form}-submit`)).toBeNull();
    for (const spy of sent) expect(spy).not.toHaveBeenCalled();
    expect(JSON.stringify([world.position(account), world.balances(account)], (_key, value) => (typeof value === "bigint" ? String(value) : value))).toBe(had);
  });

  it("gives what is missing to buy where Continue is, and Continue takes its place in the same sheet", async () => {
    await show("anywhere", NEW);
    await open("buy-bonds");
    const faucet = await inSheet().findByTestId("get-usdc");
    expect(faucet.textContent).toBe("Recibir 1.000 USDC de prueba");
    expect(inSheet().getByTestId("sheet-foot").contains(faucet)).toBe(true);
    expect(inSheet().queryByTestId("buy-continue")).toBeNull();
    await userEvent.click(faucet);
    await waitFor(() => expect(inSheet().getByTestId("buy-continue").getAttribute("aria-disabled")).toBeNull());
    // Once there is USDC the faucet is gone: it is offered only in the place of a Continue that could do nothing.
    expect(inSheet().queryByTestId("get-usdc")).toBeNull();
    expect(await text("buy-amount-hint")).toBe("Tienes 1.000 USDC en tu billetera.");
    expect(world.desk(NEW).usdc).toBe(1_000n * SCALE);
    expect(sheet().open).toBe(true);
    expect(router.push).not.toHaveBeenCalled();
  });

  it("says in the form that the dollars owed are not in this wallet, and gives the address for them at the form's own address", async () => {
    deposited();
    world.execute(ME, { kind: "pay", user: ME, to: "shop", amount: 300n * SCALE });
    const shown = await show();
    await open("go-give-back");
    expect(await text("give-back-amount-hint")).toBe("Debes $300,00 y tienes $0,00 en tu billetera.");
    expect(inSheet().getByTestId("give-back-continue").getAttribute("aria-disabled")).toBe("true");
    shown.unmount();
    renderScreen(<GiveBackScreen />, { world, account: ME, locale: "es" });
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("No tienes dólares en esta billetera.");
    expect(await text("instead-giveBack")).toBe("Debes $300,00. Para devolverlos, envía los dólares a esta billetera y vuelve aquí.");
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
    expect(await text("get-owe")).toBe("$488,25");
    expect(inSheet().getByTestId("get-amount-track").dataset.near).toBeUndefined();
    fireEvent.change(slider, { target: { value: "100" } });
    expect(field.value).toBe("976,50");
    expect(inSheet().getByTestId("get-amount-track").dataset.near).toBe("true");
    // What is typed moves the bar, and too much of it is refused as before.
    fireEvent.change(field, { target: { value: "97,65" } });
    expect(slider.value).toBe("10");
    fireEvent.change(field, { target: { value: "977" } });
    expect([slider.value, inSheet().getByTestId("get-continue").getAttribute("aria-disabled")]).toEqual(["100", "true"]);
    fireEvent.change(slider, { target: { value: "0" } });
    expect([field.value, await text("get-continue")]).toEqual(["", "Escribe una cantidad"]);
    fireEvent.change(slider, { target: { value: "25" } });
    await goOn("get");
    expect([await text("get-receive"), await text("get-owe"), await text("get-use")]).toEqual(["$244,12", "$244,12", "25%"]);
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
    await goOn("get");
    expect([await text("get-owe"), await text("get-use")]).toEqual(["$976,50", "100%"]);
  });

  it("proposes no more than half, whatever the limit is", async () => {
    world.faucet(ME, 460n * SCALE);
    await show();
    await open("go-get");
    expect((await inSheet().findByTestId<HTMLInputElement>("get-amount")).value).toBe("712,84");
    await goOn("get");
    expect(inSheet().queryByTestId("get-near")).toBeNull();
  });

  it("asks for one thing at a time with one line of result, and sums it all up in one more step, with the rest folded away", async () => {
    world.usdcFaucet(ME, 1_000n * SCALE);
    world.execute(ME, { kind: "deposit", user: ME, amount: 600n * SCALE });
    world.execute(ME, { kind: "mint", user: ME, amount: 100n * SCALE });
    for (const id of ["buy-bonds", "go-get", "go-give-back", "go-sell", "go-deposit", "go-withdraw", "go-exit", "go-send"]) {
      const shown = await show(id === "go-exit" ? "anywhere" : placeOf(id));
      await open(id);
      const name = id === "buy-bonds" ? "buy" : id.slice(3);
      // Sentences: neither the line under a field, which is part of it, nor the figures of the summary.
      const said = () => [...sheet().querySelectorAll("p")].filter((one) => one.closest("details, [data-testid=lines]") === null && !one.classList.contains("sr-only") && one.textContent !== "" && !one.dataset.testid?.endsWith("-hint"));
      const main = () => copper().map(({ textContent }) => textContent);
      await inSheet().findByTestId(`${name}-continue`);
      if (name === "send") {
        await userEvent.click(inSheet().getByTestId("send-test"));
        await goOn(name);
      }
      fireEvent.change(await inSheet().findByTestId(`${name}-amount`), { target: { value: "10" } });
      // The amount: nothing but the field, the bar, one line and one button.
      expect(inSheet().getByTestId("lines").children.length).toBe(1);
      expect([said(), sheet().querySelectorAll("details").length, main()]).toEqual([[], 0, ["Continuar"]]);
      await goOn(name);
      expect([inSheet().getByTestId("sheet-title").textContent, main()]).toEqual(["Revisa y confirma", ["Confirmar"]]);
      expect(inSheet().getByTestId("lines").children.length).toBeLessThanOrEqual(4);
      expect(said().length).toBeLessThanOrEqual(1);
      expect(said().every(({ textContent }) => textContent!.length < 110)).toBe(true);
      for (const details of sheet().querySelectorAll("details")) expect(details.open).toBe(false);
      shown.unmount();
    }
  });

  it("names the USDC as test money where it is given, and says on the summary of buying what is paid, at which value and with no fee", async () => {
    await show("bonds");
    await open("buy-bonds");
    expect((await inSheet().findByTestId("get-usdc")).textContent).toBe("Recibir 1.000 USDC de prueba");
    await userEvent.click(inSheet().getByTestId("get-usdc"));
    await waitFor(() => expect(inSheet().getByTestId("buy-continue").getAttribute("aria-disabled")).toBeNull());
    await goOn("buy");
    const price = world.desk(ME).price!;
    expect([await text("buy-pay"), await text("buy-fee")]).toEqual(["1.000 USDC", "Ninguna"]);
    expect((await text("buy-value")).replace(/\D/g, "")).toContain(String(price).slice(0, 4));
    // Nothing is folded away on it: what there is to say is in view.
    expect(sheet().querySelectorAll("details")).toHaveLength(0);
    expect(world.desk(ME).usdc).toBe(1_000n * SCALE);
  });

  it("gives a receipt with what the account has after it and where to check it, and only the date for an older operation", async () => {
    world.execute(ME, { kind: "deposit", user: ME, amount: 400n * SCALE });
    world.execute(ME, { kind: "mint", user: ME, amount: 100n * SCALE });
    await show("account");
    const [newest, older] = await screen.findAllByTestId("operation");
    await userEvent.click(within(newest).getByRole("button"));
    const lines = () => [...inSheet().getByTestId("receipt").querySelectorAll<HTMLElement>("[data-testid]:not([data-testid=mark])")].map(({ dataset, textContent }) => [dataset.testid, textContent]);
    await waitFor(() => expect(lines()).toEqual([["receipt-amount", "$100"], ["receipt-kept", "400 bonos"], ["receipt-dollars", "$100,00"], ["receipt-owed", "$100,00"], ["receipt-simulated", "Simulada"]]));
    expect([inSheet().getByTestId("sheet-title").textContent, did()]).toEqual(["Exitoso", "Pediste"]);
    act(() => void escape());
    await userEvent.click(within(older).getByRole("button"));
    await waitFor(() => expect(lines().map(([id]) => id)).toEqual(["receipt-amount", "receipt-date", "receipt-simulated"]));
    expect(did()).toBe("Bloqueaste");
  });

  it("borrows against bonds that are not set aside yet in two steps, named before the press and while they run", async () => {
    const chain = slowly();
    await show();
    await open("go-get");
    await goOn("get");
    const names = ["Paso 1 de 2: Bloquear tus bonos como respaldo", "Paso 2 de 2: Recibir los dólares"];
    const ahead = within(await inSheet().findByTestId("steps-ahead")).getAllByRole("listitem");
    // Seen without their numbers, and heard with them.
    expect(ahead.map((item) => item.querySelector(".sr-only")!.textContent)).toEqual(names);
    expect(ahead.map((item) => item.querySelector("span[aria-hidden]:not(:empty)")!.textContent)).toEqual(names.map((name) => name.slice(name.indexOf(": ") + 2)));
    await userEvent.click(inSheet().getByTestId("get-submit"));
    const steps = () => within(screen.getByTestId("steps")).getAllByRole("listitem").map(({ dataset, textContent }) => [dataset.state, textContent!.slice(0, 11)]);
    await waitFor(() => expect(steps()).toEqual([["now", "Paso 1 de 2"], ["next", "Paso 2 de 2"]]));
    await act(async () => chain.pass());
    await waitFor(() => expect(steps().map(([state]) => state)).toEqual(["done", "now"]));
    expect(world.position(ME)).toMatchObject({ collateral: 1_000n * SCALE, debt: 0n });
    await act(async () => chain.pass());
    expect(await text("receipt-amount")).toBe("$300");
    expect(world.position(ME)).toMatchObject({ collateral: 1_000n * SCALE, debt: 300n * SCALE });
  });

  it("goes on with the second step alone when only the first one went through", async () => {
    const chain = slowly();
    await show();
    await open("go-get");
    await confirmIt("get");
    await act(async () => chain.pass());
    await waitFor(() => expect(world.position(ME).collateral).toBe(1_000n * SCALE));
    await act(async () => chain.fail(new PotosiError("NetworkUnavailable")));
    await waitFor(() => expect(inSheet().getByRole("alert").textContent).toContain("El primer paso ya se hizo."));
    vi.restoreAllMocks();
    const sent = vi.spyOn(MockClient.prototype, "submit");
    await userEvent.click(inSheet().getByTestId("progress-again"));
    expect(await text("receipt-amount")).toBe("$300");
    expect(sent.mock.calls.map(([{ kind }]) => kind)).toEqual(["mint"]);
    expect(world.position(ME)).toMatchObject({ collateral: 1_000n * SCALE, debt: 300n * SCALE });
  });

  it("goes from giving everything back to the bonds released, and there ends the simulation, with nothing to tell on GitHub", async () => {
    withDollars();
    await show();
    await open("go-give-back");
    await confirmIt("give-back");
    expect(await text("receipt-free")).toContain("Tus 1.000 bonos siguen bloqueados.");
    const main = () => inSheet().getAllByRole("button").filter(({ className }) => className.includes("bg-primary")).map(({ dataset }) => dataset.testid);
    expect(main()).toEqual(["receipt-withdraw"]);
    await userEvent.click(inSheet().getByTestId("receipt-withdraw"));
    await confirmIt("withdraw");
    expect(await inSheet().findByTestId("go-free")).toBeTruthy();
    expect(inSheet().queryByTestId("tell-author")).toBeNull();
    await waitFor(() => expect([inSheet().getByTestId("sheet-title").textContent, did(), inSheet().getByTestId("receipt-amount").textContent]).toEqual(["Exitoso", "Desbloqueaste", "1.000\u00a0bonos"]));
    expect(world.position(ME)).toMatchObject({ debt: 0n, collateral: 0n });
    expect(world.balances(ME).bond).toBe(TEST_WALLET_BONDS);
  });

  it("sends dollars that the account holds to an address, and says before what is left and what is still owed", async () => {
    withDollars();
    await show("account");
    await open("go-send");
    const next = () => inSheet().getByTestId("send-continue");
    expect([(await inSheet().findByTestId("send-continue")).textContent, next().getAttribute("aria-disabled")]).toEqual(["Continuar", "true"]);
    // Nothing is said of an address until it was tried: a press on Continue, or leaving the field.
    expect(inSheet().queryByTestId("send-to-problem")).toBeNull();
    await userEvent.click(next());
    expect(await text("send-to-problem")).toBe("Falta la dirección de quien recibe.");
    expect(inSheet().getByTestId("operation-step").dataset.step).toBe("1");
    fireEvent.change(inSheet().getByTestId("send-to"), { target: { value: ME } });
    expect(inSheet().queryByTestId("send-to-problem")).toBeNull();
    expect(next().getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(next());
    expect(await text("send-to-problem")).toBe("Esa es tu propia dirección.");
    expect(inSheet().getByTestId("send-to").getAttribute("aria-invalid")).toBe("true");
    expect(inSheet().getByTestId("operation-step").dataset.step).toBe("1");
    fireEvent.change(inSheet().getByTestId("send-to"), { target: { value: "" } });
    await userEvent.click(inSheet().getByTestId("send-test"));
    const to = inSheet().getByTestId<HTMLInputElement>("send-to").value;
    expect(inSheet().queryByTestId("send-to-problem")).toBeNull();
    await goOn("send");
    expect([inSheet().getByTestId("sheet-title").textContent, next().textContent, next().getAttribute("aria-disabled")]).toEqual(["Enviar", "Escribe una cantidad", "true"]);
    fireEvent.change(inSheet().getByTestId("send-amount"), { target: { value: "25" } });
    expect(await text("send-left")).toBe("$275,00");
    await goOn("send");
    // All of the address, which is what gets signed.
    expect([await text("send-pay"), await text("send-whom"), await text("send-left"), await text("send-owe")]).toEqual(["$25", to, "$275,00", "$300,00"]);
    expect(world.balances(ME).ptsi).toBe(300n * SCALE);
    await userEvent.click(inSheet().getByTestId("send-submit"));
    await waitFor(() => expect([inSheet().getByTestId("sheet-title").textContent, did()]).toEqual(["Exitoso", "Enviaste"]));
    expect([await text("receipt-amount"), await text("receipt-party"), await text("receipt-dollars")]).toEqual(["$25", addressEnds(to), "$275,00"]);
    expect([world.balances(to).ptsi, world.balances(ME).ptsi]).toEqual([25n * SCALE, 275n * SCALE]);
    expect(world.position(ME)).toMatchObject({ collateral: 1_000n * SCALE, debt: 300n * SCALE });
    await userEvent.click(inSheet().getByTestId("back-to-account"));
    // The list may still be the one from before the operation.
    await waitFor(() => expect(screen.getAllByTestId("operation")[0].dataset.kind).toBe("send"));
    const [row] = screen.getAllByTestId("operation");
    expect(row.textContent).toContain("Enviaste dólares");
    expect(within(row).getByTestId("operation-party").textContent).toBe(`· A ${addressEnds(to)}`);
  });

  it("never sends more than the account holds, although more could be borrowed", async () => {
    withDollars();
    await show("account");
    await open("go-send");
    await userEvent.click(await inSheet().findByTestId("send-test"));
    await goOn("send");
    expect(await text("send-amount-hint")).toBe("Tienes $300,00.");
    fireEvent.change(inSheet().getByTestId("send-amount"), { target: { value: "300,01" } });
    expect(await text("send-amount-problem")).toBe("Es más de lo que puedes enviar: hasta $300,00.");
    expect(inSheet().getByTestId("send-continue").getAttribute("aria-disabled")).toBe("true");
    await goOn("send");
    expect(inSheet().queryByTestId("send-submit")).toBeNull();
    expect(world.balances(ME).ptsi).toBe(300n * SCALE);
  });

  it("sends without a price, which moving one's own dollars does not need", async () => {
    withDollars();
    failSources();
    await show("account");
    await open("go-send");
    await userEvent.click(await inSheet().findByTestId("send-test"));
    await goOn("send");
    fireEvent.change(inSheet().getByTestId("send-amount"), { target: { value: "300" } });
    await confirmIt("send");
    expect([await text("receipt-amount"), await text("receipt-dollars")]).toEqual(["$300", "$0,00"]);
  });

  it("asks the same of whoever has no dollars to send, says that there are none under the amount, and sends nothing", async () => {
    const sent = vi.spyOn(MockClient.prototype, "send");
    await show("account");
    await open("go-send");
    // The same two steps as with dollars: who, and how much.
    expect((await inSheet().findByTestId("send-continue")).getAttribute("aria-disabled")).toBe("true");
    expect(inSheet().getByTestId("send-to")).toBeTruthy();
    expect(inSheet().queryByTestId("first")).toBeNull();
    await userEvent.click(inSheet().getByTestId("send-test"));
    await goOn("send");
    expect(await text("send-amount-hint")).toBe("Tienes $0,00.");
    expect(await text("send-left")).toBe("$0,00");
    const next = inSheet().getByTestId("send-continue");
    expect([next.textContent, next.getAttribute("aria-disabled")]).toEqual(["Continuar", "true"]);
    expect(copper()).toEqual([]);
    fireEvent.change(inSheet().getByTestId("send-amount"), { target: { value: "1" } });
    expect(await text("send-amount-problem")).toBe("Es más de lo que puedes enviar: hasta $0,00.");
    await userEvent.click(next);
    expect(next.getAttribute("aria-disabled")).toBe("true");
    expect(inSheet().queryByTestId("send-submit")).toBeNull();
    expect(sent).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it("shows whoever received them that they did, from whom and how many they have", async () => {
    withDollars();
    world.execute(ME, { kind: "send", user: ME, to: "friend", amount: 25n * SCALE });
    await show("account", "friend");
    const [row] = await screen.findAllByTestId("operation");
    expect(row.dataset.kind).toBe("receive");
    expect(row.textContent).toContain("Recibiste dólares");
    expect(within(row).getByTestId("operation-party").textContent).toBe(`· De ${ME}`);
    await userEvent.click(within(row).getByRole("button"));
    await waitFor(() => expect([inSheet().getByTestId("sheet-title").textContent, did()]).toEqual(["Exitoso", "Recibiste"]));
    expect([await text("receipt-amount"), await text("receipt-party"), await text("receipt-dollars")]).toEqual(["$25", ME, "$25,00"]);
  });

  it("does not send twice when the first answer was lost", async () => {
    withDollars();
    const submit = MockClient.prototype.submit;
    const spy = vi.spyOn(MockClient.prototype, "submit").mockImplementation(async function (this: MockClient, operation: Operation) {
      await submit.call(this, operation);
      throw new PotosiError("Unconfirmed");
    });
    await show("account");
    await open("go-send");
    await userEvent.click(await inSheet().findByTestId("send-test"));
    await goOn("send");
    fireEvent.change(inSheet().getByTestId("send-amount"), { target: { value: "25" } });
    await confirmIt("send");
    await userEvent.click(await inSheet().findByTestId("progress-again"));
    expect(await text("receipt-amount")).toBe("$25");
    expect(spy).toHaveBeenCalledTimes(1);
    expect(world.balances(ME).ptsi).toBe(275n * SCALE);
  });

  it("writes the most there is with four decimals, and moves all of it", async () => {
    world.faucet(ME, 5_765_059_280n);
    await show("bonds");
    await open("go-sell");
    expect(await text("sell-amount-hint")).toBe("Puedes vender hasta 1.576,5059 bonos.");
    await userEvent.click(inSheet().getByTestId("sell-amount-max"));
    expect(inSheet().getByTestId<HTMLInputElement>("sell-amount").value).toBe("1.576,5059");
    await goOn("sell");
    expect(await text("sell-bonds")).toBe("1.576,5059 bonos");
    await userEvent.click(inSheet().getByTestId("sell-submit"));
    await inSheet().findByTestId("receipt");
    expect(world.balances(ME).bond).toBe(0n);
  });

  it("warns at the edge of the limit on the summary, before anything is sent, and says what the loan is otherwise", async () => {
    deposited();
    await show();
    await open("go-get");
    await goOn("get");
    expect(await text("get-distance")).toMatch(/^Si tus bonos pierden \d+(,\d+)?% de su valor, se puede usar una parte para pagar tu deuda\.$/);
    expect(inSheet().queryByTestId("get-near")).toBeNull();
    await userEvent.click(inSheet().getByTestId("step-back"));
    fireEvent.change(inSheet().getByTestId("get-amount-slider"), { target: { value: "100" } });
    await goOn("get");
    expect(await text("get-near")).toContain("Al borde de tu límite");
    expect(inSheet().queryByTestId("get-distance")).toBeNull();
    expect(world.position(ME).debt).toBe(0n);
  });

  it("goes from step to step in the same sheet, which never closes, and goes back with what was typed", async () => {
    await show();
    await open("go-get");
    fireEvent.change(await inSheet().findByTestId("get-amount"), { target: { value: "120" } });
    const closed = vi.spyOn(HTMLDialogElement.prototype, "close");
    await goOn("get");
    const step = inSheet().getByTestId("operation-step");
    expect([step.dataset.step, document.activeElement === step]).toEqual(["confirm", true]);
    await userEvent.click(inSheet().getByTestId("step-back"));
    expect(inSheet().getByTestId<HTMLInputElement>("get-amount").value).toBe("120");
    await confirmIt("get");
    expect(await text("receipt-amount")).toBe("$120");
    expect(closed).not.toHaveBeenCalled();
  });

  it("ends in a receipt whose button to close is not the copper one", async () => {
    await show();
    await open("go-get");
    await confirmIt("get");
    const done = await inSheet().findByTestId("back-to-account");
    expect([done.textContent, done.className.includes("bg-primary")]).toEqual(["Listo", false]);
    expect(inSheet().getByTestId("mark").dataset.mark).toBe("done");
  });

  it("draws the address as a code, and says that the one of the simulation is not real", async () => {
    await show("account");
    await open("go-receive");
    expect(inSheet().getByTestId("receive-qr").getAttribute("aria-label")).toBe("QR de una cuenta simulada");
    expect(await text("receive-qr-simulated")).toBe("QR de una cuenta simulada");
  });

  it("draws the code of a real address without that mark, and shares it where the browser can", async () => {
    const real = "GCHRG75FPZY4U7SJABNFAY5G2GHD3ECH7MIN7BZJXKLNPMR3BOES7GZA";
    const share = vi.fn(async () => {});
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { share }));
    renderScreen(<AccountScreen />, { backend: { ...mockBackend(world), mode: "testnet", demo: null }, account: real, locale: "es" });
    await open("go-receive");
    expect(inSheet().getByTestId("receive-qr").getAttribute("aria-label")).toBe("Código QR con la dirección de tu cuenta");
    expect(inSheet().queryByTestId("receive-qr-simulated")).toBeNull();
    await userEvent.click(inSheet().getByTestId("receive-share"));
    expect(share).toHaveBeenCalledWith({ text: real });
    vi.unstubAllGlobals();
  });

  it("shows the whole address to receive, and copies it", async () => {
    const user = userEvent.setup();
    await show("account");
    await user.click(screen.getByTestId("go-receive"));
    await user.click(await screen.findByTestId("receive-address-way"));
    expect(await text("receive-address")).toBe(ME);
    await user.click(inSheet().getByTestId("receive-copy"));
    await waitFor(async () => expect(await text("receive-copy")).toBe("Copiada"));
    expect(await navigator.clipboard.readText()).toBe(ME);
  });

  it("leaves the address selected where the browser does not let it be copied", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValueOnce(new Error("refused"));
    await show("account");
    await user.click(screen.getByTestId("go-receive"));
    await user.click(await screen.findByTestId("receive-address-way"));
    await user.click(await inSheet().findByTestId("receive-copy"));
    await waitFor(() => expect(inSheet().getByRole("status").textContent).toBe("No se pudo copiar. Selecciona la dirección y cópiala."));
    expect(window.getSelection()!.toString()).toBe(ME);
  });
});
