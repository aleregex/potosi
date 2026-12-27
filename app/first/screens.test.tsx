import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Suspense, type ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MockClient, MockWorld, PotosiError, SCALE, TEST_WALLET_BONDS, mockBackend, saveRefusal, tabStore, type ErrorName, type Locale, type Statement } from "@/lib/potosi";
import { renderScreen } from "@/tests/render";
import { AccountScreen, Situation } from "./account-screen";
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
const run = (kind: "deposit" | "mint" | "repay" | "withdraw", dollars: number) => world.execute(ME, { kind, user: ME, amount: BigInt(dollars) * SCALE });
/** The network fails for this kind of operation, until told otherwise. */
const failing = (kind: string, name: ErrorName = "NetworkUnavailable") => {
  const submit = MockClient.prototype.submit;
  return vi.spyOn(MockClient.prototype, "submit").mockImplementation(async function (this: MockClient, operation) {
    if (operation.kind === kind) throw new PotosiError(name);
    return submit.call(this, operation);
  });
};
/** Took 300, gave them back and has the bonds in the wallet. */
const freed = () => {
  take(300);
  run("repay", 300);
  run("withdraw", 1_000);
};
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

  it("shows the certificate as an example, with figures read through the client", async () => {
    show(<EnterScreen />, "es", null);
    expect(await text("example-mark")).toBe("Ejemplo");
    await waitFor(async () => expect(await text("example-value")).toBe("$1.085,00"));
    expect(await text("example-available")).toBe("$976,50");
    expect(screen.queryByTestId("certificate-number")).toBeNull();
  });

  /** The first screen on testnet, with a wallet and a passkey under the test's control. */
  function onTestnet({ connect = async () => ME, create = async () => ME, sponsored = true }: { connect?: () => Promise<string>; create?: () => Promise<string>; sponsored?: boolean } = {}) {
    const passkey = { create: vi.fn(create), signIn: vi.fn(async () => ME), signOut: async () => {}, current: () => null, known: () => false, offered: async () => sponsored };
    const wallet = { networkName: "Futurenet", connect: vi.fn(connect), disconnect: () => {}, current: () => null };
    renderScreen(<EnterScreen />, { backend: { ...mockBackend(world), mode: "testnet", demo: null, passkey, wallet }, account: null, locale: "es" });
    return { passkey, wallet };
  }
  const fails = (name: ErrorName) => async () => {
    throw new PotosiError(name);
  };

  it("offers the visitor's wallet first and the fingerprint second on testnet, and no test wallet", async () => {
    const { passkey, wallet } = onTestnet();
    await screen.findByTestId("enter-wallet");
    expect(screen.getAllByRole("button").map(({ dataset }) => dataset.testid).filter((id) => id?.startsWith("enter-"))).toEqual(["enter-wallet", "enter-passkey"]);
    expect(screen.getByTestId("enter-wallet").className).toContain("bg-ink");
    expect(screen.getByTestId("enter-passkey").className).not.toContain("bg-ink");
    expect(document.body.textContent).not.toContain("billetera de prueba");
    await userEvent.click(screen.getByTestId("enter-passkey"));
    expect(passkey.create).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByTestId("enter-wallet"));
    expect(wallet.connect).toHaveBeenCalledTimes(1);
  });

  it("shows one failure at a time, next to the button that failed", async () => {
    let retried = () => {};
    let tries = 0;
    onTestnet({
      create: fails("SponsorUnavailable"),
      connect: () => {
        tries += 1;
        return tries === 1 ? fails("WalletDeclined")() : new Promise((resolve) => (retried = () => resolve(ME)));
      },
    });
    await userEvent.click(await screen.findByTestId("enter-passkey"));
    expect((await screen.findByRole("alert")).dataset.testid).toBe("enter-passkey-problem");
    await userEvent.click(screen.getByTestId("enter-wallet"));
    await screen.findByTestId("enter-wallet-problem");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByTestId("enter-passkey").textContent).toBe("Entrar con tu huella o tu rostro");
    // A new press clears it before there is an answer.
    await userEvent.click(screen.getByTestId("enter-wallet"));
    expect(screen.queryByRole("alert")).toBeNull();
    await act(async () => retried());
  });

  it("says nothing about an older press once another way in was tried", async () => {
    let refuse = () => {};
    onTestnet({ create: () => new Promise((_, reject) => (refuse = () => reject(new PotosiError("PasskeyCancelled")))), connect: fails("WalletDeclined") });
    await userEvent.click(await screen.findByTestId("enter-passkey"));
    await userEvent.click(screen.getByTestId("enter-wallet"));
    await screen.findByTestId("enter-wallet-problem");
    await act(async () => refuse());
    expect(screen.getAllByRole("alert").map(({ dataset }) => dataset.testid)).toEqual(["enter-wallet-problem"]);
  });

  it("names the network the site uses when the wallet is on another", async () => {
    onTestnet({ connect: fails("WalletWrongNetwork") });
    await userEvent.click(await screen.findByTestId("enter-wallet"));
    const problem = (await screen.findByTestId("enter-wallet-problem")).textContent;
    expect(problem).toContain("usa la red Futurenet");
    expect(problem).toContain("en la configuración de tu billetera");
  });

  it("offers the fingerprint to whoever has no wallet, where it is switched on", async () => {
    onTestnet({ connect: fails("WalletMissing") });
    await userEvent.click(await screen.findByTestId("enter-wallet"));
    expect((await screen.findByTestId("enter-wallet-problem")).textContent).toContain("entra sin billetera, con tu huella");
  });

  it("withdraws the fingerprint where the site has no sponsor, and does not offer it in a message", async () => {
    onTestnet({ connect: fails("WalletMissing"), sponsored: false });
    await waitFor(() => expect(screen.getByTestId("enter-passkey").getAttribute("aria-disabled")).toBe("true"));
    expect(await text("enter-note")).toContain("no está encendido el servicio");
    await userEvent.click(screen.getByTestId("enter-wallet"));
    expect((await screen.findByTestId("enter-wallet-problem")).textContent).not.toContain("huella");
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
    await waitFor(() => expect(screen.getByTestId("operations").textContent).toContain("Recibiste bonos de prueba"));
    expect(screen.getAllByTestId("operation").map((row) => row.dataset.kind)).toEqual(["faucet"]);
    expect(screen.queryByTestId("go-give-back")).toBeNull();
  });

  it("lists the operations, newest first, and offers to give back", async () => {
    take(300);
    show(<AccountScreen />, "en");
    expect(await text("available")).toBe("$676.50");
    await waitFor(() => expect(screen.getAllByTestId("operation").map((row) => row.dataset.kind)).toEqual(["mint", "deposit", "faucet"]));
    expect(screen.getByTestId("go-give-back")).toBeTruthy();
    expect(screen.queryByTestId("go-free")).toBeNull();
  });

  it("counts the bonds and what they allow the same when they are back in the wallet", async () => {
    freed();
    show(<AccountScreen />);
    expect(await text("value")).toBe("$1.085,00");
    expect(await text("available")).toBe("$976,50");
    await waitFor(() => expect(screen.getAllByTestId("operation")[0].textContent).toContain("Liberaste bonos"));
    expect(screen.queryByTestId("go-free")).toBeNull();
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

describe("where the bonds come from", () => {
  const FAUCET = {
    es: "Son bonos de prueba. En la red real serían los que tienes en tu billetera.",
    en: "These are test bonds. On the real network they would be the ones in your wallet.",
  };
  const ONE_STEP = {
    es: "No hay un paso aparte para depositar: al confirmar, tus bonos se guardan y recibes los dólares.",
    en: "There is no separate deposit step: when you confirm, your bonds are set aside and you get the dollars.",
  };
  const WALLET_NOTE = {
    es: "Entras con los bonos que tenga tu billetera.",
    en: "You come in with the bonds your wallet holds.",
  };
  /** The same world, presented as a network. */
  const on = (ui: ReactElement, mode: "testnet" | "mainnet", locale: Locale, account: string | null = ME) => {
    const wallet = { networkName: "Testnet", connect: async () => ME, disconnect: () => {}, current: () => null };
    return renderScreen(ui, { backend: { ...mockBackend(world), mode, demo: null, wallet }, account, locale });
  };

  it.each(["es", "en"] as const)("says in %s that the bonds are test ones, in the simulation and on testnet", async (locale) => {
    const simulated = show(<AccountScreen />, locale);
    expect(await text("bonds-from")).toBe(FAUCET[locale]);
    simulated.unmount();
    on(<AccountScreen />, "testnet", locale);
    expect(await text("bonds-from")).toBe(FAUCET[locale]);
  });

  it.each(["es", "en"] as const)("says nothing in %s about test bonds on a network without a faucet", async (locale) => {
    const account = on(<AccountScreen />, "mainnet", locale);
    await screen.findByTestId("certificate");
    expect(screen.queryByTestId("bonds-from")).toBeNull();
    account.unmount();
    on(<EnterScreen />, "mainnet", locale, null);
    await screen.findByTestId("enter-wallet");
    expect(screen.getByText(WALLET_NOTE[locale])).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/de prueba para|test bonds/);
  });

  it.each(["es", "en"] as const)("says in %s on the first screen whose bonds it means", async (locale) => {
    on(<EnterScreen />, "testnet", locale, null);
    await screen.findByTestId("enter-wallet");
    expect(screen.getByText(WALLET_NOTE[locale])).toBeTruthy();
  });

  it.each(["es", "en"] as const)("says in %s before confirming that there is no separate deposit", async (locale) => {
    show(<GetScreen />, locale);
    expect(await text("get-one-step")).toBe(ONE_STEP[locale]);
  });
});

describe("screen 1, without bonds", () => {
  const NEW = "visitor-2";
  const COPY = {
    es: {
      title: "Primero necesitas bonos.",
      none: "Ahora no tienes bonos en tu cuenta, así que no hay dólares para sacar.",
      test: "En la red real comprarías bonos con dólares. Aquí puedes recibir unos de prueba.",
      buy: "Los bonos se compran con dólares, a quien los emite o en un mercado, y después aparecen aquí.",
      submit: "Recibir 1.000 bonos de prueba",
      working: "Trabajando",
      retry: "Intentar de nuevo",
      failed: "La red de prueba no respondió a tiempo y no se movió nada.",
      received: "Recibiste bonos de prueba",
      zero: "$0,00",
      value: "$1.085,00",
    },
    en: {
      title: "First you need bonds.",
      none: "There are no bonds in your account right now, so there are no dollars to take.",
      test: "On the real network you would buy bonds with dollars. Here you can get test ones.",
      buy: "Bonds are bought with dollars, from whoever issues them or on a market, and then they appear here.",
      submit: "Get 1,000 test bonds",
      working: "Working",
      retry: "Try again",
      failed: "The test network did not answer in time and nothing moved.",
      received: "You received test bonds",
      zero: "$0.00",
      value: "$1,085.00",
    },
  };
  const title = () => screen.getByRole("heading", { level: 1 }).textContent;
  const LOCALES = ["es", "en"] as const;

  it.each(LOCALES)("says in %s where bonds come from, and shows the certificate at zero with one button", async (locale) => {
    const t = COPY[locale];
    show(<AccountScreen />, locale, NEW);
    expect(await text("get-bonds")).toBe(t.submit);
    expect(title()).toBe(t.title);
    expect(await text("situation")).toBe(t.none);
    expect(await text("where-bonds-come-from")).toBe(t.test);
    expect(await text("value")).toBe(t.zero);
    for (const id of ["go-get", "go-give-back", "earned-today", "available-document", "operations", "bonds-from"]) expect(screen.queryByTestId(id)).toBeNull();
  });

  it.each(LOCALES)("offers no test bonds in %s on a network without a faucet", async (locale) => {
    const t = COPY[locale];
    renderScreen(<AccountScreen />, { backend: { ...mockBackend(world), mode: "mainnet", demo: null }, account: NEW, locale });
    expect(await text("where-bonds-come-from")).toBe(t.buy);
    expect(title()).toBe(t.title);
    expect(screen.queryByTestId("get-bonds")).toBeNull();
    expect(screen.getByRole("main").querySelector("a, button")).toBeNull();
    expect(screen.getByRole("main").textContent).not.toMatch(/prueba|test/i);
  });

  it.each(LOCALES)("works, fails in one sentence and gets there on the second try, in %s", async (locale) => {
    const t = COPY[locale];
    const mock = mockBackend(world);
    let settle: { pass: () => void; fail: (error: Error) => void };
    const takeTestBonds = vi.fn(async (account: string, amount: bigint) => {
      await new Promise<void>((pass, fail) => (settle = { pass, fail }));
      return mock.takeTestBonds(account, amount);
    });
    renderScreen(<AccountScreen />, { backend: { ...mock, mode: "testnet", demo: null, takeTestBonds }, account: NEW, locale });
    const button = await screen.findByTestId("get-bonds");
    await userEvent.click(button);
    expect(button.textContent).toBe(t.working);
    await userEvent.click(button);
    expect(takeTestBonds.mock.calls).toEqual([[NEW, TEST_WALLET_BONDS]]);

    await act(async () => settle.fail(new PotosiError("NetworkUnavailable")));
    expect(screen.getAllByRole("alert").map(({ textContent }) => textContent)).toEqual([t.failed]);
    expect(button.textContent).toBe(t.retry);
    expect(await text("value")).toBe(t.zero);

    await userEvent.click(button);
    expect(screen.queryByRole("alert")).toBeNull();
    await act(async () => settle.pass());
    await screen.findByTestId("go-get");
    expect(await text("value")).toBe(t.value);
    expect(screen.queryByTestId("get-bonds")).toBeNull();
    await waitFor(() => expect(screen.getAllByTestId("operation").map(({ textContent }) => textContent)).toEqual([expect.stringContaining(t.received)]));
    expect(router.push).not.toHaveBeenCalled();
  });

  it("enters the simulation with nothing", async () => {
    const fresh = new MockWorld();
    const backend = mockBackend(fresh);
    const enter = vi.fn(backend.enter);
    renderScreen(<EnterScreen />, { backend: { ...backend, enter }, account: null, locale: "es" });
    expect((await screen.findByTestId("enter-test")).closest("main")!.textContent).toContain("Se crea sola y empieza sin bonos.");
    await waitFor(() => expect(screen.getByTestId("enter-test").getAttribute("aria-disabled")).toBeNull());
    await userEvent.click(screen.getByTestId("enter-test"));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/account"));
    expect(fresh.balances(await enter.mock.results[0].value)).toEqual({ bond: 0n, ptsi: 0n });
  });
});

describe("screen 1, what the account says it has", () => {
  const dollars = (amount: string) => BigInt(amount.replace(".", "")) * (SCALE / 100n);
  const account: Statement = {
    bonds: 1_000n * SCALE,
    value: dollars("1084.90"),
    kept: 0n,
    keptValue: 0n,
    earnedToday: 0n,
    limit: dollars("976.40"),
    owed: 0n,
    available: dollars("976.40"),
    usedShare: 0,
    returnable: 0n,
  };
  const owing = { owed: dollars("300.00"), available: dollars("676.40") };
  const full = { owed: dollars("976.40"), available: 0n };
  const stopped = { limit: 0n, available: 0n };

  it.each<[string, Partial<Statement>, string, string]>([
    [
      "nothing taken",
      {},
      "Tienes $1.084,90 en bonos y no debes nada. Si quieres dólares, puedes sacar hasta $976,40 sin vender tus bonos.",
      "You have $1,084.90 in bonds and owe nothing. If you want dollars, you can take up to $976.40 without selling your bonds.",
    ],
    [
      "something owed",
      owing,
      "Tienes $1.084,90 en bonos y debes $300,00 de los dólares que sacaste. Te quedan $676,40 por sacar. Cuando devuelvas los $300,00, tus bonos quedan libres.",
      "You have $1,084.90 in bonds and you owe $300.00 of the dollars you took. You can still take $676.40. When you give the $300.00 back, your bonds are free.",
    ],
    [
      "everything taken",
      full,
      "Tienes $1.084,90 en bonos y debes $976,40 de los dólares que sacaste. No te queda nada por sacar. Cuando devuelvas los $976,40, tus bonos quedan libres.",
      "You have $1,084.90 in bonds and you owe $976.40 of the dollars you took. There is nothing left to take. When you give the $976.40 back, your bonds are free.",
    ],
    [
      "nothing can be taken",
      stopped,
      "Tienes $1.084,90 en bonos y no debes nada. Ahora no puedes sacar dólares.",
      "You have $1,084.90 in bonds and you owe nothing. You cannot take dollars right now.",
    ],
    [
      "owed while nothing can be taken",
      { ...stopped, owed: dollars("300.00") },
      "Tienes $1.084,90 en bonos y debes $300,00 de los dólares que sacaste. Ahora no puedes sacar más.",
      "You have $1,084.90 in bonds and you owe $300.00 of the dollars you took. You cannot take more right now.",
    ],
    [
      "no bonds",
      { ...stopped, bonds: 0n, value: 0n },
      "Ahora no tienes bonos en tu cuenta, así que no hay dólares para sacar.",
      "There are no bonds in your account right now, so there are no dollars to take.",
    ],
  ])("%s", async (_, changes, es, en) => {
    for (const [locale, sentence] of [["es", es], ["en", en]] as const) {
      const screenShown = show(<Situation statement={{ ...account, ...changes }} />, locale);
      expect(await text("situation")).toBe(sentence);
      screenShown.unmount();
    }
  });

  it("is under the headline, with the figures of the account on the screen", async () => {
    take(300);
    show(<AccountScreen />);
    expect((await screen.findByTestId("situation")).previousElementSibling?.tagName).toBe("H1");
    expect(await text("situation")).toContain("debes $300,00 de los dólares que sacaste. Te quedan $676,50 por sacar.");
    expect(await text("used")).toBe("Sacado $300,00");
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
    expect(world.position(ME)).toMatchObject({ debt: 0n, collateral: 0n });
    expect(world.balances(ME)).toMatchObject({ bond: TEST_WALLET_BONDS, ptsi: 0n });
  });

  it("works through both steps under one press", async () => {
    take(300);
    let release = () => {};
    const submit = MockClient.prototype.submit;
    const spy = vi.spyOn(MockClient.prototype, "submit").mockImplementation(async function (this: MockClient, operation) {
      if (operation.kind === "withdraw") await new Promise<void>((resolve) => (release = resolve));
      return submit.call(this, operation);
    });
    show(<GiveBackScreen />);
    const button = await screen.findByTestId("give-back-submit");
    await userEvent.click(button);
    await waitFor(() => expect(spy.mock.calls.map(([{ kind }]) => kind)).toEqual(["repay", "withdraw"]));
    await waitFor(async () => expect(await text("give-back-owed")).toContain("$0,00"));
    // The dollars are back and the bonds are not: it is still at it, and nobody left the screen.
    expect(button.textContent).toBe("Trabajando");
    expect(router.push).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
    release();
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/free"));
    expect(world.balances(ME).bond).toBe(TEST_WALLET_BONDS);
  });

  it("goes on when only the second step fails, and does not repeat the first", async () => {
    take(300);
    failing("withdraw");
    show(<GiveBackScreen />);
    await userEvent.click(await screen.findByTestId("give-back-submit"));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/free"));
    expect(world.position(ME)).toMatchObject({ debt: 0n, collateral: TEST_WALLET_BONDS });
  });

  it("stays with the debt when the first step fails", async () => {
    take(300);
    failing("repay");
    show(<GiveBackScreen />);
    await userEvent.click(await screen.findByTestId("give-back-submit"));
    expect((await screen.findByTestId("give-back-submit-problem")).textContent).toContain("no se movió nada");
    expect(router.push).not.toHaveBeenCalled();
    expect(world.position(ME)).toMatchObject({ debt: 300n * SCALE, collateral: TEST_WALLET_BONDS });
  });

  it("gives back a part, keeps the bonds and returns to the account", async () => {
    take(300);
    show(<GiveBackScreen />);
    await userEvent.click(await screen.findByTestId("give-back-part"));
    fireEvent.change(screen.getByTestId("give-back-amount"), { target: { value: "100,50" } });
    expect(await text("give-back-submit")).toBe("Devolver 100,50");
    await userEvent.click(screen.getByTestId("give-back-submit"));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/account"));
    expect(world.position(ME)).toMatchObject({ debt: 1_995_000_000n, collateral: TEST_WALLET_BONDS });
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
    freed();
    const before = world.balances(ME).ptsi;
    show(<FreeScreen />);
    expect(await text("trap")).toBe("Con 1.085 en bonos se puede usar hasta 976. Prueba pedir 1.074 y mira qué pasa.");
    await userEvent.click(screen.getByTestId("ask-too-much"));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/refused"));
    expect(world.balances(ME)).toMatchObject({ ptsi: before, bond: TEST_WALLET_BONDS });
    expect(world.position(ME)).toMatchObject({ debt: 0n, collateral: 0n });
  });

  it("does not call a request refused when the vault would have allowed it", async () => {
    freed();
    vi.spyOn(MockClient.prototype, "simulate").mockResolvedValue({} as never);
    show(<FreeScreen />);
    await userEvent.click(await screen.findByTestId("ask-too-much"));
    expect(await screen.findByTestId("ask-too-much-problem")).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
  });

  it("states the refused request and the operations that happened", async () => {
    freed();
    saveRefusal(tabStore(), ME, { asked: 1_074n * SCALE, limit: 9_765_000_000n, received: 0n, code: 4 });
    show(<RefusedScreen />);
    expect(await text("refused-asked")).toBe("$1.074,00");
    expect(await text("refused-limit")).toBe("$976,50");
    expect(await text("refused-received")).toBe("$0,00");
    expect(await text("stamp")).toBe("Rechazado");
    expect(await text("more-attacks")).toBe("Ver 4 ataques más");
    await waitFor(() => expect(screen.getAllByTestId("operation").map((row) => row.dataset.kind)).toEqual(["deposit", "mint", "repay", "withdraw"]));
    expect(await text("path-operations")).toContain("Ver las 4 operaciones simuladas");
  });

  it("claims no request that was not made", async () => {
    freed();
    window.history.replaceState(null, "", "/refused?skip");
    show(<RefusedScreen />);
    await screen.findByTestId("more-attacks");
    expect(screen.queryByTestId("request")).toBeNull();
    expect(document.body.textContent).not.toContain("Pediste");
  });

  it("does not call the bonds free while they are kept, and frees them on request", async () => {
    take(300);
    run("repay", 300);
    const network = failing("withdraw");
    show(<FreeScreen />);
    expect(await text("release")).toBe("Liberar mis bonos");
    const title = () => screen.getByRole("heading", { level: 1 }).textContent;
    expect(title()).toBe("Ya no debes nada. Tus bonos siguen guardados.");
    expect(screen.queryByTestId("ask-too-much")).toBeNull();
    expect(screen.queryByTestId("skip")).toBeNull();
    await userEvent.click(screen.getByTestId("release"));
    expect(await screen.findByTestId("release-problem")).toBeTruthy();
    expect(title()).toBe("Ya no debes nada. Tus bonos siguen guardados.");
    network.mockRestore();
    await userEvent.click(screen.getByTestId("release"));
    await screen.findByTestId("ask-too-much");
    expect(title()).toBe("Tus bonos quedaron libres.");
    expect(await text("free-bonds")).toContain("$1.085,00");
    expect(world.balances(ME).bond).toBe(TEST_WALLET_BONDS);
  });

  it("offers to free the bonds when the attempt could not take them out again", async () => {
    freed();
    failing("withdraw");
    show(<FreeScreen />);
    await userEvent.click(await screen.findByTestId("ask-too-much"));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/refused"));
    expect(world.position(ME).collateral).toBe(TEST_WALLET_BONDS);
  });

  it("shows the way to free kept bonds on the account and on the last screen", async () => {
    take(300);
    run("repay", 300);
    const account = show(<AccountScreen />);
    expect((await screen.findByTestId("go-free")).getAttribute("href")).toBe("/free");
    account.unmount();
    show(<RefusedScreen />);
    expect((await screen.findByTestId("go-free")).getAttribute("href")).toBe("/free");
  });

  it("has nothing to say to whoever did nothing yet", async () => {
    show(<FreeScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/account"));
  });

  it("goes back to the account while something is owed", async () => {
    take(300);
    show(<FreeScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/account"));
  });
});
