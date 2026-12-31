import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PollarQuestion } from "@/app/ui/pollar-question";
import { AccountGate } from "@/app/ui/account-gate";
import { COPY } from "@/lib/i18n/load";
import {
  MockClient,
  MockWorld,
  PotosiError,
  SCALE,
  TEST_WALLET_BONDS,
  mockBackend,
  type Backend,
  type ErrorName,
  type Locale,
  type PollarAccess,
  type PollarQuestion as Question,
  type PollarSession,
  type PollarSignIn,
  type PollarStep,
} from "@/lib/potosi";
import { confirmIt, goOn, renderScreen } from "@/tests/render";
import { EnterScreen } from "./enter-screen";
import { LoginScreen } from "./login-screen";
import { agreementEnds } from "./agreed";
import { LoanScreen } from "./loan-screen";
import { MoveScreen } from "./move-screen";
import { SettingsScreen } from "./settings-screen";
import { PageProgress } from "./progress";

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ usePathname: () => "/login", useRouter: () => router }));

const ME = "visitor-1";
const LOCALES = ["es", "en", "pt"] as const;
let world: MockWorld;

beforeEach(() => {
  vi.restoreAllMocks();
  router.push.mockClear();
  router.replace.mockClear();
  window.sessionStorage.clear();
  world = new MockWorld();
  world.faucet(ME, TEST_WALLET_BONDS);
});

/** Pollar as the app sees it, answering when the test says so. */
function standIn(way?: PollarSession["way"]) {
  let session: PollarSession | null = way ? { address: ME, way } : null;
  let settle: { step: (step: PollarStep) => void; pass: () => Promise<void>; fail: (name: ErrorName) => Promise<void> };
  let ask: (asking: boolean) => void = () => {};
  let question: (asked: Question | null) => void = () => {};
  let end = () => {};
  const pollar = {
    load: vi.fn(async () => {}),
    wallets: vi.fn(async () => [{ id: "kit-freighter", name: "Freighter", icon: "" }]),
    signIn: vi.fn(
      (what: PollarSignIn, onStep?: (step: PollarStep) => void) =>
        new Promise<string>((resolve, reject) => {
          settle = {
            step: (step) => act(() => onStep?.(step)),
            pass: () =>
              act(async () => {
                session = { address: ME, way: what.way };
                resolve(ME);
              }),
            fail: (name) => act(async () => reject(new PotosiError(name))),
          };
        }),
    ),
    cancel: vi.fn(),
    signOut: vi.fn(async () => void (session = null)),
    current: () => session,
    onAsk: (listener) => ((ask = listener), () => {}),
    onQuestion: (listener) => ((question = listener), () => {}),
    onEnd: (listener) => ((end = listener), () => {}),
  } satisfies PollarAccess;
  const backend: Backend = { ...mockBackend(world), mode: "testnet", demo: null, restore: () => session?.address ?? null, pollar };
  return {
    pollar,
    backend,
    settle: () => settle,
    ask: (asking: boolean) => act(() => ask(asking)),
    question: (asked: Question | null) => act(() => question(asked)),
    end: () =>
      act(() => {
        session = null;
        end();
      }),
  };
}

function login(locale: Locale = "en") {
  const at = standIn();
  renderScreen(<LoginScreen />, { backend: at.backend, account: null, locale });
  return at;
}
const press = (id: string) => userEvent.click(screen.getByTestId(id));
const entries = () =>
  screen
    .getAllByRole("button")
    .map(({ dataset }) => dataset.testid)
    .filter((id) => id?.startsWith("enter-"));

