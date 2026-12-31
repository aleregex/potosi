import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Suspense, type ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MockClient, MockWorld, PotosiError, SCALE, TEST_WALLET_BONDS, heldByDebt, limitUse, mockBackend, saveRefusal, tabStore, type AccountAction, type ErrorName, type Locale, type PollarAccess } from "@/lib/potosi";
import { accountsNamed } from "@/lib/tester-issue";
import { renderScreen } from "@/tests/render";
import { AccountScreen } from "./account-screen";
import { BondsScreen } from "./bonds-screen";
import { DollarsScreen } from "./dollars-screen";
import { EnterScreen } from "./enter-screen";
import { MoveScreen } from "./move-screen";
import { FreeScreen } from "./free-screen";
import { GetScreen } from "./get-screen";
import { GiveBackScreen } from "./give-back-screen";
import { LoginScreen } from "./login-screen";
import { ReceiptScreen } from "./receipt-screen";
import { RefusedScreen } from "./refused-screen";
import { YieldScreen } from "./yield-screen";

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => router }));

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
  it("shows the rate and that the dollars cost nothing, and leads to the ways in", async () => {
    show(<EnterScreen />, "es", null);
    await waitFor(async () => expect(await text("enter-rate")).toBe("Rinden 2,92% al año"));
    expect(await text("question-cost")).toContain("no tiene interés ni comisión");
    expect(await text("enter-note")).toContain("Nada de esto es dinero real");
    expect(screen.getByTestId("enter-start").getAttribute("href")).toBe("/login");
  });

  it("offers only the ways in that work", async () => {
    show(<LoginScreen />, "es", null);
    for (const id of ["enter-passkey", "enter-wallet"]) expect(screen.getByTestId(id).getAttribute("aria-disabled")).toBe("true");
    expect(await text("enter-why")).toContain("solo funciona la cuenta de prueba");
    expect(await text("enter-note")).toContain("Nada de esto es dinero real");
    await waitFor(() => expect(screen.getByTestId("enter-test").getAttribute("aria-disabled")).toBeNull());
    await userEvent.click(screen.getByTestId("enter-test"));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/account"));
  });

  it("has no example of an account, and the seal with the saying is beside the story of the name", async () => {
    show(<EnterScreen />, "es", null);
    const story = within(await screen.findByTestId("the-name"));
    expect(story.getByTestId("coin").textContent).toBe("Potosí · Vale un Potosí · ");
    expect(screen.getAllByTestId("coin")).toHaveLength(1);
    for (const id of ["example", "certificate"]) expect(screen.queryByTestId(id)).toBeNull();
  });

  it("answers three questions whole, a short sentence or two first, with nothing behind a tap", async () => {
    show(<EnterScreen />, "es", null);
    const read = async (id: string) => {
      const answer = await screen.findByTestId(`question-${id}`);
      expect(answer.querySelector("details, summary, button")).toBeNull();
      const said = answer.querySelector(":scope > p")!.textContent!;
      expect(said.replace("EE. UU.", "EEUU").match(/\.(\s|$)/g)!.length).toBeLessThanOrEqual(2);
      const also = within(answer).getAllByRole("listitem").map(({ textContent }) => textContent!);
      for (const one of [said, ...also]) expect(one.length).toBeLessThan(150);
      return { said, also: also.join(" ") };
    };
    const [gains, cost, risk] = [await read("yield"), await read("cost"), await read("risk")];
    expect(gains.said).toContain("letras del Tesoro");
    expect(gains.also).toContain("lo paga el Tesoro, no Potosí, y Potosí no se queda con nada");
    expect(cost.said).toContain("devuelves lo mismo que sacaste");
    expect(cost.also).toContain("si le vendes bonos (0,2%) o si le cambias dólares por bonos (0,1%)");
    for (const also of ["No te los presta otra persona", "La red cobra aparte"]) expect(cost.also).toContain(also);
    expect(risk.said).toContain("tu deuda pasa del 92% de lo que valen, cualquiera puede reportarlo y, un día entero después");
    for (const also of ["puede seguir contando aunque tu préstamo se recupere", "Desde que debes más del 80%", "No pierdes valor", "no envía avisos", "puede congelarlos", "puede fallar o empezar de cero"]) expect(risk.also).toContain(also);
    expect(screen.getByTestId("questions").closest("details")).toBeNull();
  });

  it.each([
    ["mock", "es", "Simulación, sin dinero real"],
    ["mock", "en", "Simulation, no real money"],
    ["testnet", "es", "Demo con dinero de prueba"],
    ["testnet", "en", "Demo with test money"],
  ] as const)("is marked as %s in %s, and so is every screen behind it", async (mode, locale, mark) => {
    const backend = { ...mockBackend(world), mode, ...(mode === "testnet" ? { demo: null } : {}) };
    for (const [ui, account] of [[<EnterScreen key="enter" />, null], [<BondsScreen key="bonds" />, ME], [<GetScreen key="get" />, ME], [<GiveBackScreen key="back" />, ME]] as const) {
      const shown = renderScreen(ui, { backend, account, locale });
      expect(await text("test-mark")).toBe(mark);
      shown.unmount();
    }
  });

  it("is not marked as test money where the money would be real", async () => {
    renderScreen(<AccountScreen />, { backend: { ...mockBackend(world), mode: "mainnet", demo: null }, account: ME, locale: "es" });
    await screen.findByTestId("rows");
    expect(screen.queryByTestId("test-mark")).toBeNull();
  });

  it("has one button, and no way in of its own", async () => {
    show(<EnterScreen />, "es", null);
    const main = within(await screen.findByRole("main"));
    expect([...main.queryAllByRole("button", { hidden: true }), ...main.getAllByRole("link", { hidden: true })].filter(({ className }) => className.includes("bg-ink"))).toEqual([screen.getByTestId("enter-start")]);
    expect(screen.getByTestId("enter-start").textContent).toBe("Empezar");
    expect(screen.getByTestId("enter-proof").getAttribute("href")).toBe("/proof");
    for (const id of ["enter-test", "enter-own", "enter-wallet", "enter-passkey", "enter-google"]) expect(screen.queryByTestId(id)).toBeNull();
  });

  it("has one main way in where there is no key of Pollar's, and the others behind one quiet line", async () => {
    show(<LoginScreen />, "es", null);
    const main = within(await screen.findByRole("main"));
    expect(main.getAllByRole("button", { hidden: true }).filter(({ className }) => className.includes("bg-ink"))).toEqual([screen.getByTestId("enter-test")]);
    const own = screen.getByTestId<HTMLDetailsElement>("enter-own");
    expect(own.open).toBe(false);
    for (const id of ["enter-wallet", "enter-passkey"]) expect(own.contains(screen.getByTestId(id))).toBe(true);
  });

  it("leads whoever already has an account back to it", async () => {
    show(<EnterScreen />);
    expect((await screen.findByTestId("enter-resume")).getAttribute("href")).toBe("/account");
    expect(screen.queryByTestId("enter-start")).toBeNull();
  });

  it("takes whoever is inside from the ways in to the account", async () => {
    show(<LoginScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/account"));
  });

  /** The ways in on testnet, with a wallet and a passkey under the test's control. */
  function onTestnet({ connect = async () => ME, create = async () => ME, sponsored = true }: { connect?: () => Promise<string>; create?: () => Promise<string>; sponsored?: boolean } = {}) {
    const passkey = { create: vi.fn(create), signIn: vi.fn(async () => ME), signOut: async () => {}, current: () => null, known: () => false, offered: async () => sponsored };
    const wallet = { networkName: "Futurenet", connect: vi.fn(connect), disconnect: () => {}, current: () => null };
    renderScreen(<LoginScreen />, { backend: { ...mockBackend(world), mode: "testnet", demo: null, passkey, wallet }, account: null, locale: "es" });
    return { passkey, wallet };
  }
  const fails = (name: ErrorName) => async () => {
    throw new PotosiError(name);
  };

  it("offers the test account first on testnet, then the visitor's wallet and the fingerprint", async () => {
    const { passkey, wallet } = onTestnet();
    await screen.findByTestId("enter-wallet");
    expect(screen.getAllByRole("button").map(({ dataset }) => dataset.testid).filter((id) => id?.startsWith("enter-"))).toEqual(["enter-test", "enter-wallet", "enter-passkey"]);
    expect(screen.getByTestId("enter-test").className).toContain("bg-ink");
    for (const id of ["enter-wallet", "enter-passkey"]) expect(screen.getByTestId(id).className).not.toContain("bg-ink");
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
    expect(await text("enter-why")).toContain("no está encendido el servicio");
    await userEvent.click(screen.getByTestId("enter-wallet"));
    expect((await screen.findByTestId("enter-wallet-problem")).textContent).not.toContain("huella");
  });
});

