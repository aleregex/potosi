import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CopyProvider } from "@/app/copy";
import { COPY } from "@/lib/i18n/load";
import type { Locale } from "@/lib/potosi";
import { TellAuthor } from "./tell-author";

const ACCOUNT = "GCHRG75FPZY4U7SJABNFAY5G2GHD3ECH7MIN7BZJXKLNPMR3BOES7GZA";
const WORDS = {
  es: {
    ask: "¿Lo probaste y no eres el autor? Avísale.",
    sentence: `Probé Potosí en la red de prueba y no soy su autor. Mi cuenta: ${ACCOUNT}`,
    copy: "Copiar",
    copied: "Copiado",
    byHand: "No se pudo copiar. Selecciona la frase y cópiala.",
  },
  en: {
    ask: "Tried it and are not the author? Tell him.",
    sentence: `I tried Potosí on testnet and I am not its author. My account: ${ACCOUNT}`,
    copy: "Copy",
    copied: "Copied",
    byHand: "Could not copy. Select the sentence and copy it.",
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
    // No address of anybody to write to.
    expect(screen.getByTestId("tell-author").querySelector("a, form")).toBeNull();
    Reflect.deleteProperty(navigator, "sendBeacon");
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
