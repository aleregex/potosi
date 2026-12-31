import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CopyProvider } from "@/app/copy";
import { PotosiProvider } from "@/app/potosi-provider";
import { COPY } from "@/lib/i18n/load";
import { MockWorld, PotosiError, mockBackend, type Backend, type EntryStep, type Locale } from "@/lib/potosi";
import { renderScreen } from "@/tests/render";
import { EnterScreen } from "./enter-screen";
import { LoginScreen } from "./login-screen";

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => router }));
beforeEach(() => router.push.mockClear());

const LOCALES = ["es", "en"] as const;
const WAYS = {
  es: { "enter-test": "Empezar con una cuenta de prueba", "enter-wallet": "Conectar mi billetera", "enter-passkey": "Entrar con tu huella o tu rostro" },
  en: { "enter-test": "Start with a test account", "enter-wallet": "Connect my wallet", "enter-passkey": "Enter with your fingerprint or face" },
};
const PROGRESS = {
  es: {
    idle: "Con dinero de prueba y sin registro.",
    creating: "Paso 1 de 2: creando tu cuenta en la red de prueba.",
    confirming: "Paso 2 de 2: tu cuenta ya está creada. Esperamos a que la red la muestre.",
    retrying: "La red de prueba no pudo crear tu cuenta. Lo intentamos otra vez.",
    failed: "No pudimos crear tu cuenta: el servicio de la red de prueba que las crea no respondió. Lo intentamos dos veces y no se movió nada.",
    retry: "Intentar de nuevo",
  },
  en: {
    idle: "With test money and no sign-up.",
    creating: "Step 1 of 2: creating your account on the test network.",
    confirming: "Step 2 of 2: your account is created. Waiting for the network to show it.",
    retrying: "The test network could not create your account. Trying once more.",
    failed: "We could not create your account: the test network's service that creates them did not answer. We tried twice and nothing moved.",
    retry: "Try again",
  },
};
const ways = () =>
  Object.fromEntries(
    screen
      .getAllByRole("button", { hidden: true })
      .filter(({ dataset }) => dataset.testid?.startsWith("enter-"))
      .map(({ dataset, textContent }) => [dataset.testid, textContent]),
  );

/** Testnet whose account service answers when the test says so. */
function controlled(locale: Locale) {
  const mock = mockBackend(new MockWorld());
  const tries: Array<{ step: (step: EntryStep) => void; pass: () => void; fail: () => void }> = [];
  const enter = vi.fn(async (bonds?: bigint, onStep?: (step: EntryStep) => void) => {
    onStep?.("creating");
    await new Promise<void>((resolve, reject) =>
      tries.push({ step: (step) => onStep?.(step), pass: resolve, fail: () => reject(new PotosiError("NetworkUnavailable")) }),
    );
    return mock.enter(bonds);
  });
  const wallet = { networkName: "Testnet", connect: async () => "", disconnect: () => {}, current: () => null };
  const backend: Backend = { ...mock, mode: "testnet", demo: null, wallet, enter };
  renderScreen(<LoginScreen />, { backend, account: null, locale });
  return { tries, enter, line: () => screen.getByTestId("enter-progress").textContent, button: () => screen.getByTestId("enter-test") };
}

describe.each(LOCALES)("the three ways in, in %s", (locale) => {
  it("are offered on testnet, the test account first", () => {
    controlled(locale);
    expect(Object.entries(ways())).toEqual(Object.entries(WAYS[locale]));
  });

  it("are shown in the simulation, where only the first works", () => {
    renderScreen(<LoginScreen />, { world: new MockWorld(), account: null, locale });
    expect(Object.entries(ways())).toEqual(Object.entries(WAYS[locale]));
    expect(screen.getByTestId("enter-test").getAttribute("aria-disabled")).toBeNull();
    for (const id of ["enter-wallet", "enter-passkey"]) expect(screen.getByTestId(id).getAttribute("aria-disabled")).toBe("true");
  });

  it("are in the HTML of the server, and the landing's headline and three answers in its own", () => {
    const html = (screen: ReactElement) =>
      renderToString(
        <CopyProvider locale={locale} copy={COPY[locale]}>
          <PotosiProvider>{screen}</PotosiProvider>
        </CopyProvider>,
      );
    const t = COPY[locale].enter;
    const [landing, login] = [html(<EnterScreen />), html(<LoginScreen />)];
    for (const text of [t.title, t.begin, ...Object.values(t.questions).map(({ title }) => title), t.questions.yield.text, ...t.questions.yield.also, t.questions.cost.text]) expect(landing).toContain(text);
    for (const text of [COPY[locale].login.title, t.own, ...Object.values(WAYS[locale])]) expect(login).toContain(text);
  });
});

describe.each(LOCALES)("one tap, in %s", (locale) => {
  const t = PROGRESS[locale];

  it("tells each step and opens the account", async () => {
    const { tries, enter, line, button } = controlled(locale);
    expect(line()).toBe(t.idle);
    await userEvent.click(button());
    expect(button().getAttribute("aria-busy")).toBe("true");
    expect(line()).toBe(t.creating);
    act(() => tries[0].step("confirming"));
    expect(line()).toBe(t.confirming);
    await act(async () => tries[0].pass());
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/account"));
    expect(enter).toHaveBeenCalledTimes(1);
    expect(enter.mock.calls[0][0]).toBe(0n);
  });

  it("tries once more by itself", async () => {
    const { tries, line, button } = controlled(locale);
    await userEvent.click(button());
    await act(async () => tries[0].fail());
    expect(line()).toBe(t.retrying);
    expect(screen.queryByRole("alert")).toBeNull();
    await waitFor(() => expect(tries).toHaveLength(2), { timeout: 4_000 });
    expect(line()).toBe(t.retrying);
    await act(async () => tries[1].pass());
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/account"));
  });

  it("says what failed after the second try, and a new press starts again", async () => {
    const { tries, line, button } = controlled(locale);
    await userEvent.click(button());
    await act(async () => tries[0].fail());
    await waitFor(() => expect(tries).toHaveLength(2), { timeout: 4_000 });
    await act(async () => tries[1].fail());
    expect((await screen.findByRole("alert")).textContent).toBe(t.failed);
    expect(button().textContent).toBe(t.retry);
    expect(line()).toBe(t.idle);
    expect(router.push).not.toHaveBeenCalled();
    await userEvent.click(button());
    expect(screen.queryByRole("alert")).toBeNull();
    await act(async () => tries[2].pass());
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/account"));
  });
});

it("does not lose a press that comes before the app has loaded", async () => {
  window.sessionStorage.clear();
  // Without a world or a backend the provider loads its own, after the first render.
  render(
    <CopyProvider locale="en" copy={COPY.en}>
      <PotosiProvider>
        <LoginScreen />
      </PotosiProvider>
    </CopyProvider>,
  );
  fireEvent.click(screen.getByTestId("enter-test"));
  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/account"));
});
