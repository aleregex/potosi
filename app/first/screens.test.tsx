import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Suspense, type ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MockClient, MockWorld, PotosiError, SCALE, TEST_WALLET_BONDS, heldByDebt, limitUse, mockBackend, saveRefusal, tabStore, type AccountAction, type Backend, type Desk, type ErrorName, type Locale, type PollarAccess } from "@/lib/potosi";
import { fill } from "@/lib/i18n";
import { accountsNamed } from "@/lib/tester-issue";
import { confirmIt, goOn, renderScreen } from "@/tests/render";
import { AccountScreen } from "./account-screen";
import { BondsScreen } from "./bonds-screen";
import { COPY as TEXTS } from "@/lib/i18n/load";
import { EnterScreen } from "./enter-screen";
import { MoveScreen } from "./move-screen";
import { FreeScreen } from "./free-screen";
import { GetScreen } from "./get-screen";
import { GiveBackScreen } from "./give-back-screen";
import { LoanScreen } from "./loan-screen";
import { LoginScreen } from "./login-screen";
import { ReceiptScreen } from "./receipt-screen";
import { RefusedScreen } from "./refused-screen";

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
/** A strong figure keeps its unit beside it with a space that does not break: here it is read as an ordinary one. */
const figure = async (id: string) => (await text(id))!.replace(/\u00a0/g, " ");
/** The operations that a summary names before its one press, as a screen reader hears them. None when it is only one. */
const ahead = () => [...document.querySelectorAll("[data-testid=steps-ahead] li")].map((step) => step.querySelector(".sr-only")!.textContent);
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
    await waitFor(async () => expect(await text("enter-rate")).toBe("Tus bonos rinden 2,92% al año."));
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

  it("has no example of an account, and the coin of its picture is at its end", async () => {
    show(<EnterScreen />, "es", null);
    const end = within(await screen.findByTestId("enter-end"));
    expect(end.getByTestId("silver-coin").querySelectorAll("img")).toHaveLength(2);
    for (const id of ["example", "certificate"]) expect(screen.queryByTestId(id)).toBeNull();
  });

  it("says who pays the yield in one statement with its figure, and nothing twice", async () => {
    show(<EnterScreen />, "es", null);
    const answer = await screen.findByTestId("question-yield");
    await waitFor(() => expect(answer.querySelector("h2")!.textContent).toBe("Tus bonos rinden 2,92% al año. Lo paga el Tesoro de EE. UU."));
    expect(answer.querySelector("p")!.textContent).toBe("Cada bono es una parte de letras del Tesoro, que pagan interés. Potosí no se queda con nada.");
    expect(answer.children).toHaveLength(2);
    const { title, lead, questions } = TEXTS.es.enter;
    const page = screen.getByRole("main").textContent!;
    for (const once of [title, lead, questions.yield.text, ...TEXTS.es.account.strip.steps.map(({ text }) => text)]) expect(page.split(once)).toHaveLength(2);
  });

  it("answers what it costs and what can go wrong whole, a short sentence or two first, with nothing behind a tap", async () => {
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
    const [cost, risk] = [await read("cost"), await read("risk")];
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
    renderScreen(<BondsScreen />, { backend: { ...mockBackend(world), mode: "mainnet", demo: null }, account: ME, locale: "es" });
    await screen.findByTestId("main-buttons");
    expect(screen.queryByTestId("test-mark")).toBeNull();
  });

  it("has one action, at its top and again at its end, and no way in of its own", async () => {
    show(<EnterScreen />, "es", null);
    const main = within(await screen.findByRole("main"));
    expect([...main.queryAllByRole("button", { hidden: true }), ...main.getAllByRole("link", { hidden: true })].filter(({ className }) => className.includes("bg-primary"))).toEqual([screen.getByTestId("enter-start"), screen.getByTestId("enter-end-start")]);
    for (const id of ["enter-start", "enter-end-start"]) expect([screen.getByTestId(id).textContent, screen.getByTestId(id).getAttribute("href")]).toEqual(["Empezar", "/login"]);
    expect(screen.getByTestId("enter-proof").getAttribute("href")).toBe("/proof");
    for (const id of ["enter-test", "enter-own", "enter-wallet", "enter-passkey", "enter-google"]) expect(screen.queryByTestId(id)).toBeNull();
  });

  it("has one main way in where there is no key of Pollar's, and the others behind one quiet line", async () => {
    show(<LoginScreen />, "es", null);
    const main = within(await screen.findByRole("main"));
    expect(main.getAllByRole("button", { hidden: true }).filter(({ className }) => className.includes("bg-primary"))).toEqual([screen.getByTestId("enter-test")]);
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
    expect(screen.getByTestId("enter-test").className).toContain("bg-primary");
    for (const id of ["enter-wallet", "enter-passkey"]) expect(screen.getByTestId(id).className).not.toContain("bg-primary");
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

describe("the three places", () => {
  /** The buttons of a place, the ones in copper among them, and what is in its quiet line. */
  const buttons = () => within(screen.getByTestId("main-buttons")).getAllByRole("button").map(({ dataset }) => dataset.testid);
  const copper = () => [...document.querySelectorAll<HTMLElement>("a, button")].filter(({ className }) => /(^| )bg-primary( |$)/.test(className)).map(({ dataset }) => dataset.testid);

  it("have one figure each, and two buttons at most, with copper on one of them", async () => {
    take(300);
    for (const [place, figure, value, two, main] of [
      [<BondsScreen key="bonds" />, "value", "$1.085,00", ["buy-bonds", "go-sell"], ["buy-bonds"]],
      [<LoanScreen key="loan" />, "owed", "$300,00", ["go-get", "go-give-back"], ["go-give-back"]],
      [<AccountScreen key="account" />, "held", "$1.085,00", ["go-send", "go-receive"], ["go-send"]],
    ] as const) {
      const shown = show(place);
      expect(await text(figure)).toBe(value);
      expect(buttons()).toEqual(two);
      expect(copper()).toEqual(main);
      expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
      expect(screen.queryByTestId("go-more")).toBeNull();
      shown.unmount();
    }
  });

  it("say what is owed by the bonds only when something is, with what is left once it is paid", async () => {
    const free = show(<BondsScreen />);
    expect(await text("row-bonds-figure")).toBe("1.000 bonos");
    expect(screen.queryByTestId("debt-line")).toBeNull();
    free.unmount();
    take(300);
    show(<BondsScreen />);
    expect(await text("debt-line")).toBe("Debes $300,00 · Tuyo, neto $785,00");
  });

  it("say with nothing owed how much can be borrowed, with one button and the way to how it works, and nothing else", async () => {
    run("deposit", 400);
    show(<LoanScreen />, "en");
    expect(await text("available")).toBe("$976.50");
    expect(await text("loan-terms")).toBe("No interest, no due date.");
    expect(buttons()).toEqual(["go-get"]);
    expect([await text("go-get"), copper()]).toEqual(["Borrow", ["go-get"]]);
    for (const id of ["owed", "limit", "limit-of", "backing", "go-adjust", "row-helper", "go-give-back"]) expect(screen.queryByTestId(id)).toBeNull();
    fireEvent.click(screen.getByTestId("loan-how"));
    expect(await screen.findByTestId("how-strip")).toBeTruthy();
  });

  it("draw the loan as what is owed, of how much, over all the bonds, and then the bonds behind it", async () => {
    run("deposit", 400);
    run("mint", 300);
    show(<LoanScreen />, "en");
    // The limit and its bar are those of the 400 bonds that are locked, and what the other 600 would add is said apart.
    expect([await text("owed"), await text("limit-of"), await text("limit-raise")]).toEqual(["$300.00", "of $390.60 limit", "You can raise it to $976.50 by locking your unused bonds."]);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("You owe");
    expect(screen.getByTestId("used-bar").style.width).toBe("77%");
    expect([await text("go-get"), await text("go-give-back"), copper()]).toEqual(["Borrow more", "Pay back", ["go-give-back"]]);
    expect(within(screen.getByTestId("backing")).getByRole("heading").textContent).toBe("Your bonds");
    expect([await text("aside"), await text("unused")]).toEqual(["400 locked", "600 unused"]);
    expect(screen.getByTestId("locked-bar").style.width).toBe("40%");
    // What is left is said once, by the figure and its limit.
    for (const id of ["available", "limit-left", "limit-share"]) expect(screen.queryByTestId(id)).toBeNull();
    // The way to how it works is on the title's row, and what the unused bonds would add right under the bar.
    const order = ["loan-how", "owed", "used-bar", "limit-raise", "go-get", "go-give-back", "locked-bar", "go-adjust", "go-helper"];
    expect([...screen.getByRole("main").querySelectorAll<HTMLElement>("[data-testid]")].map(({ dataset }) => dataset.testid!).filter((id) => order.includes(id))).toEqual(order);
    expect(screen.queryByTestId("go-exit")).toBeNull();
  });

  it("take the loan's limit and its bar from the locked bonds, and say what the unused ones would add only while there are some", async () => {
    const money = (value: bigint) => `$${(Number(value / (SCALE / 100n)) / 100).toFixed(2)}`;
    const drawn = async () => {
      const shown = show(<LoanScreen />, "en");
      const { maxDebt } = await new MockClient(world, ME).limit(ME);
      const { collateral, debt } = world.position(ME);
      // The same bar as the rule draws for the locked bonds, and its limit in words beside it.
      const { percent } = limitUse({ owed: debt, keptValue: (collateral * world.price().navAccrued) / SCALE }, { maxDebt });
      expect([await text("limit-of"), screen.getByTestId("used-bar").style.width]).toEqual([`of ${money(maxDebt)} limit`, `${percent}%`]);
      const raise = screen.queryByTestId("limit-raise")?.textContent ?? null;
      shown.unmount();
      return { maxDebt, percent, raise };
    };
    run("deposit", 400);
    run("mint", 300);
    const part = await drawn();
    // 400 of the thousand are locked: the limit is theirs, not the one all the bonds would give.
    expect([part.maxDebt, part.percent, part.raise]).toEqual([3_906_000_000n, 77, "You can raise it to $976.50 by locking your unused bonds."]);
    run("deposit", 600);
    const all = await drawn();
    // With every bond locked the two limits are one, and there is nothing to raise it with.
    expect([all.maxDebt, all.percent, all.raise]).toEqual([9_765_000_000n, 31, null]);
  });

  it("lead from the loan to the bonds when there are none, with that one button", async () => {
    show(<LoanScreen />, "en", "visitor-2");
    expect((await screen.findByTestId("loan-to-bonds")).getAttribute("href")).toBe("/bonds");
    expect(await text("bonds-first")).toBe("Bonds come first: what you borrow is lent against them.");
    expect(within(screen.getByTestId("main-buttons")).queryAllByRole("button")).toEqual([]);
    expect(copper()).toEqual(["loan-to-bonds"]);
    for (const id of ["go-adjust", "go-exit", "limit"]) expect(screen.queryByTestId(id)).toBeNull();
  });

  it("keep moving bonds by hand behind one row of the loan, and nowhere else", async () => {
    take(300);
    for (const place of [<BondsScreen key="bonds" />, <AccountScreen key="account" />]) {
      const shown = show(place, "en");
      await screen.findByTestId("main-buttons");
      expect(screen.queryByTestId("go-adjust")).toBeNull();
      shown.unmount();
    }
    show(<LoanScreen />, "en");
    expect(await text("go-adjust")).toBe("Lock or unlock bonds");
    fireEvent.click(screen.getByTestId("go-adjust"));
    expect(screen.getByTestId("sheet").textContent).not.toMatch(/set aside|release/i);
    expect([await text("go-deposit"), await text("go-withdraw")]).toEqual(["Lock bondsThey back what you borrow.", "Unlock bondsThey go back to your wallet."]);
    expect([await text("kept-bonds"), await text("wallet-bonds")]).toEqual(["1,000 bonds", "0 bonds"]);
    fireEvent.click(screen.getByTestId("go-withdraw"));
    expect(await screen.findByTestId("withdraw-continue")).toBeTruthy();
  });

  it("say at Home what the account did, newest first", async () => {
    take(300);
    show(<AccountScreen />, "en");
    await waitFor(() => expect(screen.getAllByTestId("operation").map((row) => row.dataset.kind)).toEqual(["mint", "deposit", "faucet"]));
    expect(within(screen.getByTestId("operations")).getByTestId("operations-day").textContent).toContain("Today");
  });

  it("count the bonds and what they allow the same when they are back in the wallet", async () => {
    freed();
    const bonds = show(<BondsScreen />);
    expect(await text("value")).toBe("$1.085,00");
    bonds.unmount();
    show(<LoanScreen />);
    expect(await text("available")).toBe("$976,50");
  });

  it("say that nothing can be borrowed when the price is too old, and only then show the way out", async () => {
    world.advance(5 * 24 * 3_600);
    run("deposit", 1_000);
    vi.spyOn(MockClient.prototype, "price").mockImplementation(async function (this: MockClient) {
      return { ...this.world.price(), mintPrice: null, mintPriceError: "StalePrice" as const, maxLtvBps: 0 };
    });
    vi.spyOn(MockClient.prototype, "limit").mockResolvedValue({ maxDebt: 0n, available: 0n, overLimit: false } as never);
    show(<LoanScreen />);
    // In words, once, where the figure would be.
    expect(await text("available")).toBe("Ahora no se pueden pedir dólares: el precio oficial es demasiado viejo o no coincide con las otras fuentes.");
    expect(screen.queryByTestId("not-now")).toBeNull();
    expect(screen.getByRole("main").textContent).not.toContain("—");
    expect(screen.getByTestId("go-exit")).toBeTruthy();
    expect(screen.queryByTestId("limit-share")).toBeNull();
    fireEvent.click(screen.getByTestId("go-get"));
    // The same form as ever, with why under its amount and nothing to go on with.
    expect(await text("get-amount-hint")).toBe("Ahora no se pueden pedir dólares.");
    expect(screen.getByTestId("get-continue").getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(screen.getByTestId("get-continue"));
    expect(screen.queryByTestId("get-submit")).toBeNull();
  });

  it("sends whoever has no account to the start", async () => {
    show(<BondsScreen />, "es", null);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
  });

  it("says what the bonds earn: at what rate, what a day brings at first, and then today's and the whole", async () => {
    const first = show(<BondsScreen />);
    expect(await text("growth-caption")).toBe("Cada día, esperado");
    expect(await text("growth-gained")).toBe("+$0,0868");
    expect(await text("yearly-rate")).toBe("2,92% anual");
    expect(screen.queryByTestId("earned-since")).toBeNull();
    first.unmount();
    world.advance(3 * 24 * 3_600);
    show(<BondsScreen />);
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
    show(<BondsScreen />, "es", "late");
    // It came this moment: nothing was earned, neither today nor since then.
    expect(await text("growth-caption")).toBe("Cada día, esperado");
    expect(screen.queryByTestId("earned-since")).toBeNull();
    cleanup();
    world.advance(6 * 3_600);
    show(<BondsScreen />, "es", "late");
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
  /** How many bonds the summary says end up locked. */
  const LOCKED = { es: "1.000 bonos", en: "1,000 bonds" };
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
    const simulated = show(<BondsScreen />, locale);
    expect(await text("bonds-from")).toBe(FAUCET[locale]);
    simulated.unmount();
    on(<BondsScreen />, "testnet", locale);
    expect(await text("bonds-from")).toBe(FAUCET[locale]);
  });

  it.each(["es", "en"] as const)("says nothing in %s about test bonds on a network without a faucet", async (locale) => {
    const account = on(<BondsScreen />, "mainnet", locale);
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
    const { steps, numbered } = TEXTS[locale].progress;
    const first = show(<GetScreen />, locale);
    await goOn("get");
    // The summary says how many bonds end up locked, and names locking them as the first of its two operations.
    expect(await text("get-locked")).toBe(LOCKED[locale]);
    expect(ahead()).toEqual([steps.deposit, steps.mint].map((name, index) => fill(numbered, { step: index + 1, total: 2, name })));
    first.unmount();
    run("deposit", 1_000);
    show(<GetScreen />, locale);
    await goOn("get");
    await screen.findByTestId("get-submit");
    // Already locked: nothing is said of bonds, and it is one operation.
    expect([screen.queryByTestId("get-locked"), ahead()]).toEqual([null, []]);
  });
});

describe("without bonds", () => {
  const NEW = "visitor-2";
  const COPY = {
    es: {
      title: "Tus bonos valen",
      none: "Todavía no tienes bonos. Cuando los tengas, rinden 2,92% al año.",
      row: "0 bonos · 2,92% anual",
      buyBonds: "Comprar",
      sellBonds: "Vender",
      test: "En la red real comprarías bonos con dólares. Aquí puedes recibir unos de prueba.",
      buy: "Los bonos se compran con dólares, a quien los emite o en un mercado, y después aparecen aquí.",
      submit: "Recibir 1.000 bonos de prueba",
      working: "Trabajando",
      retry: "Intentar de nuevo",
      failed: "La red de prueba no respondió a tiempo y no se movió nada.",
      zero: "$0,00",
      value: "$1.085,00",
    },
    en: {
      title: "Your bonds are worth",
      none: "You have no bonds yet. Once you do, they earn 2.92% a year.",
      row: "0 bonds · 2.92% a year",
      buyBonds: "Buy",
      sellBonds: "Sell",
      test: "On the real network you would buy bonds with dollars. Here you can get test ones.",
      buy: "Bonds are bought with dollars, from whoever issues them or on a market, and then they appear here.",
      submit: "Get 1,000 test bonds",
      working: "Working",
      retry: "Try again",
      failed: "The test network did not answer in time and nothing moved.",
      zero: "$0.00",
      value: "$1,085.00",
    },
  };
  const title = () => screen.getByRole("heading", { level: 1 }).textContent;
  const LOCALES = ["es", "en"] as const;

  it.each(LOCALES)("shows in %s the same Earn at zero as with bonds: the figure with its line, the chart, and buying and selling", async (locale) => {
    const t = COPY[locale];
    show(<BondsScreen />, locale, NEW);
    expect(await text("value")).toBe(t.zero);
    expect(title()).toBe(t.title);
    expect(await text("row-bonds")).toBe(t.row);
    // The chart is in its place, with nothing earned in it.
    expect(await screen.findByTestId("growth")).toBeTruthy();
    expect(screen.queryByTestId("growth-earned")).toBeNull();
    const live = within(screen.getByTestId("main-buttons")).getAllByRole("button");
    expect(live.map(({ dataset, className, textContent }) => [dataset.testid, className.includes("bg-primary"), textContent])).toEqual([["buy-bonds", true, t.buyBonds], ["go-sell", false, t.sellBonds]]);
    // Nothing here gives bonds or USDC: the USDC is asked for inside the purchase.
    for (const id of ["get-bonds", "get-usdc", "no-bonds", "where-bonds-come-from", "debt-line"]) expect(screen.queryByTestId(id)).toBeNull();
  });

  it.each(LOCALES)("shows in %s, on the account, the same form to send with no dollars, which cannot go on from the amount, and receiving works", async (locale) => {
    const t = COPY[locale];
    show(<AccountScreen />, locale, NEW);
    expect(await text("held")).toBe(t.zero);
    expect(await screen.findByTestId("activity-empty")).toBeTruthy();
    const send = screen.getByTestId("go-send");
    expect(send.getAttribute("aria-disabled")).toBeNull();
    // A screen reader is told why before the press.
    expect(document.getElementById(send.getAttribute("aria-describedby")!)!.textContent).toBe(TEXTS[locale].account.lacks.dollars);
    fireEvent.click(send);
    fireEvent.click(await screen.findByTestId("send-address-way"));
    // The form is the one of an account with dollars: no other screen in its place, and no slab over it.
    fireEvent.change(await screen.findByTestId("send-to"), { target: { value: "somebody" } });
    for (const id of ["first-text", "first-go-loan", "instead-send"]) expect(screen.queryByTestId(id)).toBeNull();
    await goOn("send");
    expect(await text("send-amount-hint")).toBe(fill(TEXTS[locale].send.upTo, { amount: t.zero }));
    const on = screen.getByTestId("send-continue");
    expect([on.getAttribute("aria-disabled"), on.textContent]).toEqual(["true", TEXTS[locale].steps.next]);
    fireEvent.click(on);
    expect(screen.queryByTestId("send-submit")).toBeNull();
    fireEvent.click(screen.getByTestId("sheet-close"));
    fireEvent.click(screen.getByTestId("go-receive"));
    fireEvent.click(await screen.findByTestId("receive-address-way"));
    expect(await text("receive-address")).toBe(NEW);
  });

  it.each(LOCALES)("offers no test bonds in %s on a network without a faucet", async (locale) => {
    const t = COPY[locale];
    renderScreen(<BondsScreen />, { backend: { ...mockBackend(world), mode: "mainnet", demo: null }, account: NEW, locale });
    expect(await text("where-bonds-come-from")).toBe(t.buy);
    expect(title()).toBe(t.title);
    // No test bonds, and nothing is sold on mainnet: the second button moves the bonds.
    expect(within(screen.getByTestId("main-buttons")).getAllByRole("button").map(({ dataset }) => dataset.testid)).toEqual(["buy-bonds", "go-adjust"]);
    expect(screen.queryByTestId("get-bonds")).toBeNull();
    expect(router.replace).not.toHaveBeenCalled();
    expect(screen.getByRole("main").textContent).not.toMatch(/prueba|test/i);
  });

  /** Testnet while no desk is recorded: `SorobanClient.sellsBonds` is false then, and the bonds come from their own faucet. */
  class NoDesk extends MockClient {
    override readonly sellsBonds = false;
    override async desk(): Promise<Desk> {
      return { available: false };
    }
  }

  it.each(LOCALES)("where nobody sells bonds the free ones of Home work, fail in one sentence and get there on the second try, in %s", async (locale) => {
    const t = COPY[locale];
    const mock: Backend = { ...mockBackend(world), client: (account) => new NoDesk(world, account ?? "visitor") };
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
    expect(await text("held")).toBe(t.zero);

    await userEvent.click(button);
    expect(screen.queryByRole("alert")).toBeNull();
    await act(async () => settle.pass());
    await waitFor(async () => expect(await text("held")).toBe(t.value));
    // Borrowing takes its place. The faucet still gives more, from the settings.
    expect(screen.getByTestId("home-borrow").dataset.next).toBe("true");
    expect(screen.queryByTestId("get-bonds")).toBeNull();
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

describe("what each place offers", () => {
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
    ["bonds in the wallet, none set aside", () => {}, "go-send"],
    ["bonds set aside, no dollars out", () => run("deposit", 1_000), "go-send"],
    ["dollars out", () => take(300), ""],
    ["every dollar out", allTaken, "go-get go-sell"],
    ["dollars out and spent", spent, "go-send"],
    ["everything given back", freed, "go-send"],
    ["an account stopped by the issuer, with dollars out", stopped, "buy-bonds go-sell go-get"],
  ])("is always the same buttons in each place, giving back only while something is owed, and one that cannot be done yet opens too and says why: %s", async (_, prepare, lacking) => {
    prepare();
    for (const locale of ["es", "en"] as const) {
      const lacks: string[] = [];
      for (const [place, two] of [
        [<BondsScreen key="bonds" />, ["buy-bonds", "go-sell"]],
        [<LoanScreen key="loan" />, world.position(ME).debt > 0n ? ["go-get", "go-give-back"] : ["go-get"]],
        [<AccountScreen key="account" />, ["go-send", "go-receive"]],
      ] as const) {
        const shown = show(place, locale);
        await screen.findByTestId("main-buttons");
        const pair = within(screen.getByTestId("main-buttons")).getAllByRole("button");
        expect(pair.map(({ dataset }) => dataset.testid)).toEqual(two);
        for (const button of pair) {
          expect(button.getAttribute("aria-disabled")).toBeNull();
          const why = button.getAttribute("aria-describedby");
          expect(why !== null).toBe(button.dataset.lacks !== undefined);
          if (why !== null) lacks.push(button.dataset.testid!);
        }
        shown.unmount();
      }
      expect(lacks.sort()).toEqual(lacking.split(" ").filter(Boolean).sort());
    }
  });

  it("says by the buttons when the issuer stopped the account", async () => {
    stopped();
    show(<LoanScreen />, "en");
    expect(await text("not-now")).toBe("Whoever issues the bonds has stopped this account. For now you can only pay dollars back.");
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
    ["no bonds at all", "withdraw", () => {}, NEW, "No tienes bonos bloqueados.", "You have no locked bonds.", ["instead-go-deposit"]],
    ["no bonds at all", "get", () => {}, NEW, "Para pedir dólares hacen falta bonos.", "Borrowing dollars needs bonds.", ["get-bonds"]],
    ["no bonds at all", "giveBack", () => {}, NEW, "No debes nada.", "You owe nothing.", ["instead-go-deposit"]],
    ["bonds in the wallet", "withdraw", () => {}, ME, "No tienes bonos bloqueados.", "You have no locked bonds.", ["instead-go-deposit"]],
    ["bonds in the wallet", "giveBack", () => {}, ME, "No debes nada.", "You owe nothing.", ["instead-go-get"]],
    ["bonds deposited", "deposit", () => run("deposit", 1_000), ME, "Ya bloqueaste todos tus bonos.", "All your bonds are locked.", ["instead-go-get", "get-bonds"]],
    ["bonds deposited", "giveBack", () => run("deposit", 1_000), ME, "No debes nada.", "You owe nothing.", ["instead-go-withdraw", "instead-go-get"]],
    ["every dollar out", "withdraw", allTaken, ME, "Ahora no puedes desbloquear bonos.", "You cannot unlock bonds right now.", ["instead-go-giveBack"]],
    ["every dollar out", "get", allTaken, ME, "No te queda nada por pedir.", "There is nothing left to borrow.", ["instead-go-giveBack", "get-bonds"]],
    ["dollars spent", "giveBack", spent, ME, "No tienes dólares en esta billetera.", "You have no dollars in this wallet.", ["check-again"]],
    ["a stopped account", "deposit", stopped, ME, "Quien emite los bonos detuvo esta cuenta.", "Whoever issues the bonds has stopped this account.", ["instead-go-giveBack", "check-again"]],
    ["an old price", "get", oldPrice, ME, "Ahora no se pueden pedir dólares.", "Dollars cannot be borrowed right now.", ["check-again"]],
  ])("with %s, %s says what is missing and offers it", async (_, action, prepare, account, es, en, offers) => {
    prepare();
    for (const [locale, title] of [["es", es], ["en", en]] as const) {
      const shown = show(SCREENS[action], locale, account);
      expect(await text(`instead-${action}`)).not.toMatch(/[{}]/);
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(title);
      const pressed = [...screen.getByRole("main").querySelectorAll<HTMLElement>("a, button")].filter(({ dataset }) => dataset.testid !== "back");
      expect(pressed.map(({ dataset }) => dataset.testid)).toEqual(offers);
      expect(pressed.map(({ className }) => className.includes("bg-primary"))).toEqual(offers.map((_, index) => index === 0));
      expect(screen.getByRole("main").querySelector("[aria-disabled]")).toBeNull();
      expect(router.replace).not.toHaveBeenCalled();
      shown.unmount();
    }
  });

  it("says that there is no date to give dollars back, and how far the bonds are from being used", async () => {
    show(<GetScreen />, "en");
    expect(await text("get-amount-hint")).toContain("up to $976.50");
    await goOn("get");
    expect(await text("get-cost")).toBe("$0.00");
    expect(await text("get-due")).toBe("no due date");
    const { fall } = limitUse({ owed: 300n * SCALE, keptValue: 1_085n * SCALE }, { maxDebt: 9_765_000_000n });
    expect(await text("get-distance")).toBe(`If your bonds lose ${fall}% of their value, part of them can be used to pay your debt.`);
    expect(await text("get-use")).toBe("31%");
  });

  it("says how many bonds a debt holds when some can go, and what frees them all", async () => {
    take(500);
    const held = heldByDebt(world.position(ME).collateral, await new MockClient(world, ME).withdrawable(ME), 500n * SCALE);
    show(<MoveScreen kind="withdraw" />, "en");
    // Under the amount: how many can go, and that the rest backs what is owed.
    expect(await text("withdraw-amount-hint")).toBe("You can unlock up to 487.96 bonds. The rest backs the $500.00 you owe.");
    expect(held).toBe(5_120_400_000n);
    // Taking all that can go leaves exactly the ones the debt holds, in the form and in the summary.
    await userEvent.click(screen.getByTestId("withdraw-amount-max"));
    expect(await text("withdraw-kept")).toBe("512.04 bonds");
    await goOn("withdraw");
    expect([await figure("withdraw-bonds"), await text("withdraw-kept")]).toEqual(["487.96 bonds", "512.04 bonds"]);
    cleanup();
    // Paying it all back frees them all.
    run("repay", 500);
    show(<MoveScreen kind="withdraw" />, "en");
    expect(await text("withdraw-amount-hint")).toBe("You have 1,000 bonds locked.");
    await goOn("withdraw");
    expect([await figure("withdraw-bonds"), await text("withdraw-kept")]).toEqual(["1,000 bonds", "0 bonds"]);
  });

  it("opens the form in the same place once the test bonds arrive, and the keyboard goes on from it", async () => {
    show(<MoveScreen kind="deposit" />, "en", NEW);
    await userEvent.click(await screen.findByTestId("get-bonds"));
    expect((await screen.findByTestId<HTMLInputElement>("deposit-amount")).value).toBe("1,000");
    expect(document.activeElement).toBe(screen.getByTestId("deposit-continue"));
    cleanup();
    show(<GetScreen />, "en", "visitor-3");
    await userEvent.click(await screen.findByTestId("get-bonds"));
    await goOn("get");
    expect(await text("get-locked")).toBe("1,000 bonds");
    expect(ahead()).toHaveLength(2);
  });

  it("offers no test bonds where there is no faucet, and says that they are bought", async () => {
    show(<BondsScreen />).unmount();
    renderScreen(<MoveScreen kind="deposit" />, { backend: { ...mockBackend(world), mode: "mainnet", demo: null }, account: NEW, locale: "en" });
    expect(await text("instead-deposit")).toContain("When you do");
    expect(screen.queryByTestId("get-bonds")).toBeNull();
    expect(screen.getByTestId("back-to-account").getAttribute("href")).toBe("/bonds");
    expect(screen.getByRole("main").textContent).toContain("Bonds are bought with dollars");
    expect(screen.getByRole("main").textContent).not.toMatch(/test/i);
  });

  it("gives a thousand test bonds at a time until the account has had its share", async () => {
    run("deposit", 1_000);
    const some = show(<MoveScreen kind="deposit" />);
    await userEvent.click(await screen.findByTestId("get-bonds"));
    await waitFor(() => expect(world.balances(ME).bond).toBe(1_000n * SCALE));
    some.unmount();
    world.faucet(ME, 8_000n * SCALE);
    run("deposit", 9_000);
    show(<MoveScreen kind="deposit" />);
    // It is not offered any more, and the screen says why.
    await waitFor(() => expect(screen.getByRole("main").textContent).toContain("Esta cuenta ya recibió todos los bonos de prueba que se le pueden dar."));
    expect(screen.queryByTestId("get-bonds")).toBeNull();
  });
});

describe("depositing and withdrawing on their own", () => {
  it("deposits what was asked, and not more than there is", async () => {
    show(<MoveScreen kind="deposit" />);
    await screen.findByTestId("deposit-amount");
    expect(await text("deposit-amount-hint")).toBe("Tienes 1.000 bonos en tu billetera.");
    expect(await text("lines")).toBe("Tendrás bloqueados1.000 bonos");
    await goOn("deposit");
    expect([await figure("deposit-bonds"), await text("deposit-kept"), await text("deposit-wallet"), await text("deposit-then")]).toEqual(["1.000 bonos", "1.000 bonos", "0 bonos", "$976,50"]);
    await userEvent.click(screen.getByTestId("step-back"));
    const field = screen.getByTestId<HTMLInputElement>("deposit-amount");
    expect(field.value).toBe("1.000");
    fireEvent.change(field, { target: { value: "5000" } });
    // What was typed stays, nothing is lowered, and it cannot be sent.
    expect(field.value).toBe("5000");
    expect(await text("deposit-amount-problem")).toBe("Es más de lo que tienes: 1.000 bonos en tu billetera.");
    expect(screen.getByTestId("deposit-continue").getAttribute("aria-disabled")).toBe("true");
    await goOn("deposit");
    expect(screen.queryByTestId("deposit-submit")).toBeNull();
    expect(world.position(ME).collateral).toBe(0n);
    await userEvent.click(screen.getByTestId("deposit-amount-max"));
    expect(field.value).toBe("1.000");
    fireEvent.change(field, { target: { value: "" } });
    expect(screen.getByTestId("deposit-continue").getAttribute("aria-disabled")).toBe("true");
    fireEvent.change(field, { target: { value: "400" } });
    await goOn("deposit");
    expect([await figure("deposit-bonds"), await text("deposit-submit")]).toEqual(["400 bonos", "Confirmar"]);
    // Going on sends nothing: only the press on the summary does.
    expect(world.position(ME).collateral).toBe(0n);
    await userEvent.click(screen.getByTestId("deposit-submit"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/receipt\/sim-/)));
    expect(router.push).not.toHaveBeenCalled();
    expect(world.position(ME)).toMatchObject({ collateral: 400n * SCALE, debt: 0n });
  });

  it("withdraws all of them, and the form stays as it was until the receipt opens", async () => {
    run("deposit", 1_000);
    show(<MoveScreen kind="withdraw" />, "en");
    await confirmIt("withdraw");
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/receipt\/sim-/)));
    expect(router.push).not.toHaveBeenCalled();
    expect(await figure("withdraw-bonds")).toBe("1,000 bonds");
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
    await confirmIt("deposit");
    expect((await screen.findByTestId("deposit-submit-problem")).textContent).toContain("Puede que sí pase");
    await userEvent.click(screen.getByTestId("deposit-submit"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/receipt\/sim-/)));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(world.position(ME).collateral).toBe(400n * SCALE);
  });

  it("stays and leads on when there is nothing to withdraw, or every bond backs what is owed", async () => {
    const nothing = show(<MoveScreen kind="withdraw" />);
    expect((await screen.findByTestId("instead-go-deposit")).getAttribute("href")).toBe("/deposit");
    expect(screen.queryByTestId("withdraw-continue")).toBeNull();
    nothing.unmount();
    run("deposit", 1_000);
    world.execute(ME, { kind: "mint", user: ME, amount: 9_765_000_000n });
    show(<MoveScreen kind="withdraw" />);
    expect((await screen.findByTestId("instead-go-giveBack")).getAttribute("href")).toBe("/give-back");
    expect(await text("instead-withdraw")).toBe("Todos los que bloqueaste respaldan los $976,50 que debes. Devuelve dólares, todo o una parte, y podrás desbloquearlos.");
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("offers to withdraw the bonds that the debt does not need, and refuses one more", async () => {
    take(500);
    show(<MoveScreen kind="withdraw" />);
    const field = await screen.findByTestId<HTMLInputElement>("withdraw-amount");
    // How many is for the visitor to say.
    expect(field.value).toBe("");
    expect(await text("withdraw-continue")).toBe("Escribe una cantidad");
    const told = (await text("withdraw-amount-hint"))!;
    expect(told).toBe("Puedes desbloquear hasta 487,96 bonos. El resto respalda los $500,00 que debes.");
    fireEvent.change(field, { target: { value: "487,97" } });
    expect(await text("withdraw-amount-problem")).toContain("El resto tiene que quedarse mientras debas $500,00.");
    expect(screen.getByTestId("withdraw-continue").getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(screen.getByTestId("withdraw-amount-max"));
    expect(field.value).toBe("487,96");
    expect(await text("withdraw-kept")).toBe("512,04 bonos");
    await confirmIt("withdraw");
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
    await goOn("deposit");
    expect(screen.queryByTestId("deposit-submit")).toBeNull();
    expect(world.position(ME).collateral).toBe(0n);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it.each([
    ["es", "1,234", "1,234 bonos", 12_340_000n],
    ["en", "1,000", "1,000 bonds", 1_000n * SCALE],
    ["es", "1", "1 bono", SCALE],
    ["en", "0.0000001", "0.0000001 bonds", 1n],
  ] as const)("in %s, deposits for %j exactly what the button says", async (locale, typed, says, moved) => {
    show(<MoveScreen kind="deposit" />, locale);
    fireEvent.change(await screen.findByTestId("deposit-amount"), { target: { value: typed } });
    await goOn("deposit");
    expect(await figure("deposit-bonds")).toBe(says);
    await userEvent.click(screen.getByTestId("deposit-submit"));
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(world.position(ME).collateral).toBe(moved);
  });

  it("takes dollars against the deposited bonds and leaves the rest in the wallet when they are enough", async () => {
    run("deposit", 400);
    show(<GetScreen />);
    fireEvent.change(await screen.findByTestId("get-amount"), { target: { value: "300" } });
    await goOn("get");
    await screen.findByTestId("get-submit");
    // The 400 that are locked are enough: nothing is said of the others, and it is one operation.
    expect([screen.queryByTestId("get-locked"), ahead()]).toEqual([null, []]);
    await userEvent.click(screen.getByTestId("step-back"));
    fireEvent.change(screen.getByTestId("get-amount"), { target: { value: "500" } });
    await goOn("get");
    // They are not: the other 600 are locked too, which the summary says before the press.
    expect(await text("get-locked")).toBe("1.000 bonos");
    expect(ahead()).toEqual(["Paso 1 de 2: Bloquear tus bonos como respaldo", "Paso 2 de 2: Recibir los dólares"]);
    await userEvent.click(screen.getByTestId("step-back"));
    fireEvent.change(screen.getByTestId("get-amount"), { target: { value: "300" } });
    await confirmIt("get");
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(world.position(ME)).toMatchObject({ collateral: 400n * SCALE, debt: 300n * SCALE });
    expect(world.balances(ME).bond).toBe(600n * SCALE);
  });
});

describe("what the loan says is owed", () => {
  const oldPrice = () =>
    vi.spyOn(MockClient.prototype, "price").mockImplementation(async function (this: MockClient) {
      return { ...this.world.price(), mintPrice: null, mintPriceError: "StalePrice" as const, maxLtvBps: 0 };
    });
  const all = () => {
    run("deposit", 1_000);
    world.execute(ME, { kind: "mint", user: ME, amount: 9_765_000_000n });
  };

  it.each<[string, () => unknown, string | null, string | null, string | null, string | null]>([
    ["nothing borrowed", () => run("deposit", 1_000), null, null, null, null],
    ["something owed", () => take(300), "$300,00", "$300.00", null, null],
    [
      "everything borrowed",
      all,
      "$976,50",
      "$976.50",
      "Estás al borde de tu límite. Si tus bonos pierden 2% de su valor, se podrá usar una parte para pagar tu deuda un día entero después de que alguien lo reporte. Devuelve algo para alejarte.",
      "You are at the edge of your limit. If your bonds lose 2% of their value, part of them can be used to pay your debt a whole day after somebody reports it. Pay something back to move away.",
    ],
    [
      "owed while nothing can be borrowed",
      () => {
        take(300);
        oldPrice();
        vi.spyOn(MockClient.prototype, "limit").mockResolvedValue({ maxDebt: 0n, available: 0n, overLimit: false } as never);
      },
      "$300,00",
      "$300.00",
      "Ahora no hay un precio al día, así que no se puede pedir más. Devolver sí se puede.",
      "There is no fresh price right now, so no more can be borrowed. You can still pay back.",
    ],
  ])("%s", async (_, prepare, es, en, limitEs, limitEn) => {
    prepare();
    for (const [locale, sentence, limit] of [["es", es, limitEs], ["en", en, limitEn]] as const) {
      const shown = show(<LoanScreen />, locale);
      expect(await text("main-buttons")).toBeTruthy();
      expect(screen.queryByTestId("owed")?.textContent ?? null).toBe(sentence);
      // At the edge the notice is one short sentence, and this one is behind its line. A pause has only this one, in the notice itself.
      const said = (screen.queryByTestId("limit-text") ?? (screen.queryByTestId("limit-more") === null ? screen.queryByTestId("limit-short") : null))?.textContent ?? null;
      if (limit === null) expect([said, screen.queryByTestId("limit-notice")]).toEqual([null, null]);
      else expect(said?.startsWith(limit)).toBe(true);
      shown.unmount();
    }
  });

  it.each<[string, () => unknown, string]>([
    ["nothing is owed", () => run("deposit", 1_000), "go-get"],
    ["there is more to borrow", () => take(300), "go-give-back"],
    ["a cent is left", () => { all(); world.execute(ME, { kind: "repay", user: ME, amount: 100_000n }); }, "go-give-back"],
    ["all of it is borrowed", all, "go-give-back"],
    ["less than a cent is left, which cannot be borrowed", () => { all(); world.execute(ME, { kind: "repay", user: ME, amount: 50_000n }); }, "go-give-back"],
    ["there is no price to lend at", () => { take(300); oldPrice(); vi.spyOn(MockClient.prototype, "limit").mockResolvedValue({ maxDebt: 0n, available: 0n, overLimit: false } as never); }, "go-give-back"],
  ])("has in copper borrowing with nothing owed and paying back with a debt: %s", async (_, prepare, main) => {
    prepare();
    show(<LoanScreen />, "en");
    await screen.findByTestId("main-buttons");
    const buttons = [...screen.getByTestId("main-buttons").querySelectorAll("button")];
    expect(buttons.map(({ dataset }) => dataset.testid)).toEqual(main === "go-get" ? ["go-get"] : ["go-get", "go-give-back"]);
    expect(buttons.filter(({ className }) => /(^| )bg-primary( |$)/.test(className)).map(({ dataset }) => dataset.testid)).toEqual([main]);
  });

  it("tells whoever owes a little how far the bonds are from being used, beside the figure", async () => {
    take(300);
    show(<LoanScreen />, "en");
    expect(await text("limit-calm")).toBe("You are fine. Only if your locked bonds were worth less than $326.09 could part of them be used to pay your debt, a whole day after somebody reports it.");
  });

  it("explains by the loan what else can happen at the edge of the limit", async () => {
    all();
    show(<LoanScreen />, "en");
    expect(await text("limit-text")).toContain("somebody else can already swap their dollars for some of your bonds");
    expect(await text("limit-what")).toBe("Your limit is the most you can owe: 90% of what your locked bonds are worth.");
  });
});

describe("screen 2, get", () => {
  const amount = () => screen.getByTestId<HTMLInputElement>("get-amount");

  it("refuses an amount over the limit, and does not lower it", async () => {
    show(<GetScreen />);
    await screen.findByTestId("get-amount");
    expect(await text("get-amount-hint")).toBe("Puedes pedir hasta $976,50.");
    await goOn("get");
    expect([await text("get-receive"), await text("get-owe"), await text("get-use"), await text("get-cost")]).toEqual(["$300", "$300,00", "31%", "$0,00"]);
    expect(screen.queryByTestId("get-near")).toBeNull();
    await userEvent.click(screen.getByTestId("step-back"));
    fireEvent.change(amount(), { target: { value: "5000" } });
    expect(amount().value).toBe("5000");
    expect(await text("get-amount-problem")).toBe("Es más de lo que puedes pedir: hasta $976,50.");
    expect(screen.getByTestId("get-continue").getAttribute("aria-disabled")).toBe("true");
    expect(screen.queryByTestId("get-near")).toBeNull();
    await userEvent.click(screen.getByTestId("get-amount-max"));
    expect(amount().value).toBe("976,50");
    expect(await text("get-owe")).toBe("$976,50");
    // Before it is sent, not after.
    await goOn("get");
    expect(await text("get-near")).toBe("Al borde de tu límite: si tus bonos pierden 2%, se podrá usar una parte para pagar tu deuda un día entero después de que alguien lo reporte.");
    await userEvent.click(screen.getByTestId("step-back"));
    fireEvent.change(amount(), { target: { value: "" } });
    expect(screen.getByTestId("get-continue").getAttribute("aria-disabled")).toBe("true");
  });

  it("keeps the bonds, delivers the dollars and opens the receipt", async () => {
    show(<GetScreen />);
    await confirmIt("get");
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
    await confirmIt("get");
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

  const title = () => screen.getByRole("heading", { level: 1 }).textContent;
  /** What was done, in the label over the figure: the title is one word for all of them. */
  const did = () => screen.getByTestId("receipt-amount").previousElementSibling!.textContent;

  it("finds the operation again by its transaction", async () => {
    const { hash } = take(300);
    await open(hash);
    expect(await text("receipt-amount")).toBe("$300");
    expect(await text("stamp")).toBe("Entregado");
    expect(await text("receipt-kept")).toBe("1.000 bonos");
    expect(await text("receipt-owed")).toBe("$300,00");
    expect([title(), did()]).toEqual(["Exitoso", "Pediste"]);
  });

  it("has one for bonds deposited and one for bonds withdrawn", async () => {
    const { hash } = run("deposit", 1_000);
    await open(hash);
    expect([title(), did()]).toEqual(["Exitoso", "Bloqueaste"]);
    expect(await figure("receipt-amount")).toBe("1.000 bonos");
    expect(await text("stamp")).toBe("Recibido");
    expect(await text("receipt-kept")).toBe("1.000 bonos");
    cleanup();
    await open(run("withdraw", 400).hash);
    expect([title(), did(), await figure("receipt-amount")]).toEqual(["Exitoso", "Desbloqueaste", "400 bonos"]);
    expect(await text("stamp")).toBe("Entregado");
    expect(await text("receipt-kept")).toBe("600 bonos");
  });

  it("offers the bonds, and does not move them, once nothing is owed", async () => {
    take(300);
    const part = run("repay", 100).hash;
    await open(part);
    expect([title(), did(), await text("receipt-amount")]).toEqual(["Exitoso", "Devolviste", "$100"]);
    for (const id of ["receipt-withdraw", "receipt-free"]) expect(screen.queryByTestId(id)).toBeNull();
    cleanup();
    await open(run("repay", 200).hash);
    // The title is the same word: that nothing is owed any more is said by the line about the bonds and its button.
    expect([title(), did(), await text("receipt-amount")]).toEqual(["Exitoso", "Devolviste", "$200"]);
    expect(await text("receipt-free")).toBe("Tus 1.000 bonos siguen bloqueados. Ya no respaldan nada: desbloquéalos y vuelven a tu billetera.");
    expect(screen.getByTestId("receipt-withdraw").getAttribute("href")).toBe("/withdraw");
    cleanup();
    // The first one keeps saying what it was.
    await open(part);
    expect([title(), did(), await text("receipt-amount")]).toEqual(["Exitoso", "Devolviste", "$100"]);
    for (const id of ["receipt-withdraw", "receipt-free"]) expect(screen.queryByTestId(id)).toBeNull();
    cleanup();
    await open(run("withdraw", 1_000).hash);
    expect([title(), did(), await figure("receipt-amount")]).toEqual(["Exitoso", "Desbloqueaste", "1.000 bonos"]);
    expect(screen.getByTestId("go-free").getAttribute("href")).toBe("/free");
    // What it writes says that it was on testnet, which here would not be true.
    expect(screen.queryByTestId("tell-author")).toBeNull();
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
    expect(await text("give-back-amount-hint")).toBe("Debes $300,00 y tienes $300,00 en tu billetera.");
    await goOn("give-back");
    const button = await screen.findByTestId("give-back-submit");
    expect(await text("give-back-pay")).toBe("$300");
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
    await goOn("give-back");
    const button = await screen.findByTestId("give-back-submit");
    await userEvent.click(button);
    await waitFor(() => expect(world.position(ME).debt).toBe(0n));
    // The dollars are back and the answer is not: it is still at it, the form is as it was sent, and nobody left the screen.
    expect(button.textContent).toBe("Trabajando");
    expect(await text("give-back-pay")).toBe("$300");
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
    await confirmIt("give-back");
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
    await confirmIt("give-back");
    expect((await screen.findByTestId("give-back-submit-problem")).textContent).toContain("no se movió nada");
    for (const go of [router.push, router.replace]) expect(go).not.toHaveBeenCalled();
    expect(world.position(ME)).toMatchObject({ debt: 300n * SCALE, collateral: TEST_WALLET_BONDS });
  });

  it("gives back a part, keeps the bonds and opens the receipt", async () => {
    take(300);
    show(<GiveBackScreen />);
    fireEvent.change(await screen.findByTestId("give-back-amount"), { target: { value: "100,50" } });
    expect(await text("give-back-left")).toBe("$199,50");
    await goOn("give-back");
    expect([await text("give-back-pay"), await text("give-back-left")]).toEqual(["$100,50", "$199,50"]);
    await userEvent.click(screen.getByTestId("give-back-submit"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/receipt\/sim-/)));
    expect(world.position(ME)).toMatchObject({ debt: 1_995_000_000n, collateral: TEST_WALLET_BONDS });
  });

  it("says what the bonds earned while they were kept", async () => {
    take(300);
    world.advance(2 * 24 * 3_600);
    show(<GiveBackScreen />);
    await goOn("give-back");
    await waitFor(async () => expect(await text("earned-kept")).toMatch(/^Tus bonos ganaron \$0,\d\d mientras/));
  });

  it("has nothing to give back without a debt", async () => {
    show(<GiveBackScreen />);
    expect(await text("instead-giveBack")).toContain("Si pides dólares, los devuelves aquí");
    expect(screen.queryByTestId("give-back-continue")).toBeNull();
    expect(router.replace).not.toHaveBeenCalled();
  });
});

describe("screens 5 and 6, free and refused", () => {
  it("asks for a tenth more than the limit and is refused", async () => {
    freed();
    const before = world.balances(ME).ptsi;
    show(<FreeScreen />);
    expect(await text("trap")).toBe("Con bonos que valen $1.085 se puede pedir hasta $976. Prueba pedir $1.074 y mira qué pasa.");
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
    expect(await text("release")).toBe("Desbloquear mis bonos");
    const title = () => screen.getByRole("heading", { level: 1 }).textContent;
    expect(title()).toBe("Ya no debes nada. Tus bonos siguen bloqueados.");
    expect(screen.queryByTestId("ask-too-much")).toBeNull();
    expect(screen.queryByTestId("skip")).toBeNull();
    await userEvent.click(screen.getByTestId("release"));
    expect(await screen.findByTestId("release-problem")).toBeTruthy();
    expect(title()).toBe("Ya no debes nada. Tus bonos siguen bloqueados.");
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

  it("offers to move bonds by hand on a loan that is owed, and to free them on the last screen", async () => {
    take(300);
    const loan = show(<LoanScreen />);
    fireEvent.click(await screen.findByTestId("go-adjust"));
    expect(await screen.findByTestId("go-withdraw")).toBeTruthy();
    loan.unmount();
    run("repay", 300);
    show(<RefusedScreen />);
    expect((await screen.findByTestId("go-free")).getAttribute("href")).toBe("/withdraw");
  });

  it("has nothing to say to whoever did nothing yet", async () => {
    show(<FreeScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/bonds"));
  });

  it("goes back to the account while something is owed", async () => {
    take(300);
    show(<FreeScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/bonds"));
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

  const receipt = async (mode: "testnet" | "mainnet" | "mock", account: string) => {
    loan(account);
    const { hash } = world.history().at(-1)!;
    await act(async () => {
      renderScreen(
        <Suspense>
          <ReceiptScreen params={Promise.resolve({ hash })} />
        </Suspense>,
        { backend: { ...mockBackend(world), mode, demo: null }, account, locale: "en" },
      );
    });
    expect((await screen.findByTestId("go-free")).getAttribute("href")).toBe("/free");
  };

  it("is on the receipt that ends the way through on testnet, with the account in the issue", async () => {
    await receipt("testnet", REAL);
    expect(screen.getByTestId("tell-github").textContent).toBe("Say it on GitHub");
    expect(accountsNamed(new URL(screen.getByTestId("tell-github").getAttribute("href")!).searchParams.get("body")!)).toEqual([REAL]);
  });

  it.each([["mock", REAL], ["mock", ME], ["mainnet", REAL], ["testnet", ME]] as const)("is not on that receipt in %s for %s", async (mode, account) => {
    await receipt(mode, account);
    expect(screen.queryByTestId("tell-author")).toBeNull();
    expect(screen.getByRole("main").textContent).not.toContain("GitHub");
  });

  it("is not there while the bonds are still kept", async () => {
    loan(REAL, false);
    on("testnet", REAL);
    await screen.findByTestId("release");
    expect(screen.queryByTestId("tell-author")).toBeNull();
  });
});
