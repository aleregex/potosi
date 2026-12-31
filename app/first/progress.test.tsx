import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MockClient, MockWorld, PotosiError, SCALE, TEST_USDC, TEST_WALLET_BONDS, mockBackend, type Backend, type Operation } from "@/lib/potosi";
import { confirmIt, goOn, renderScreen } from "@/tests/render";
import { AccountScreen } from "./account-screen";
import { BondsScreen } from "./bonds-screen";
import { LoanScreen } from "./loan-screen";
import { MoveScreen } from "./move-screen";
import { PageProgress } from "./progress";

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ usePathname: () => "/account", useRouter: () => router }));

const ME = "visitor-1";
let world: MockWorld;
/** What the app hears from the wallet. */
let tell: (asking: boolean) => void;

beforeEach(() => {
  vi.restoreAllMocks();
  router.push.mockClear();
  router.replace.mockClear();
  window.sessionStorage.clear();
  world = new MockWorld();
  world.faucet(ME, TEST_WALLET_BONDS);
  tell = () => {};
});

/** A small loan, with part of the bonds: only with one does the loan offer to move bonds by hand. */
const owing = () => {
  world.execute(ME, { kind: "deposit", user: ME, amount: 100n * SCALE });
  world.execute(ME, { kind: "mint", user: ME, amount: 10n * SCALE });
};

const sheet = () => screen.getByTestId<HTMLDialogElement>("sheet");
const inSheet = () => within(sheet());
const states = () => within(screen.getByTestId("steps")).getAllByRole("listitem").map(({ dataset }) => dataset.state);

/** The same world, held by a wallet that says when it is asked. */
function withWallet(): Backend {
  const backend = mockBackend(world);
  return {
    ...backend,
    wallet: {
      networkName: "Testnet",
      connect: async () => ME,
      disconnect: async () => {},
      current: () => ME,
      onAsk: (listener) => {
        tell = listener;
        return () => {};
      },
    } as Backend["wallet"],
  };
}

const show = (backend?: Backend, place = <LoanScreen />) =>
  renderScreen(
    <PageProgress>
      {place}
    </PageProgress>,
    { world, backend, account: ME, locale: "es" },
  );

/** Each operation answers when the test says so. */
function held(method: "submit" | "buyBonds") {
  const real = MockClient.prototype[method] as (...args: unknown[]) => Promise<unknown>;
  let settle!: { pass: () => void; fail: (error: Error) => void };
  vi.spyOn(MockClient.prototype, method).mockImplementation(async function (this: MockClient, ...args: unknown[]) {
    await new Promise<void>((pass, fail) => (settle = { pass, fail }));
    return real.apply(this, args);
  } as never);
  return { pass: () => act(async () => settle.pass()), fail: (error: Error) => act(async () => settle.fail(error)) };
}

async function deposit(amount: string) {
  await userEvent.click(await screen.findByTestId("go-adjust"));
  await userEvent.click(await screen.findByTestId("go-deposit"));
  fireEvent.change(await screen.findByTestId("deposit-amount"), { target: { value: amount } });
  await confirmIt("deposit");
}

