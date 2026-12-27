import { screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CopyProvider } from "@/app/copy";
import { PotosiProvider } from "@/app/potosi-provider";
import { PriceNote } from "@/app/price/price-note";
import { COPY } from "@/lib/i18n/load";
import { MockClient, MockWorld, PotosiError, exampleStatement, formatMoney, type PriceInfo } from "@/lib/potosi";
import { renderScreen } from "@/tests/render";
import { EnterScreen } from "./enter-screen";
import { priceToShow } from "./price";

vi.mock("next/cache", () => ({ cacheLife: () => {} }));
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: () => {}, replace: () => {} }) }));
afterEach(() => vi.unstubAllEnvs());

const price = (): Promise<PriceInfo> => new MockClient(new MockWorld(), "").price();

describe("the price read on the server", () => {
  it("is the network's own on testnet, and none when it does not answer", async () => {
    vi.stubEnv("NEXT_PUBLIC_POTOSI_MODE", "testnet");
    const read = await price();
    expect(await priceToShow(async () => read)).toBe(read);
    const failing = async () => {
      throw new PotosiError("NetworkUnavailable");
    };
    expect(await priceToShow(failing)).toBeNull();
  });

  it("is the start of the simulation there, without a network", async () => {
    vi.stubEnv("NEXT_PUBLIC_POTOSI_MODE", "mock");
    const unused = vi.fn();
    expect(await priceToShow(unused)).toEqual(await price());
    expect(unused).not.toHaveBeenCalled();
  });
});

describe.each(["es", "en"] as const)("without scripts, in %s", (locale) => {
  const html = (shown: PriceInfo | null) =>
    renderToString(
      <CopyProvider locale={locale} copy={COPY[locale]}>
        <PotosiProvider>
          <EnterScreen price={shown} />
        </PotosiProvider>
      </CopyProvider>,
    );

  it("the first screen has the figures of its example", async () => {
    const shown = await price();
    const { value, available } = exampleStatement(shown);
    for (const amount of [value, available]) expect(html(shown)).toContain(formatMoney(amount, locale));
    expect(html(null)).not.toContain(formatMoney(value, locale));
  });
});

describe("the note under the price page", () => {
  it("gives the figures that the server read, with their time", async () => {
    renderScreen(<PriceNote price={await price()} simulated={false} />, { account: null });
    const text = screen.getByTestId("price-note-figures").textContent;
    for (const said of ["Stellar testnet", "December 18, 2026, 22:00 UTC", "Official value: $1.0850000", "Limit: 90%"]) expect(text).toContain(said);
  });

  it("gives none when nothing was read or there is no price", async () => {
    const { unmount } = renderScreen(<PriceNote price={null} simulated={false} />, { account: null });
    expect(screen.queryByTestId("price-note-figures")).toBeNull();
    expect(screen.getByTestId("price-note-unread")).toBeTruthy();
    unmount();
    renderScreen(<PriceNote price={{ ...(await price()), mintPrice: null, oracleMedian: null }} simulated={false} />, { account: null });
    expect(screen.getByTestId("price-note-figures").textContent).toContain("none, so no new dollars can be taken");
  });
});
