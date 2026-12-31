import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CopyProvider } from "@/app/copy";
import { COPY } from "@/lib/i18n/load";
import type { Locale } from "@/lib/potosi";
import { accountsNamed } from "@/lib/tester-issue";
import { TellAuthor } from "./tell-author";

const ACCOUNT = "GCHRG75FPZY4U7SJABNFAY5G2GHD3ECH7MIN7BZJXKLNPMR3BOES7GZA";
const WORDS = {
  es: {
    ask: "¿Lo probaste y Potosí no es tuyo? Cuéntalo.",
    sentence: `Probé Potosí en la red de prueba y no soy su autor. Mi cuenta: ${ACCOUNT}`,
    copy: "Copiar",
    copied: "Copiado",
    byHand: "No se pudo copiar. Selecciona la frase y cópiala.",
    github: "Cuéntalo en GitHub",
    url: `https://github.com/aleregex/potosi/issues/new?title=Prob%C3%A9+Potos%C3%AD+en+la+red+de+prueba&body=Account%3A+${ACCOUNT}%0A%0AProb%C3%A9+Potos%C3%AD+en+la+red+de+prueba+con+esta+cuenta+y+acepto+que+me+nombren+por+mi+usuario+de+GitHub.%0A`,
    issue: ["Probé Potosí en la red de prueba", `Account: ${ACCOUNT}\n\nProbé Potosí en la red de prueba con esta cuenta y acepto que me nombren por mi usuario de GitHub.\n`],
    nothing: "Esta página no envía ni guarda nada.",
  },
  en: {
    ask: "Tried it, and you did not make it? Say so.",
    sentence: `I tried Potosí on testnet and I am not its author. My account: ${ACCOUNT}`,
    copy: "Copy",
    copied: "Copied",
    byHand: "Could not copy. Select the sentence and copy it.",
    github: "Say it on GitHub",
    url: `https://github.com/aleregex/potosi/issues/new?title=I+tried+Potos%C3%AD+on+testnet&body=Account%3A+${ACCOUNT}%0A%0AI+tried+Potos%C3%AD+on+testnet+with+this+account%2C+and+I+agree+to+be+named+by+my+GitHub+user+name.%0A`,
    issue: ["I tried Potosí on testnet", `Account: ${ACCOUNT}\n\nI tried Potosí on testnet with this account, and I agree to be named by my GitHub user name.\n`],
    nothing: "This page sends and stores nothing.",
  },
};

const show = (locale: Locale) =>
  render(
    <CopyProvider locale={locale} copy={COPY[locale]}>
      <TellAuthor account={ACCOUNT} />
    </CopyProvider>,
  );

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe.each(["es", "en"] as const)("the line for whoever is not the author, in %s", (locale) => {
  const t = WORDS[locale];

  it("copies the ready sentence with the account, and sends and keeps nothing", async () => {
    const user = userEvent.setup();
    const written = vi.spyOn(navigator.clipboard, "writeText");
    const fetched = vi.fn();
    const beacon = vi.fn();
    const request = vi.fn();
    vi.stubGlobal("fetch", fetched);
    vi.stubGlobal("XMLHttpRequest", request);
    Object.defineProperty(navigator, "sendBeacon", { value: beacon, configurable: true });
    const kept = vi.spyOn(Storage.prototype, "setItem");

    show(locale);
    expect(screen.getByText(t.ask)).toBeTruthy();
    expect(screen.getByTestId("tell-sentence").textContent).toBe(t.sentence);
    const button = screen.getByTestId("tell-copy");
    expect(button.textContent).toBe(t.copy);
    await user.click(button);
    await waitFor(() => expect(button.textContent).toBe(t.copied));
    expect(written.mock.calls).toEqual([[t.sentence]]);
    for (const sent of [fetched, beacon, request, kept]) expect(sent).not.toHaveBeenCalled();
    expect(document.cookie).toBe("");
    // No address of anybody to write to: the one link is the public page of GitHub.
    expect(screen.getByTestId("tell-author").querySelector("form")).toBeNull();
    expect([...screen.getByTestId("tell-author").querySelectorAll("a")]).toEqual([screen.getByTestId("tell-github")]);
    Reflect.deleteProperty(navigator, "sendBeacon");
  });

  it("opens GitHub in a new tab with the issue already written", () => {
    show(locale);
    const link = screen.getByTestId("tell-github");
    expect(link.textContent).toBe(t.github);
    expect(link.getAttribute("href")).toBe(t.url);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    // As GitHub reads it. No label: GitHub answers 404 to a visitor who asks for one.
    const { searchParams } = new URL(t.url);
    expect([...searchParams]).toEqual([["title", t.issue[0]], ["body", t.issue[1]]]);
    expect(accountsNamed(searchParams.get("body")!)).toEqual([ACCOUNT]);
    expect(screen.getByTestId("tell-author").textContent).toContain(t.nothing);
  });

  it.each([
    ["there is no clipboard", undefined],
    ["the browser refuses", { writeText: () => Promise.reject(new Error("denied")) }],
  ])("selects the sentence when %s", async (_, clipboard) => {
    const user = userEvent.setup();
    vi.spyOn(navigator, "clipboard", "get").mockReturnValue(clipboard as unknown as Clipboard);
    show(locale);
    await user.click(screen.getByTestId("tell-copy"));
    expect((await screen.findByRole("status")).textContent).toBe(t.byHand);
    expect(window.getSelection()!.toString()).toBe(t.sentence);
    expect(screen.getByTestId("tell-copy").textContent).toBe(t.copy);
  });
});
