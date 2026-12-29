import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MockClient, MockWorld, PotosiError, SCALE, TEST_WALLET_BONDS, formatMoney, saleOf, type Operation } from "@/lib/potosi";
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
const IN_MORE = ["go-deposit", "go-withdraw", "go-yield"];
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
    await userEvent.click(await inSheet().findByTestId("buy-submit"));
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
    expect(sheet().open).toBe(false);
    expect(await text("why-not")).toBe("Ahora no se puede vender: no hay un precio al día.");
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
    expect(growth.dataset).toMatchObject({ of: "yours", stretch: "month" });
    await open("growth-all");
    expect(await text("growth-gained")).toBe(`+${(await text("earned-since"))!.replace(/^\+| ganados$/g, "")}`);
    await open("growth-ahead");
    expect(screen.getByTestId("growth").dataset.of).toBe("projection");
    expect(await text("growth-caption")).toBe("Proyección al ritmo de hoy, no garantizada");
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

  it("says why an action cannot be done, and does not open it", async () => {
    await show();
    const button = screen.getByTestId("go-give-back");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(document.getElementById(button.getAttribute("aria-describedby")!)!.textContent).toBe("No debes nada.");
    await userEvent.click(button);
    expect(await text("why-not")).toBe("No debes nada.");
    expect(sheet().open).toBe(false);
  });
});