describe("while an operation is sent", () => {
  it("its own screen takes the place of the form, which cannot be used, and is announced", async () => {
    const chain = held("submit");
    owing();
    show();
    await deposit("400");
    const progress = inSheet().getByTestId("progress");
    expect(progress.dataset.state).toBe("working");
    expect(within(progress).getByRole("status").textContent).toContain("Bloqueando bonos");
    expect(document.activeElement).toBe(progress);
    // Nothing of the form is left to see, to press or to read out.
    for (const id of ["lines", "deposit-submit", "step-back"]) expect(inSheet().getByTestId(id).closest("[hidden]")).not.toBeNull();
    for (const role of ["textbox", "slider"]) expect(inSheet().queryByRole(role)).toBeNull();
    expect(inSheet().getAllByRole("button").map(({ dataset }) => dataset.testid)).toEqual(["sheet-close"]);
    await chain.pass();
    expect((await inSheet().findByTestId("receipt-amount")).textContent).toBe("400\u00a0bonos");
    expect(inSheet().queryByTestId("progress")).toBeNull();
    expect(inSheet().getByTestId("mark").dataset.mark).toBe("done");
  });

  it("says when the wallet is open, and when it has answered", async () => {
    const chain = held("submit");
    owing();
    show(withWallet());
    await deposit("400");
    expect(screen.queryByTestId("progress-ask")).toBeNull();
    act(() => tell(true));
    expect(screen.getByTestId("progress-ask").textContent).toBe("Confirma en tu billetera");
    expect(states()).toEqual(["now", "next"]);
    act(() => tell(false));
    expect(screen.queryByTestId("progress-ask")).toBeNull();
    expect(states()).toEqual(["done", "now"]);
    await chain.pass();
    expect(await screen.findByTestId("receipt-amount")).toBeTruthy();
  });

  it("two signatures are told before the press and while it lasts, with the step of each", async () => {
    world.usdcFaucet(ME, TEST_USDC);
    const desk = held("buyBonds");
    const vault = held("submit");
    show(withWallet(), <BondsScreen />);
    await userEvent.click(await screen.findByTestId("buy-bonds"));
    await goOn("buy");
    expect((await inSheet().findByTestId("two-signatures")).textContent).toBe("Tu billetera te pedirá dos firmas.");
    await userEvent.click(inSheet().getByTestId("buy-submit"));
    expect(inSheet().getByTestId("progress-hint").textContent).toBe("Paso 1 de 2: Comprar los bonos");
    act(() => tell(true));
    expect(within(screen.getByTestId("steps")).getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual(["Paso 1 de 2: Comprar los bonosEsperando tu billetera", "Paso 2 de 2: Bloquear tus bonos como respaldoDespués"]);
    act(() => tell(false));
    await desk.pass();
    await waitFor(() => expect(states()).toEqual(["done", "now"]));
    // The second time the wallet opens is a new one.
    expect(screen.getByTestId("steps").textContent).toContain("Bloquear tus bonos como respaldoEsperando tu billetera");
    await vault.pass();
    expect(await inSheet().findByTestId("receipt-deposited")).toBeTruthy();
  });

  it("nothing is said of two signatures where nobody signs", async () => {
    world.usdcFaucet(ME, TEST_USDC);
    show(undefined, <BondsScreen />);
    await userEvent.click(await screen.findByTestId("buy-bonds"));
    await goOn("buy");
    await inSheet().findByTestId("buy-submit");
    expect(screen.queryByTestId("two-signatures")).toBeNull();
    expect(screen.queryByTestId("one-signature")).toBeNull();
  });
});

describe("when it does not go through", () => {
  it("cancelled in the wallet, the sheet stays, says so calmly, and goes back to the form with the amount", async () => {
    const chain = held("submit");
    owing();
    show(withWallet());
    await deposit("400");
    await chain.fail(new PotosiError("WalletDeclined"));
    expect(sheet().open).toBe(true);
    const problem = inSheet().getByRole("alert");
    expect(problem.textContent).toBe("La cancelaste.No se envió nada.");
    expect(within(problem).getByTestId("mark").dataset.mark).toBe("cancelled");
    await userEvent.click(inSheet().getByTestId("progress-back"));
    expect(inSheet().queryByTestId("progress")).toBeNull();
    const amount = inSheet().getByTestId("deposit-bonds");
    expect([amount.textContent, amount.closest("[hidden]")]).toEqual(["400\u00a0bonos", null]);
    await waitFor(() => expect(document.activeElement).toBe(inSheet().getByTestId("deposit-submit")));
    expect(inSheet().queryByRole("alert")).toBeNull();
    await userEvent.click(inSheet().getByTestId("step-back"));
    expect(inSheet().getByTestId<HTMLInputElement>("deposit-amount").value).toBe("400");
    expect(world.position(ME).collateral).toBe(100n * SCALE);
  });

  it("can be tried again from there, with the same amount", async () => {
    const chain = held("submit");
    owing();
    show(withWallet());
    await deposit("400");
    await chain.fail(new PotosiError("WalletDeclined"));
    await userEvent.click(inSheet().getByTestId("progress-again"));
    expect(inSheet().getByTestId("progress").dataset.state).toBe("working");
    await chain.pass();
    expect((await inSheet().findByTestId("receipt-amount")).textContent).toBe("400\u00a0bonos");
    expect(world.position(ME).collateral).toBe(500n * SCALE);
  });

  it("another failure has its own words and its own mark", async () => {
    const chain = held("submit");
    owing();
    show();
    await deposit("400");
    await chain.fail(new PotosiError("AccountFrozen"));
    const problem = inSheet().getByRole("alert");
    expect(problem.textContent).toBe("No se hizoQuien emite los bonos detuvo esta billetera, así que no puede recibir ni enviar bonos.");
    expect(within(problem).getByTestId("mark").dataset.mark).toBe("failed");
  });

  it("an end that nobody knows is not called a failure", async () => {
    const chain = held("submit");
    owing();
    show();
    await deposit("400");
    await chain.fail(new PotosiError("Unconfirmed"));
    const problem = inSheet().getByRole("alert");
    expect(within(problem).getByTestId("progress-title").textContent).toBe("Aún sin confirmar.");
    expect(problem.textContent).not.toContain("No se hizo");
    expect(within(problem).getByTestId("mark").dataset.mark).toBe("cancelled");
  });

  it("never says that nothing was sent once the first of two steps went through", async () => {
    const submit = MockClient.prototype.submit;
    vi.spyOn(MockClient.prototype, "submit").mockImplementation(async function (this: MockClient, operation: Operation) {
      if (operation.kind === "mint") throw new PotosiError("WalletDeclined");
      return submit.call(this, operation);
    });
    show(withWallet());
    await userEvent.click(await screen.findByTestId("go-get"));
    await confirmIt("get");
    expect((await inSheet().findByRole("alert")).textContent).toBe("La cancelaste.El primer paso ya se hizo. Falta el segundo: intenta de nuevo y sigue desde ahí.");
    expect(world.position(ME).collateral).toBe(TEST_WALLET_BONDS);
  });
});

describe("the test USDC of Home", () => {
  it("has the same screen, and once it comes the page under it counts it", async () => {
    world = new MockWorld();
    let come = () => {};
    const take = MockClient.prototype.takeTestUsdc;
    vi.spyOn(MockClient.prototype, "takeTestUsdc").mockImplementation(async function (this: MockClient, address, amount) {
      await new Promise<void>((pass) => (come = pass));
      return take.call(this, address, amount);
    });
    show(mockBackend(world), <AccountScreen />);
    await userEvent.click(await screen.findByTestId("get-usdc"));
    const dialog = screen.getByTestId<HTMLDialogElement>("progress-dialog");
    expect(dialog.open).toBe(true);
    expect(within(dialog).getByTestId("progress-title").textContent).toBe("Pidiendo 1.000 USDC");
    await act(async () => come());
    await waitFor(() => expect(dialog.open).toBe(false));
    await waitFor(() => expect(screen.getByTestId("held").textContent).toBe("$1.000,00"));
  });
});

describe("an operation of a page", () => {
  const page = () =>
    renderScreen(
      <PageProgress>
        <MoveScreen kind="deposit" />
      </PageProgress>,
      { world, account: ME, locale: "es" },
    );
  const dialog = () => screen.getByTestId<HTMLDialogElement>("progress-dialog");

  it("opens over it, can be put away for one line, and leads to its receipt", async () => {
    const chain = held("submit");
    page();
    await confirmIt("deposit");
    expect(dialog().open).toBe(true);
    await userEvent.click(screen.getByTestId("progress-dialog-close"));
    expect(dialog().open).toBe(false);
    expect(screen.getByTestId("running").textContent).toBe("Operación en camino");
    await userEvent.click(screen.getByTestId("running-show"));
    expect(dialog().open).toBe(true);
    await chain.pass();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/receipt\//)));
    expect(dialog().open).toBe(false);
    expect(screen.queryByTestId("running")).toBeNull();
  });

  it("comes back by itself with what failed", async () => {
    const chain = held("submit");
    page();
    await confirmIt("deposit");
    await userEvent.click(screen.getByTestId("progress-dialog-close"));
    await chain.fail(new PotosiError("NetworkUnavailable"));
    expect(dialog().open).toBe(true);
    expect(within(dialog()).getByRole("alert").textContent).toContain("no se movió nada");
  });
});

describe("what explains a figure", () => {
  it("is in the page, opens with the keyboard's button and closes with Esc", async () => {
    show(undefined, <BondsScreen />);
    const info = await screen.findByTestId<HTMLDetailsElement>("value-info");
    // Its listeners come with the effects of the same render.
    await act(async () => {});
    expect(info.textContent).toContain("Son partes de letras del Tesoro de Estados Unidos.");
    const button = info.querySelector("summary")!;
    expect(button.getAttribute("aria-label")).toBe("Más sobre: Tus bonos valen");
    fireEvent.click(button);
    expect(info.open).toBe(true);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(info.open).toBe(false);
    expect(document.activeElement).toBe(button);
  });
});