describe("screen 1, account", () => {
  /** The one solid button of the account. */
  const go = () => [...screen.getByRole("main").querySelectorAll<HTMLElement>("a, button")].filter(({ className }) => className.includes("bg-ink")).map(({ dataset }) => dataset.testid);

  it("states the account before anything is taken", async () => {
    show(<AccountScreen />);
    expect(await text("value")).toBe("$1.085,00");
    expect(await text("row-bonds-figure")).toBe("1.000 bonos");
    expect(await text("row-dollars-figure")).toBe("$0,00");
    expect(await text("row-dollars-text")).toBe("Puedes sacar hasta $976,50.");
    expect(await text("row-dollars-offer")).toBe("Dólares sin vender tus bonos");
    expect(await text("row-dollars-about")).toContain("90%");
    // Nothing deposited and nothing owed: there is no limit in use to speak of.
    expect(screen.queryByTestId("limit")).toBeNull();
    await waitFor(() => expect(screen.getByTestId("operations").textContent).toContain("Recibiste bonos de prueba"));
    expect(screen.getAllByTestId("operation").map((row) => row.dataset.kind)).toEqual(["faucet"]);
    expect(go()).toEqual(["main-buy"]);
    expect(await text("main-get")).toBe("Sacar dólares");
  });

  it("lists the operations, newest first, and offers to give back", async () => {
    take(300);
    show(<AccountScreen />, "en");
    expect(await text("row-dollars-figure")).toBe("$300.00");
    expect([await text("owed"), await text("available")]).toEqual(["$300.00", "$676.50"]);
    expect(await text("limit-share")).toBe("You are using 31% of your limit");
    await waitFor(() => expect(screen.getAllByTestId("operation").map((row) => row.dataset.kind)).toEqual(["mint", "deposit", "faucet"]));
    expect(go()).toEqual(["main-buy"]);
    expect(screen.getByTestId("go-give-back").getAttribute("aria-disabled")).toBeNull();
    expect(await text("loan-terms")).toBe("No interest and no due date.");
    cleanup();
    // What a day, a month and a year bring is told where the yield is explained.
    show(<YieldScreen />, "en");
    expect([await text("yield-day"), await text("yield-month"), await text("yield-year")]).toEqual(["+$0.0868", "+$2.64", "+$31.68"]);
  });

  it("counts the bonds and what they allow the same when they are back in the wallet", async () => {
    freed();
    show(<AccountScreen />);
    expect(await text("value")).toBe("$1.085,00");
    expect(await text("row-dollars-text")).toContain("$976,50");
    await waitFor(() => expect(screen.getAllByTestId("operation")[0].textContent).toContain("Retiraste bonos"));
    expect(go()).toEqual(["main-buy"]);
  });

  it("says that nothing can be taken when the price is too old", async () => {
    world.advance(5 * 24 * 3_600);
    run("deposit", 1_000);
    vi.spyOn(MockClient.prototype, "price").mockImplementation(async function (this: MockClient) {
      return { ...this.world.price(), mintPrice: null, mintPriceError: "StalePrice" as const, maxLtvBps: 0 };
    });
    show(<AccountScreen />);
    expect(await text("not-now")).toContain("no se pueden sacar dólares");
    expect(await text("row-dollars-text")).toBe("Ahora no se pueden sacar.");
    fireEvent.click(screen.getByTestId("go-get"));
    expect(await text("first-text")).toBe("Ahora no se pueden sacar dólares.");
    expect(screen.getByTestId("get-submit").getAttribute("aria-disabled")).toBe("true");
  });

  it("sends whoever has no account to the start", async () => {
    show(<AccountScreen />, "es", null);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
  });

  it("says what the bonds earn: at what rate, what a day brings at first, and then today's and the whole", async () => {
    const first = show(<AccountScreen />);
    expect(await text("growth-caption")).toBe("Cada día, esperado");
    expect(await text("growth-gained")).toBe("+$0,0868");
    expect(await text("yearly-rate")).toBe("2,92% anual");
    expect(screen.queryByTestId("earned-since")).toBeNull();
    first.unmount();
    world.advance(3 * 24 * 3_600);
    show(<AccountScreen />);
    expect(await text("growth-caption")).toBe("Hoy, hasta ahora");
    expect(await text("growth-gained")).toMatch(/^\+\$0,\d{4}$/);
    expect(await text("yearly-rate")).toBe("2,92% anual");
    // The official value was reported anew meanwhile: what was earned is what the value went up.
    expect(await text("value")).toBe("$1.085,37");
    expect(await text("earned-since")).toBe("+$0,37 ganados");
  });

  it("never claims more for today than since the bonds arrived", async () => {
    world.advance(12 * 3_600);
    world.faucet("late", TEST_WALLET_BONDS);
    show(<AccountScreen />, "es", "late");
    // It came this moment: nothing was earned, neither today nor since then.
    expect(await text("growth-caption")).toBe("Cada día, esperado");
    expect(screen.queryByTestId("earned-since")).toBeNull();
    cleanup();
    world.advance(6 * 3_600);
    show(<AccountScreen />, "es", "late");
    expect(await text("growth-caption")).toBe("Hoy, hasta ahora");
    // A quarter of a day at 0,0868 a day, and not the three quarters that went by.
    expect(await text("growth-gained")).toBe("+$0,0217");
  });
});