describe("where one enters, with a key of Pollar's", () => {
  it.each(LOCALES)("offers Google first, then a wallet and a passkey alike, and entering without them, in %s", (locale) => {
    login(locale);
    const t = COPY[locale].login;
    expect(entries()).toEqual(["enter-google", "enter-wallets", "enter-passkeys", "enter-test"]);
    expect(["enter-google", "enter-wallets", "enter-passkeys", "enter-test"].map((id) => screen.getByTestId(id).textContent)).toEqual([t.google, t.wallet, t.passkey, t.without]);
    expect(screen.getByTestId("enter-google").className).toContain("bg-primary");
    expect(screen.getByTestId("enter-wallets").className).toBe(screen.getByTestId("enter-passkeys").className);
    expect(screen.getByRole("main").textContent).toContain(t.apart);
    // The app's own wallet and passkey are other accounts, and are not offered beside these.
    for (const id of ["enter-own", "enter-wallet", "enter-passkey"]) expect(screen.queryByTestId(id)).toBeNull();
  });

  it("loads what Google's window needs before the press, and only here", () => {
    expect(login().pollar.load).toHaveBeenCalled();
    const landing = standIn();
    renderScreen(<EnterScreen />, { backend: landing.backend, account: null });
    expect(landing.pollar.load).not.toHaveBeenCalled();
  });

  it("tells each step of Google and opens the account", async () => {
    const { pollar, settle } = login();
    await press("enter-google");
    expect(pollar.signIn.mock.calls[0][0]).toEqual({ way: "google" });
    const t = COPY.en.login;
    const now = () => screen.getByTestId("login-now").textContent;
    expect(now()).toBe(t.now.opening);
    settle().step("google");
    expect(now()).toBe(t.now.google);
    settle().step("creating");
    expect(now()).toBe(t.now.creating);
    await settle().pass();
    expect(now()).toBe(t.now.entering);
    // There is an account already: nothing is left to cancel.
    expect(screen.queryByTestId("login-cancel")).toBeNull();
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/account"));
    // It is not taken there twice, nor can the ways in be pressed again meanwhile.
    expect(router.replace).not.toHaveBeenCalled();
    expect(screen.getByTestId("enter-google").closest("[inert]")).toBeTruthy();
  });

  it("covers the whole page while somebody enters, takes the keyboard, and gives the page back when it fails", async () => {
    const { settle } = login();
    const page = screen.getByTestId("login-page");
    expect(page.hasAttribute("inert")).toBe(false);
    expect(screen.queryByTestId("entering")).toBeNull();
    await press("enter-google");
    const over = screen.getByTestId<HTMLDialogElement>("entering");
    expect(over.open).toBe(true);
    expect(page.hasAttribute("inert")).toBe(true);
    // The header, the picture and every button are in what cannot be reached, and the line that says so is not.
    for (const part of [screen.getByTestId("header-controls"), screen.getByRole("main", { hidden: true }), screen.getByTestId("enter-test")]) expect(page.contains(part)).toBe(true);
    expect(page.contains(over)).toBe(false);
    expect(over.contains(document.activeElement)).toBe(true);
    const line = within(over).getByRole("status");
    expect([line.textContent, line.getAttribute("aria-live")]).toEqual([COPY.en.login.now.opening, "polite"]);
    await settle().fail("SignInCancelled");
    expect(screen.queryByTestId("entering")).toBeNull();
    expect(page.hasAttribute("inert")).toBe(false);
    expect(screen.getByTestId("login").contains(document.activeElement)).toBe(true);
    expect(screen.getByTestId("login-again")).toBeTruthy();
  });

  it("covers the page for a test account too, which cannot be cancelled, and Esc does not take it away", async () => {
    const at = standIn();
    let pass = () => {};
    const enter: Backend["enter"] = async (bonds, onStep) => {
      onStep?.("creating");
      await new Promise<void>((resolve) => (pass = resolve));
      return mockBackend(world).enter(bonds);
    };
    renderScreen(<LoginScreen />, { backend: { ...at.backend, enter }, account: null });
    await press("enter-test");
    expect(screen.getByTestId("login-now").textContent).toBe(COPY.en.enter.now.creating);
    expect(screen.queryByTestId("login-cancel")).toBeNull();
    fireEvent(screen.getByTestId("entering"), new Event("cancel", { cancelable: true }));
    expect(screen.getByTestId<HTMLDialogElement>("entering").open).toBe(true);
    expect(screen.getByTestId("login-page").hasAttribute("inert")).toBe(true);
    await act(async () => pass());
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/account"));
  });

  it("cancels with Esc what its button cancels", async () => {
    const { pollar } = login();
    await press("enter-google");
    fireEvent(screen.getByTestId("entering"), new Event("cancel", { cancelable: true }));
    expect(pollar.cancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("entering")).toBeNull();
    expect(entries()).toHaveLength(4);
  });

  it("says that it is opening the account of whoever is in already, over the page", async () => {
    renderScreen(<LoginScreen />, { backend: standIn("google").backend, account: ME });
    expect(screen.getByTestId("login-now").textContent).toBe(COPY.en.login.now.entering);
    expect(screen.getByTestId("login-page").hasAttribute("inert")).toBe(true);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/account"));
  });

  it("says that the service does not answer, and lets one try again or enter without it", async () => {
    const { pollar, settle } = login();
    await press("enter-google");
    await settle().fail("SignInUnavailable");
    expect(screen.getByRole("alert").textContent).toContain(COPY.en.errors.SignInUnavailable);
    await press("login-again");
    expect(pollar.signIn).toHaveBeenCalledTimes(2);
    await settle().fail("SignInUnavailable");
    await press("login-other");
    await press("enter-test");
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/account"));
  });

  it.each(["SignInCancelled", "PasskeyCancelled", "WalletDeclined"] as const)("is calm about %s", async (name) => {
    const { settle } = login();
    await press("enter-google");
    await settle().fail(name);
    expect(screen.getByRole("alert").textContent).toBe(COPY.en.login.cancelled + COPY.en.login.cancelledText);
    expect(screen.getByTestId("mark").dataset.mark).toBe("cancelled");
  });

  it("can be cancelled, and what comes of it later is not shown", async () => {
    const { pollar, settle } = login();
    await press("enter-google");
    await press("login-cancel");
    expect(pollar.cancel).toHaveBeenCalled();
    await settle().fail("SignInCancelled");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(entries()).toHaveLength(4);
  });

  it("lists the wallets of the browser, and says when there is none", async () => {
    const { pollar } = login();
    pollar.wallets.mockResolvedValueOnce([]);
    await press("enter-wallets");
    expect((await screen.findByTestId("login-no-wallet")).textContent).toBe(COPY.en.errors.WalletMissing);
    await press("login-look-again");
    await userEvent.click(await screen.findByTestId("login-wallet-kit-freighter"));
    expect(pollar.signIn.mock.calls[0][0]).toEqual({ way: "wallet", id: "kit-freighter" });
  });

  it("asks whether there is a passkey already, because a new one is a new account", async () => {
    const { pollar } = login();
    await press("enter-passkeys");
    expect(screen.getByRole("main").textContent).toContain(COPY.en.login.passkeys.note);
    await press("enter-passkey-have");
    expect(pollar.signIn.mock.calls[0][0]).toEqual({ way: "passkey", create: false });
    await press("login-cancel");
    await press("enter-passkeys");
    await press("enter-passkey-create");
    expect(pollar.signIn.mock.calls[1][0]).toEqual({ way: "passkey", create: true });
  });

  it("is where the other pages send who has no account", () => {
    renderScreen(<AccountGate intro={null}>{() => null}</AccountGate>, { backend: standIn().backend, account: null });
    expect(screen.getByTestId("gate-login").getAttribute("href")).toBe("/login");
  });
});