describe("where the bonds come from", () => {
  const FAUCET = {
    es: "Son bonos de prueba.",
    en: "These are test bonds.",
  };
  const ONE_STEP = {
    es: "También se guardan los 1.000 bonos de tu billetera.",
    en: "The 1,000 bonds in your wallet are deposited too.",
  };
  const ALREADY = {
    es: "Los devuelves cuando quieras, todo o una parte.",
    en: "You give them back whenever you want, all or part.",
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
    on(<LoginScreen />, "mainnet", locale, null);
    await screen.findByTestId("enter-wallet");
    expect(screen.getByText(WALLET_NOTE[locale])).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/de prueba para|test bonds/);
  });

  it.each(["es", "en"] as const)("says in %s where one enters whose bonds it means", async (locale) => {
    on(<LoginScreen />, "testnet", locale, null);
    await screen.findByTestId("enter-wallet");
    expect(screen.getByText(WALLET_NOTE[locale])).toBeTruthy();
  });

  it.each(["es", "en"] as const)("says in %s before confirming whether bonds are deposited too", async (locale) => {
    const first = show(<GetScreen />, locale);
    expect(await text("get-one-step")).toBe(ONE_STEP[locale]);
    first.unmount();
    run("deposit", 1_000);
    show(<GetScreen />, locale);
    expect(await text("get-one-step")).toBe(ALREADY[locale]);
  });
});

describe("screen 1, without bonds", () => {
  const NEW = "visitor-2";
  const COPY = {
    es: {
      title: "Tus bonos valen",
      none: "Todavía no tienes bonos. Cuando los tengas, rinden 2,92% al año.",
      row: "Todavía no puedes sacar: primero compra bonos.",
      off: { "go-sell": "Todavía no tienes bonos para vender.", "go-get": "Para sacar dólares hacen falta bonos.", "go-give-back": "No debes nada." },
      desk: "Comprar bonos con USDC de prueba",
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
      title: "Your bonds are worth",
      none: "You have no bonds yet. Once you do, they earn 2.92% a year.",
      row: "You cannot take out yet: buy bonds first.",
      off: { "go-sell": "You have no bonds to sell yet.", "go-get": "Taking out dollars needs bonds.", "go-give-back": "You owe nothing." },
      desk: "Buy bonds with test USDC",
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
  const FORMS: Record<string, string> = { "go-sell": "sell", "go-get": "get", "go-give-back": "give-back" };
  /** Every action opens its form, which says what is missing and cannot be sent. */
  const allOff = async (t: { off: Record<string, string> }) => {
    const sheet = screen.getByTestId<HTMLDialogElement>("sheet");
    for (const [id, why] of Object.entries(t.off)) {
      const button = screen.getByTestId(id);
      expect(button.getAttribute("aria-disabled")).toBeNull();
      fireEvent.click(button);
      expect(sheet.open).toBe(true);
      expect(await text("first-text")).toBe(why);
      const submit = screen.getByTestId(`${FORMS[id]}-submit`);
      expect(submit.getAttribute("aria-disabled")).toBe("true");
      expect(screen.getByTestId<HTMLInputElement>(`${FORMS[id]}-amount`).disabled).toBe(true);
      await act(async () => fireEvent.click(submit));
      expect(submit.getAttribute("aria-busy")).toBeNull();
      fireEvent.click(screen.getByTestId("sheet-close"));
      expect(sheet.open).toBe(false);
    }
  };

  it.each(LOCALES)("shows in %s the account at zero: the value, what it can do, and buying bonds as the one main button", async (locale) => {
    const t = COPY[locale];
    show(<AccountScreen />, locale, NEW);
    expect(await text("get-bonds")).toBe(t.submit);
    expect(title()).toBe(t.title);
    expect(await text("no-bonds")).toBe(t.none);
    expect(await text("value")).toBe(t.zero);
    expect([await text("row-dollars-text"), await text("row-dollars-figure")]).toEqual([t.row, t.zero]);
    expect(await text("main-buy")).toBe(t.desk);
    // Nothing of its own to draw yet: a sentence, and nothing that looks like data.
    expect(await screen.findByTestId("growth-empty")).toBeTruthy();
    expect(screen.queryByTestId("growth-line")).toBeNull();
    // Two ways to have bonds can be pressed. Buying is the solid one.
    const live = within(screen.getByTestId("main-buttons")).getAllByRole("button").filter((button) => button.getAttribute("aria-disabled") !== "true");
    expect(live.map(({ dataset }) => dataset.testid)).toEqual(["main-buy", "get-bonds"]);
    expect(live.map(({ className }) => className.includes("bg-ink"))).toEqual([true, false]);
    await allOff(t);
    for (const id of ["yearly-rate", "bonds-from", "limit"]) expect(screen.queryByTestId(id)).toBeNull();
  });

  it.each(LOCALES)("offers no test bonds in %s on a network without a faucet", async (locale) => {
    const t = COPY[locale];
    renderScreen(<AccountScreen />, { backend: { ...mockBackend(world), mode: "mainnet", demo: null }, account: NEW, locale });
    expect(await text("where-bonds-come-from")).toBe(t.buy);
    expect(title()).toBe(t.title);
    expect(screen.queryByTestId("get-bonds")).toBeNull();
    expect(screen.queryByTestId("main-buy")).toBeNull();
    await allOff(t);
    // Nobody sells them here: its button says where they come from.
    fireEvent.click(screen.getByTestId("buy-bonds"));
    expect(await text("buy-elsewhere")).toBe(t.buy);
    expect(screen.queryByTestId("buy-submit")).toBeNull();
    expect(router.replace).not.toHaveBeenCalled();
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
    await waitFor(async () => expect(await text("value")).toBe(t.value));
    // The next step is the solid one now. The faucet still gives more.
    expect(screen.getByTestId("main-buy").className).toContain("bg-ink");
    expect(screen.queryByTestId("get-bonds")).toBeNull();
    await waitFor(() => expect(screen.getAllByTestId("operation").map(({ textContent }) => textContent)).toEqual([expect.stringContaining(t.received)]));
    expect(router.push).not.toHaveBeenCalled();
  });

  it("enters the simulation with nothing", async () => {
    const fresh = new MockWorld();
    const backend = mockBackend(fresh);
    const enter = vi.fn(backend.enter);
    renderScreen(<LoginScreen />, { backend: { ...backend, enter }, account: null, locale: "es" });
    expect((await screen.findByTestId("enter-test")).closest("main")!.textContent).toContain("Con dinero de prueba y sin registro.");
    await waitFor(() => expect(screen.getByTestId("enter-test").getAttribute("aria-disabled")).toBeNull());
    await userEvent.click(screen.getByTestId("enter-test"));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/account"));
    expect(fresh.balances(await enter.mock.results[0].value)).toEqual({ bond: 0n, ptsi: 0n });
  });
});

describe("screen 1, the step it offers and the four actions", () => {
  const FULL = 9_765_000_000n;
  const stopped = () => {
    take(300);
    world.issuerFreeze(ME);
  };
  const spent = () => {
    run("deposit", 1_000);
    world.execute(ME, { kind: "pay", user: ME, to: "shop", amount: 300n * SCALE });
  };
  const allTaken = () => {
    run("deposit", 1_000);
    world.execute(ME, { kind: "mint", user: ME, amount: FULL });
  };

  it.each<[string, () => unknown, string]>([
    ["bonds in the wallet, none deposited", () => {}, "main-buy main-get"],
    ["bonds deposited, no dollars out", () => run("deposit", 1_000), "main-buy main-get"],
    ["dollars out", () => take(300), "main-buy main-get"],
    ["every dollar out", allTaken, "main-buy main-give-back"],
    ["dollars out and spent", spent, "main-buy main-get"],
    ["every dollar out and spent", () => {
      run("deposit", 1_000);
      world.execute(ME, { kind: "pay", user: ME, to: "shop", amount: FULL });
    }, "main-buy main-give-back"],
    ["everything given back", freed, "main-buy main-get"],
    ["an account stopped by the issuer, with dollars out", stopped, "main-give-back"],
  ])("is in the wide buttons of the account, the first one solid, and every other action is there too: %s", async (_, prepare, main) => {
    prepare();
    for (const locale of ["es", "en"] as const) {
      const shown = show(<AccountScreen />, locale);
      await screen.findByTestId("rows");
      const heavy = [...screen.getByRole("main").querySelectorAll<HTMLElement>("a, button")].filter(({ className }) => className.includes("bg-ink"));
      expect(within(screen.getByTestId("main-buttons")).getAllByRole("button").map(({ dataset }) => dataset.testid).join(" ")).toBe(main);
      expect(heavy.map(({ dataset }) => dataset.testid)).toEqual([main.split(" ")[0]]);
      expect(heavy[0].getAttribute("aria-disabled")).toBeNull();
      // One that cannot be done yet can be pressed too.
      fireEvent.click(screen.getByTestId("go-more"));
      await screen.findByTestId("go-withdraw");
      for (const id of ["buy-bonds", "go-sell", "go-deposit", "go-withdraw", "go-get", "go-give-back"]) expect(screen.getByTestId(id).getAttribute("aria-disabled")).toBeNull();
      shown.unmount();
      const reachable: string[] = [];
      for (const room of [<BondsScreen key="bonds" />, <DollarsScreen key="dollars" />]) {
        const open = show(room, locale);
        await screen.findByRole("heading", { level: 1 });
        const actions = screen.getAllByRole("link").filter(({ dataset }) => dataset.testid?.startsWith("go-"));
        expect(actions.filter(({ className }) => className.includes("bg-ink")).length).toBeLessThanOrEqual(1);
        reachable.push(...actions.map(({ dataset }) => dataset.testid!));
        open.unmount();
      }
      // Giving back is offered to whoever owes something.
      const owes = world.position(ME).debt > 0n;
      expect(reachable.sort()).toEqual(["go-deposit", "go-get", ...(owes ? ["go-give-back"] : []), "go-withdraw"]);
    }
  });

  it("says by the buttons when the issuer stopped the account", async () => {
    stopped();
    show(<AccountScreen />, "en");
    expect(await text("not-now")).toBe("Whoever issues the bonds has stopped this account. For now you can only give dollars back.");
  });

  const SCREENS: Record<AccountAction, ReactElement> = {
    deposit: <MoveScreen kind="deposit" />,
    withdraw: <MoveScreen kind="withdraw" />,
    get: <GetScreen />,
    giveBack: <GiveBackScreen />,
  };
  const NEW = "visitor-2";
  const oldPrice = () =>
    vi.spyOn(MockClient.prototype, "price").mockImplementation(async function (this: MockClient) {
      return { ...this.world.price(), mintPrice: null, mintPriceError: "StalePrice" as const, maxLtvBps: 0 };
    });

  /** The screen of an action with nothing to do: what it says, and what can be pressed there, the main one first. */
  it.each<[string, AccountAction, () => unknown, string, string, string, string[]]>([
    ["no bonds at all", "deposit", () => {}, NEW, "Todavía no tienes bonos en tu billetera.", "You have no bonds in your wallet yet.", ["get-bonds"]],
    ["no bonds at all", "withdraw", () => {}, NEW, "No tienes bonos guardados.", "You have no bonds deposited.", ["instead-go-deposit"]],
    ["no bonds at all", "get", () => {}, NEW, "Para sacar dólares hacen falta bonos.", "Taking out dollars needs bonds.", ["get-bonds"]],
    ["no bonds at all", "giveBack", () => {}, NEW, "No debes nada.", "You owe nothing.", ["instead-go-deposit"]],
    ["bonds in the wallet", "withdraw", () => {}, ME, "No tienes bonos guardados.", "You have no bonds deposited.", ["instead-go-deposit"]],
    ["bonds in the wallet", "giveBack", () => {}, ME, "No debes nada.", "You owe nothing.", ["instead-go-get"]],
    ["bonds deposited", "deposit", () => run("deposit", 1_000), ME, "Ya guardaste todos tus bonos.", "You have deposited all your bonds.", ["instead-go-get", "get-bonds"]],
    ["bonds deposited", "giveBack", () => run("deposit", 1_000), ME, "No debes nada.", "You owe nothing.", ["instead-go-withdraw", "instead-go-get"]],
    ["every dollar out", "withdraw", allTaken, ME, "Ahora no puedes retirar bonos.", "You cannot withdraw bonds right now.", ["instead-go-giveBack"]],
    ["every dollar out", "get", allTaken, ME, "No te queda nada por sacar.", "There is nothing left to take out.", ["instead-go-giveBack", "get-bonds"]],
    ["dollars spent", "giveBack", spent, ME, "No tienes dólares en esta billetera.", "You have no dollars in this wallet.", ["check-again"]],
    ["a stopped account", "deposit", stopped, ME, "Quien emite los bonos detuvo esta cuenta.", "Whoever issues the bonds has stopped this account.", ["instead-go-giveBack", "check-again"]],
    ["an old price", "get", oldPrice, ME, "Ahora no se pueden sacar dólares.", "Dollars cannot be taken out right now.", ["check-again"]],
  ])("with %s, %s says what is missing and offers it", async (_, action, prepare, account, es, en, offers) => {
    prepare();
    for (const [locale, title] of [["es", es], ["en", en]] as const) {
      const shown = show(SCREENS[action], locale, account);
      expect(await text(`instead-${action}`)).not.toMatch(/[{}]/);
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(title);
      const pressed = [...screen.getByRole("main").querySelectorAll<HTMLElement>("a, button")].filter(({ dataset }) => dataset.testid !== "back");
      expect(pressed.map(({ dataset }) => dataset.testid)).toEqual(offers);
      expect(pressed.map(({ className }) => className.includes("bg-ink"))).toEqual(offers.map((_, index) => index === 0));
      expect(screen.getByRole("main").querySelector("[aria-disabled]")).toBeNull();
      expect(router.replace).not.toHaveBeenCalled();
      shown.unmount();
    }
  });

  it("says that there is no date to give dollars back, and how far the bonds are from being used", async () => {
    show(<GetScreen />, "en");
    expect(await text("get-amount-hint")).toContain("up to $976.50");
    expect(await text("get-cost")).toBe("$0.00");
    expect(await text("get-due")).toBe("no due date");
    const { fall } = limitUse({ owed: 300n * SCALE, keptValue: 1_085n * SCALE }, { maxDebt: 9_765_000_000n });
    expect(await text("get-distance")).toContain(`lose ${fall}% of their value for part of them to be used to pay your debt, a whole day after somebody reports it`);
    expect(await text("get-use")).toBe("31%");
  });

  it("says how many bonds a debt holds when some can go, and what frees them all", async () => {
    take(500);
    const held = heldByDebt(world.position(ME).collateral, await new MockClient(world, ME).withdrawable(ME), 500n * SCALE);
    show(<MoveScreen kind="withdraw" />, "en");
    expect(await text("withdraw-amount-hint")).toContain("487.96 bonds");
    expect(held).toBe(5_120_400_000n);
    expect(await text("held-bonds")).toBe("512.04 bonds");
    expect(await text("held-owed")).toBe("$500.00");
    expect(screen.getByTestId("held-give-back").getAttribute("href")).toBe("/give-back");
    cleanup();
    run("repay", 500);
    show(<MoveScreen kind="withdraw" />, "en");
    expect(await text("withdraw-submit")).toBe("Withdraw 1,000 bonds");
    expect(screen.queryByTestId("withdraw-held")).toBeNull();
  });

  it("opens the form in the same place once the test bonds arrive, and the keyboard goes on from it", async () => {
    show(<MoveScreen kind="deposit" />, "en", NEW);
    await userEvent.click(await screen.findByTestId("get-bonds"));
    expect(await text("deposit-submit")).toBe("Deposit 1,000 bonds");
    expect(document.activeElement).toBe(screen.getByTestId("deposit-submit"));
    cleanup();
    show(<GetScreen />, "en", "visitor-3");
    await userEvent.click(await screen.findByTestId("get-bonds"));
    expect(await text("get-one-step")).toBe("The 1,000 bonds in your wallet are deposited too.");
  });

  it("offers no test bonds where there is no faucet, and says that they are bought", async () => {
    renderScreen(<MoveScreen kind="deposit" />, { backend: { ...mockBackend(world), mode: "mainnet", demo: null }, account: NEW, locale: "en" });
    expect(await text("instead-deposit")).toContain("When you do");
    expect(screen.queryByTestId("get-bonds")).toBeNull();
    expect(screen.getByTestId("back-to-account").getAttribute("href")).toBe("/account");
    expect(screen.getByRole("main").textContent).toContain("Bonds are bought with dollars");
    expect(screen.getByRole("main").textContent).not.toMatch(/test/i);
  });

  it("states the figures of bonds in both places", async () => {
    run("deposit", 400);
    const account = show(<AccountScreen />);
    expect(await text("row-bonds-text")).toBe("400 bonos guardados y 600 bonos en tu billetera. Todos rinden.");
    account.unmount();
    const bonds = show(<BondsScreen />);
    expect([await text("kept-bonds"), await text("wallet-bonds"), await text("bonds-worth")]).toEqual(["400 bonos", "600 bonos", "$1.085,00"]);
    bonds.unmount();
    show(<DollarsScreen />);
    expect([await text("held"), await text("owed"), await text("available")]).toEqual(["$0,00", "$0,00", "$976,50"]);
  });

  it("gives a thousand test bonds at a time until the account has had its share", async () => {
    show(<BondsScreen />);
    // Small here: the account already has bonds.
    expect((await screen.findByTestId("get-bonds")).className).not.toContain("bg-ink");
    await userEvent.click(screen.getByTestId("get-bonds"));
    await waitFor(async () => expect(await text("wallet-bonds")).toBe("2.000 bonos"));
    act(() => void world.faucet(ME, 8_000n * SCALE));
    await waitFor(() => expect(screen.queryByTestId("get-bonds")).toBeNull());
    expect(await text("where-bonds-come-from")).toBe("Esta cuenta ya recibió todos los bonos de prueba que se le pueden dar.");
  });
});

describe("depositing and withdrawing on their own", () => {
  it("deposits what was asked, and not more than there is", async () => {
    show(<MoveScreen kind="deposit" />);
    const field = await screen.findByTestId<HTMLInputElement>("deposit-amount");
    expect(field.value).toBe("1.000");
    expect(await text("deposit-amount-hint")).toBe("Tienes 1.000 bonos en tu billetera.");
    expect([await text("deposit-kept"), await text("deposit-wallet"), await text("deposit-then")]).toEqual(["1.000 bonos", "0 bonos", "$976,50"]);
    fireEvent.change(field, { target: { value: "5000" } });
    // What was typed stays, nothing is lowered, and it cannot be sent.
    expect(field.value).toBe("5000");
    expect(await text("deposit-amount-problem")).toBe("Es más de lo que tienes: 1.000 bonos en tu billetera.");
    expect(screen.getByTestId("deposit-submit").getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(screen.getByTestId("deposit-submit"));
    expect(world.position(ME).collateral).toBe(0n);
    await userEvent.click(screen.getByTestId("deposit-amount-max"));
    expect(field.value).toBe("1.000");
    fireEvent.change(field, { target: { value: "" } });
    expect(screen.getByTestId("deposit-submit").getAttribute("aria-disabled")).toBe("true");
    fireEvent.change(field, { target: { value: "400" } });
    expect(await text("deposit-submit")).toBe("Guardar 400 bonos");
    await userEvent.click(screen.getByTestId("deposit-submit"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/receipt\/sim-/)));
    expect(router.push).not.toHaveBeenCalled();
    expect(world.position(ME)).toMatchObject({ collateral: 400n * SCALE, debt: 0n });
  });

  it("withdraws all of them, and the form stays as it was until the receipt opens", async () => {
    run("deposit", 1_000);
    show(<MoveScreen kind="withdraw" />, "en");
    expect(await text("withdraw-submit")).toBe("Withdraw 1,000 bonds");
    await userEvent.click(screen.getByTestId("withdraw-submit"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/receipt\/sim-/)));
    expect(router.push).not.toHaveBeenCalled();
    expect(await text("withdraw-submit")).toBe("Withdraw 1,000 bonds");
    expect(await text("withdraw-kept")).toBe("0 bonds");
    expect(world.balances(ME).bond).toBe(TEST_WALLET_BONDS);
  });

  it("does not deposit twice when the first answer was lost", async () => {
    const submit = MockClient.prototype.submit;
    const spy = vi.spyOn(MockClient.prototype, "submit").mockImplementation(async function (this: MockClient, operation) {
      await submit.call(this, operation);
      throw new PotosiError("Unconfirmed");
    });
    show(<MoveScreen kind="deposit" />);
    fireEvent.change(await screen.findByTestId("deposit-amount"), { target: { value: "400" } });
    await userEvent.click(screen.getByTestId("deposit-submit"));
    expect((await screen.findByTestId("deposit-submit-problem")).textContent).toContain("Puede que sí pase");
    await userEvent.click(screen.getByTestId("deposit-submit"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/receipt\/sim-/)));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(world.position(ME).collateral).toBe(400n * SCALE);
  });

  it("stays and leads on when there is nothing to withdraw, or every bond backs what is owed", async () => {
    const nothing = show(<MoveScreen kind="withdraw" />);
    expect((await screen.findByTestId("instead-go-deposit")).getAttribute("href")).toBe("/deposit");
    expect(screen.queryByTestId("withdraw-submit")).toBeNull();
    nothing.unmount();
    run("deposit", 1_000);
    world.execute(ME, { kind: "mint", user: ME, amount: 9_765_000_000n });
    show(<MoveScreen kind="withdraw" />);
    expect((await screen.findByTestId("instead-go-giveBack")).getAttribute("href")).toBe("/give-back");
    expect(await text("instead-withdraw")).toBe("Todos los que guardaste respaldan los $976,50 que debes. Devuelve dólares, todo o una parte, y podrás retirarlos.");
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("offers to withdraw the bonds that the debt does not need, and refuses one more", async () => {
    take(500);
    show(<MoveScreen kind="withdraw" />);
    const field = await screen.findByTestId<HTMLInputElement>("withdraw-amount");
    // How many is for the visitor to say.
    expect(field.value).toBe("");
    expect(await text("withdraw-submit")).toBe("Escribe una cantidad");
    const told = (await text("withdraw-amount-hint"))!;
    expect(told).toBe("Puedes retirar hasta 487,96 bonos. El resto respalda los $500,00 que debes.");
    fireEvent.change(field, { target: { value: "487,97" } });
    expect(await text("withdraw-amount-problem")).toContain("El resto tiene que quedarse mientras debas $500,00.");
    expect(screen.getByTestId("withdraw-submit").getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(screen.getByTestId("withdraw-amount-max"));
    expect(field.value).toBe("487,96");
    expect(await text("withdraw-kept")).toBe("512,04 bonos");
    await userEvent.click(screen.getByTestId("withdraw-submit"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/receipt\/sim-/)));
    expect(world.position(ME)).toMatchObject({ collateral: 5_120_400_000n, debt: 500n * SCALE });
  });

  it.each([
    ["es", "0.00000001", "No entendemos esa cantidad."],
    ["en", "0.00000001", "At most 7 decimals."],
    ["es", "1.23456789", "No entendemos esa cantidad."],
    ["en", "1.23456789", "At most 7 decimals."],
    ["es", "300.5", "No entendemos esa cantidad. Aquí los decimales van con coma y los miles con punto, como en 1.234,50."],
    ["en", "uno", "Type numbers only."],
  ] as const)("in %s, sends nothing for %j and says why", async (locale, typed, why) => {
    show(<MoveScreen kind="deposit" />, locale);
    fireEvent.change(await screen.findByTestId("deposit-amount"), { target: { value: typed } });
    expect(await text("deposit-amount-problem")).toContain(why);
    await userEvent.click(screen.getByTestId("deposit-submit"));
    expect(world.position(ME).collateral).toBe(0n);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it.each([
    ["es", "1,234", "Guardar 1,234 bonos", 12_340_000n],
    ["en", "1,000", "Deposit 1,000 bonds", 1_000n * SCALE],
    ["es", "1", "Guardar 1 bono", SCALE],
    ["en", "0.0000001", "Deposit 0.0000001 bonds", 1n],
  ] as const)("in %s, deposits for %j exactly what the button says", async (locale, typed, says, moved) => {
    show(<MoveScreen kind="deposit" />, locale);
    fireEvent.change(await screen.findByTestId("deposit-amount"), { target: { value: typed } });
    expect(await text("deposit-submit")).toBe(says);
    await userEvent.click(screen.getByTestId("deposit-submit"));
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(world.position(ME).collateral).toBe(moved);
  });

  it("takes dollars against the deposited bonds and leaves the rest in the wallet when they are enough", async () => {
    run("deposit", 400);
    show(<GetScreen />);
    fireEvent.change(await screen.findByTestId("get-amount"), { target: { value: "300" } });
    expect(await text("get-one-step")).not.toContain("se guardan");
    fireEvent.change(screen.getByTestId("get-amount"), { target: { value: "500" } });
    expect(await text("get-one-step")).toBe("También se guardan los 600 bonos de tu billetera.");
    fireEvent.change(screen.getByTestId("get-amount"), { target: { value: "300" } });
    await userEvent.click(screen.getByTestId("get-submit"));
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(world.position(ME)).toMatchObject({ collateral: 400n * SCALE, debt: 300n * SCALE });
    expect(world.balances(ME).bond).toBe(600n * SCALE);
  });
});

describe("screen 1, what the account says it has", () => {
  const oldPrice = () =>
    vi.spyOn(MockClient.prototype, "price").mockImplementation(async function (this: MockClient) {
      return { ...this.world.price(), mintPrice: null, mintPriceError: "StalePrice" as const, maxLtvBps: 0 };
    });
  const all = () => {
    run("deposit", 1_000);
    world.execute(ME, { kind: "mint", user: ME, amount: 9_765_000_000n });
  };

  it.each<[string, () => unknown, string, string, string | null, string | null]>([
    [
      "nothing taken",
      () => run("deposit", 1_000),
      "Puedes sacar hasta $976,50.",
      "You can take out up to $976.50.",
      // One line while nothing is owed: there is no limit in use.
      null,
      null,
    ],
    [
      "something owed",
      () => take(300),
      // The two figures of the card say it.
      "$300,00 / $676,50",
      "$300.00 / $676.50",
      "Usas 31% de tu límite: Vas bien. Solo si tus bonos guardados valieran menos de $326,09 se podría usar una parte para pagar tu deuda, un día entero después de que alguien lo reporte.",
      "You are using 31% of your limit: You are fine. Only if your deposited bonds were worth less than $326.09 could part of them be used to pay your debt, a whole day after somebody reports it.",
    ],
    [
      "everything taken",
      all,
      "Debes $976,50. No te queda nada por sacar.",
      "You owe $976.50. There is nothing left to take out.",
      "Usas 100% de tu límite: Estás al borde de tu límite. Si tus bonos pierden 2% de su valor, se podrá usar una parte para pagar tu deuda un día entero después de que alguien lo reporte. Devuelve algo para alejarte.",
      "You are using 100% of your limit: You are at the edge of your limit. If your bonds lose 2% of their value, part of them can be used to pay your debt a whole day after somebody reports it. Give something back to move away.",
    ],
    ["nothing can be taken", oldPrice, "Ahora no se pueden sacar.", "They cannot be taken out right now.", null, null],
    [
      "owed while nothing can be taken",
      () => {
        take(300);
        oldPrice();
        vi.spyOn(MockClient.prototype, "limit").mockResolvedValue({ maxDebt: 0n, available: 0n, overLimit: false } as never);
      },
      "Debes $300,00. Ahora no se puede sacar más.",
      "You owe $300.00. No more can be taken out right now.",
      "Tu límite está en pausa: Ahora no hay un precio al día, así que no se puede sacar más. Devolver sí se puede.",
      "Your limit is paused: There is no fresh price right now, so no more can be taken out. You can still give back.",
    ],
  ])("%s", async (_, prepare, es, en, limitEs, limitEn) => {
    prepare();
    for (const [locale, sentence, limit] of [["es", es, limitEs], ["en", en, limitEn]] as const) {
      const shown = show(<AccountScreen />, locale);
      await screen.findByTestId("row-dollars");
      expect(screen.queryByTestId("row-dollars-text")?.textContent ?? `${await text("owed")} / ${await text("available")}`).toBe(sentence);
      expect(screen.queryByTestId("limit") === null ? null : `${await text("limit-share")}: ${await text("limit-text")}`).toBe(limit);
      shown.unmount();
    }
  });

  it("explains by the dollars what else can happen at the edge of the limit", async () => {
    all();
    show(<DollarsScreen />, "en");
    expect(await text("limit-text")).toContain("somebody else can already swap their dollars for some of your bonds");
    expect(await text("limit-what")).toBe("Your limit is the most you can owe: 90% of what your deposited bonds are worth.");
  });
});

describe("screen 2, get", () => {
  const amount = () => screen.getByTestId<HTMLInputElement>("get-amount");

  it("refuses an amount over the limit, and does not lower it", async () => {
    show(<GetScreen />);
    await screen.findByTestId("get-amount");
    expect(await text("get-amount-hint")).toBe("Puedes sacar hasta $976,50.");
    expect(await text("get-limit")).toBe("Tu límite es lo más que puedes deber: el 90% de lo que valen tus bonos guardados.");
    expect([await text("get-submit"), await text("get-owe"), await text("get-use"), await text("get-cost")]).toEqual(["Sacar $300", "$300,00", "31%", "$0,00"]);
    fireEvent.change(amount(), { target: { value: "5000" } });
    expect(amount().value).toBe("5000");
    expect(await text("get-amount-problem")).toBe("Es más de lo que puedes sacar: hasta $976,50.");
    expect(screen.getByTestId("get-submit").getAttribute("aria-disabled")).toBe("true");
    expect(screen.queryByTestId("get-near")).toBeNull();
    await userEvent.click(screen.getByTestId("get-amount-max"));
    expect(amount().value).toBe("976,50");
    expect(await text("get-owe")).toBe("$976,50");
    // Before it is sent, not after.
    expect(await text("get-near")).toBe("Al borde de tu límite: si tus bonos pierden 2%, se podrá usar una parte para pagar tu deuda un día entero después de que alguien lo reporte.");
    fireEvent.change(amount(), { target: { value: "" } });
    expect(screen.getByTestId("get-submit").getAttribute("aria-disabled")).toBe("true");
  });

  it("keeps the bonds, delivers the dollars and opens the receipt", async () => {
    show(<GetScreen />);
    await userEvent.click(await screen.findByTestId("get-submit"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/receipt\/sim-/)));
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
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/receipt\/sim-/)));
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
    expect(await text("receipt-amount")).toBe("$300");
    expect(await text("stamp")).toBe("Entregado");
    expect(await text("receipt-kept")).toBe("1.000 bonos");
    expect(await text("receipt-owed")).toBe("$300,00");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Listo. Sacaste dólares.");
  });

  it("has one for bonds deposited and one for bonds withdrawn", async () => {
    const { hash } = run("deposit", 1_000);
    await open(hash);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Listo. Guardaste bonos.");
    expect(await text("receipt-amount")).toBe("1.000 bonos");
    expect(await text("stamp")).toBe("Recibido");
    expect(await text("receipt-kept")).toBe("1.000 bonos");
    cleanup();
    await open(run("withdraw", 400).hash);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Listo. Retiraste bonos.");
    expect(await text("stamp")).toBe("Entregado");
    expect(await text("receipt-kept")).toBe("600 bonos");
  });

  it("offers the bonds, and does not move them, once nothing is owed", async () => {
    take(300);
    const part = run("repay", 100).hash;
    await open(part);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Listo. Devolviste dólares.");
    expect(screen.queryByTestId("receipt-withdraw")).toBeNull();
    cleanup();
    await open(run("repay", 200).hash);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Listo. Ya no debes nada.");
    expect(await text("receipt-free")).toBe("Tus 1.000 bonos siguen guardados y rindiendo. Ya puedes retirarlos todos.");
    expect(screen.getByTestId("receipt-withdraw").getAttribute("href")).toBe("/withdraw");
    cleanup();
    // The first one keeps saying what it was.
    await open(part);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Listo. Devolviste dólares.");
    cleanup();
    await open(run("withdraw", 1_000).hash);
    expect(screen.getByTestId("go-free").getAttribute("href")).toBe("/free");
  });

  it("does not make one up", async () => {
    await open("sim-9999");
    expect(await text("receipt-missing")).toBe("No encontramos esta operación en tu cuenta.");
    expect(screen.queryByTestId("stamp")).toBeNull();
  });
});