describe("an account that came in through Pollar", () => {
  // Some of these leave an operation that never ends.
  beforeEach(() => {
    vi.restoreAllMocks();
    agreementEnds();
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  const inside = (way: PollarSession["way"], ui = <SettingsScreen />, locale: Locale = "en") => {
    const at = standIn(way);
    renderScreen(
      <>
        {ui}
        <PollarQuestion />
      </>,
      { backend: at.backend, account: ME, locale },
    );
    return at;
  };

  it.each(["google", "wallet", "passkey"] as const)("says where the dollars are and who holds the key: %s", async (way) => {
    inside(way);
    fireEvent.click(await screen.findByTestId("settings-profile"));
    const { through, custody, where } = COPY.en.money;
    expect((await screen.findByTestId("account-custody")).textContent).toBe(`${through} ${custody[way]}`);
    // In the profile, and not on the page.
    expect(screen.getByTestId("sheet").contains(screen.getByTestId("account-custody"))).toBe(true);
    expect(screen.getByTestId("profile-address").textContent).toBe(ME);
    // A session of before the names were kept does not have the one of its wallet.
    expect(screen.getByTestId("held-where").textContent).toBe(way === "wallet" ? where.wallet : where.potosi);
  });

  it("leaves Pollar too when it leaves the account, with no warning that it is lost", async () => {
    const { pollar } = inside("google");
    fireEvent.click(await within(screen.getByRole("main")).findByTestId("leave"));
    const confirm = screen.queryByTestId("leave-confirm");
    if (confirm) fireEvent.click(confirm);
    await waitFor(() => expect(pollar.signOut).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
  });

  it("goes back to where one enters, and says so, when the session ends by itself", async () => {
    const { end } = inside("google");
    await screen.findByTestId("settings-theme");
    end();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login"));
  });

  it("is told so there", async () => {
    const at = standIn("google");
    renderScreen(<LoginScreen />, { backend: at.backend, account: ME });
    at.end();
    expect((await screen.findByTestId("login-ended")).textContent).toBe(COPY.en.login.ended);
  });

  /** What the summary says of who will ask for a yes. */
  let said: string | null = null;

  /** Sends a deposit that never ends, and gives what is said meanwhile. */
  async function sending(way: PollarSession["way"]) {
    // The loan offers to move bonds by hand while something is owed.
    world.execute(ME, { kind: "deposit", user: ME, amount: 100n * SCALE });
    world.execute(ME, { kind: "mint", user: ME, amount: 10n * SCALE });
    vi.spyOn(MockClient.prototype, "submit").mockImplementation(() => new Promise(() => {}));
    const at = inside(way, <PageProgress><LoanScreen /></PageProgress>);
    await userEvent.click(await screen.findByTestId("go-adjust"));
    await userEvent.click(await screen.findByTestId("go-deposit"));
    fireEvent.change(await screen.findByTestId("deposit-amount"), { target: { value: "400" } });
    await goOn("deposit");
    said = screen.queryByTestId("one-signature")?.textContent ?? null;
    await press("deposit-submit");
    return at;
  }

  it("is told that it is on its way, where nobody has to approve it", async () => {
    await sending("google");
    expect(said).toBeNull();
    expect(screen.getByTestId("progress-hint").textContent).toBe(COPY.en.progress.states.network);
  });

  it("is told on the summary, before the press, that the fingerprint will be asked", async () => {
    await sending("passkey");
    expect(said).toBe(COPY.en.progress.passkeyAsk);
    expect(screen.getByTestId("progress").textContent).not.toContain(COPY.en.progress.passkeyAsk);
  });

  it("is told to confirm in the wallet only when the key is in one", async () => {
    const { ask } = await sending("wallet");
    expect(said).toBe(COPY.en.progress.one);
    expect(screen.queryByTestId("progress-ask")).toBeNull();
    ask(true);
    expect(screen.getByTestId("progress-ask").textContent).toBe(COPY.en.progress.ask);
    ask(false);
    expect(screen.queryByTestId("progress-ask")).toBeNull();
  });

  const asked = (passkey = true) => ({ passkey, yes: vi.fn(), no: vi.fn() });
  const dialog = () => screen.getByTestId<HTMLDialogElement>("pollar-question");

  it.each(["google", "passkey"] as const)("says yes to Pollar with the one press on the summary, once for its one signature, and asks for any other: %s", async (way) => {
    const { question } = await sending(way);
    const own = asked(way === "passkey");
    question(own);
    expect([own.yes.mock.calls.length, own.no.mock.calls.length, dialog().open]).toEqual([1, 0, false]);
    question(null);
    // What was on the summary is one signature. A second one was not there.
    const other = asked();
    question(other);
    expect([other.yes.mock.calls.length, dialog().open]).toEqual([0, true]);
    await press("pollar-question-yes");
    expect(other.yes).toHaveBeenCalledTimes(1);
  });

  it("says no yes that is left over once the operation ended", async () => {
    world.execute(ME, { kind: "deposit", user: ME, amount: 100n * SCALE });
    const { question } = inside("passkey", <MoveScreen kind="withdraw" />);
    await confirmIt("withdraw");
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/receipt\//)));
    const late = asked();
    question(late);
    expect([late.yes.mock.calls.length, dialog().open]).toEqual([0, true]);
  });

  it("does not take going on to the summary for a yes", async () => {
    world.execute(ME, { kind: "deposit", user: ME, amount: 100n * SCALE });
    const { question } = inside("passkey", <MoveScreen kind="withdraw" />);
    await goOn("withdraw");
    const early = asked();
    question(early);
    expect([early.yes.mock.calls.length, dialog().open]).toEqual([0, true]);
  });

  it("answers any other question of Pollar's in the app's own sheet, and closing it is a no", async () => {
    const { question } = inside("passkey");
    const one = asked();
    question(one);
    expect(dialog().open).toBe(true);
    expect(dialog().textContent).toContain(COPY.en.progress.confirm.passkey);
    expect(one.yes).not.toHaveBeenCalled();
    await press("pollar-question-yes");
    expect(one.yes).toHaveBeenCalledTimes(1);
    fireEvent(dialog(), new Event("cancel", { cancelable: true }));
    expect(one.no).toHaveBeenCalledTimes(1);
    question(null);
    expect(dialog().open).toBe(false);
  });
});