describe("screen 4, give back", () => {
  it("gives everything back, leaves the bonds where they are and opens the receipt", async () => {
    take(300);
    show(<GiveBackScreen />);
    const button = await screen.findByTestId("give-back-submit");
    expect(button.textContent).toBe("Devolver $300");
    expect(await text("give-back-amount-hint")).toBe("Debes $300,00 y tienes $300,00 en tu billetera.");
    await waitFor(async () => expect(await text("give-back-release")).toBe("1.000 bonos"));
    await userEvent.click(button);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/receipt\/sim-/)));
    expect(router.push).not.toHaveBeenCalled();
    expect(world.position(ME)).toMatchObject({ debt: 0n, collateral: TEST_WALLET_BONDS });
    expect(world.balances(ME)).toMatchObject({ bond: 0n, ptsi: 0n });
  });

  it("sends one operation, and stays at it until there is an answer", async () => {
    take(300);
    let release = () => {};
    const submit = MockClient.prototype.submit;
    const spy = vi.spyOn(MockClient.prototype, "submit").mockImplementation(async function (this: MockClient, operation) {
      const receipt = await submit.call(this, operation);
      await new Promise<void>((resolve) => (release = resolve));
      return receipt;
    });
    show(<GiveBackScreen />);
    const button = await screen.findByTestId("give-back-submit");
    await userEvent.click(button);
    await waitFor(() => expect(world.position(ME).debt).toBe(0n));
    // The dollars are back and the answer is not: it is still at it, the form is as it was sent, and nobody left the screen.
    expect(button.textContent).toBe("Trabajando");
    expect(await text("give-back-amount-hint")).toContain("Debes $300,00");
    for (const go of [router.push, router.replace]) expect(go).not.toHaveBeenCalled();
    release();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/receipt\/sim-/)));
    expect(spy.mock.calls.map(([{ kind }]) => kind)).toEqual(["repay"]);
  });

  it("does not give back twice when the first answer was lost", async () => {
    take(300);
    const submit = MockClient.prototype.submit;
    const spy = vi.spyOn(MockClient.prototype, "submit").mockImplementation(async function (this: MockClient, operation) {
      await submit.call(this, operation);
      throw new PotosiError("Unconfirmed");
    });
    show(<GiveBackScreen />);
    fireEvent.change(await screen.findByTestId("give-back-amount"), { target: { value: "100" } });
    await userEvent.click(screen.getByTestId("give-back-submit"));
    await screen.findByTestId("give-back-submit-problem");
    await userEvent.click(screen.getByTestId("give-back-submit"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/receipt\/sim-/)));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(world.position(ME)).toMatchObject({ debt: 200n * SCALE, collateral: TEST_WALLET_BONDS });
  });

  it("stays with the debt when it fails", async () => {
    take(300);
    failing("repay");
    show(<GiveBackScreen />);
    await userEvent.click(await screen.findByTestId("give-back-submit"));
    expect((await screen.findByTestId("give-back-submit-problem")).textContent).toContain("no se movió nada");
    for (const go of [router.push, router.replace]) expect(go).not.toHaveBeenCalled();
    expect(world.position(ME)).toMatchObject({ debt: 300n * SCALE, collateral: TEST_WALLET_BONDS });
  });

  it("gives back a part, keeps the bonds and opens the receipt", async () => {
    take(300);
    show(<GiveBackScreen />);
    fireEvent.change(await screen.findByTestId("give-back-amount"), { target: { value: "100,50" } });
    expect(await text("give-back-submit")).toBe("Devolver $100,50");
    expect(await text("give-back-left")).toBe("$199,50");
    await userEvent.click(screen.getByTestId("give-back-submit"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/receipt\/sim-/)));
    expect(world.position(ME)).toMatchObject({ debt: 1_995_000_000n, collateral: TEST_WALLET_BONDS });
  });

  it("says what the bonds earned while they were kept", async () => {
    take(300);
    world.advance(2 * 24 * 3_600);
    show(<GiveBackScreen />);
    await waitFor(async () => expect(await text("earned-kept")).toMatch(/^Tus bonos ganaron \$0,\d\d mientras/));
  });

  it("has nothing to give back without a debt", async () => {
    show(<GiveBackScreen />);
    expect(await text("instead-giveBack")).toContain("Si sacas dólares, los devuelves aquí");
    expect(screen.queryByTestId("give-back-submit")).toBeNull();
    expect(router.replace).not.toHaveBeenCalled();
  });
});

describe("screens 5 and 6, free and refused", () => {
  it("asks for a tenth more than the limit and is refused", async () => {
    freed();
    const before = world.balances(ME).ptsi;
    show(<FreeScreen />);
    expect(await text("trap")).toBe("Con bonos que valen $1.085 se puede sacar hasta $976. Prueba pedir $1.074 y mira qué pasa.");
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
    expect(await text("more-attacks")).toBe("Probar otras 5 formas de romperlo");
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
    expect(await text("release")).toBe("Retirar bonos");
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
    expect(title()).toBe("¿Y si alguien pide de más?");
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

  it("shows the way to kept bonds on their screen and on the last screen", async () => {
    take(300);
    run("repay", 300);
    const bonds = show(<BondsScreen />);
    expect((await screen.findByTestId("go-withdraw")).getAttribute("href")).toBe("/withdraw");
    bonds.unmount();
    show(<RefusedScreen />);
    expect((await screen.findByTestId("go-free")).getAttribute("href")).toBe("/withdraw");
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

describe("the line for whoever is not the author", () => {
  const REAL = "GCHRG75FPZY4U7SJABNFAY5G2GHD3ECH7MIN7BZJXKLNPMR3BOES7GZA";
  /** A loan from beginning to end, or all of it but the bonds still kept. */
  const loan = (account: string, withdraw = true) => {
    if (account !== ME) world.faucet(account, TEST_WALLET_BONDS);
    const steps = [["deposit", 1_000], ["mint", 300], ["repay", 300], ["withdraw", 1_000]] as const;
    for (const [kind, amount] of steps.slice(0, withdraw ? 4 : 3)) world.execute(account, { kind, user: account, amount: BigInt(amount) * SCALE });
  };
  const on = (mode: "testnet" | "mainnet" | "mock", account: string) =>
    renderScreen(<FreeScreen />, { backend: { ...mockBackend(world), mode, demo: null }, account, locale: "en" });

  it("shows the visitor's account under a finished loan on testnet", async () => {
    loan(REAL);
    on("testnet", REAL);
    expect((await screen.findByTestId("tell-sentence")).textContent).toContain(REAL);
  });

  it.each(["google", "wallet", "passkey"] as const)("opens the issue with the account that signed in through Pollar with %s", async (way) => {
    loan(REAL);
    const nothing = () => () => {};
    const pollar: PollarAccess = {
      ...{ load: async () => {}, wallets: async () => [], signIn: async () => REAL, cancel: () => {}, signOut: async () => {} },
      ...{ current: () => ({ address: REAL, way }), onAsk: nothing, onQuestion: nothing, onEnd: nothing },
    };
    renderScreen(<FreeScreen />, { backend: { ...mockBackend(world), mode: "testnet", demo: null, pollar }, account: REAL, locale: "en" });
    const issue = new URL((await screen.findByTestId("tell-github")).getAttribute("href")!);
    expect(accountsNamed(issue.searchParams.get("body")!)).toEqual([REAL]);
  });

  it.each<[string, "testnet" | "mainnet" | "mock", string]>([
    ["in the simulation", "mock", REAL],
    ["on a network that is not the test one", "mainnet", REAL],
    ["for an account the network does not know", "testnet", ME],
  ])("is not there %s", async (_, mode, account) => {
    loan(account);
    on(mode, account);
    await screen.findByTestId("ask-too-much");
    expect(screen.queryByTestId("tell-author")).toBeNull();
  });

  it("is not there while the bonds are still kept", async () => {
    loan(REAL, false);
    on("testnet", REAL);
    await screen.findByTestId("release");
    expect(screen.queryByTestId("tell-author")).toBeNull();
  });
});
