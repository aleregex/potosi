import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MockClient, MockWorld, TEST_WALLET_BONDS, mockBackend, type Locale, type PriceInfo } from "@/lib/potosi";
import { COPY } from "@/lib/i18n/load";
import { renderScreen } from "@/tests/render";
import { BondsScreen } from "./bonds-screen";
import { EnterScreen } from "./enter-screen";
import { GetScreen } from "./get-screen";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const ME = "visitor-1";
const HOUR = 3_600;
let world: MockWorld;
/** How old the readings on "testnet" are. */
let age: number;
/** What the route answers, and what each answer does. */
let route: ReturnType<typeof vi.fn>;

beforeEach(() => {
  world = new MockWorld();
  world.faucet(ME, TEST_WALLET_BONDS);
  age = 0;
  const price = MockClient.prototype.price;
  vi.spyOn(MockClient.prototype, "price").mockImplementation(async function (this: MockClient): Promise<PriceInfo> {
    const info = await price.call(this);
    const gone = age > 12 * HOUR;
    return {
      ...info,
      oracles: info.oracles.map((oracle) => ({ ...oracle, timestamp: info.now - age })),
      ...(gone ? { oracleMedian: null, mintPrice: null, mintPriceError: "NotEnoughOracles" as const } : {}),
    };
  });
  route = vi.fn(async () => {
    age = 0;
    return new Response('{"status":"updated"}');
  });
  vi.stubGlobal("fetch", route);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const testnet = () => ({ ...mockBackend(world), mode: "testnet" as const, demo: null });
const enter = (locale: Locale = "en") => renderScreen(<EnterScreen />, { backend: testnet(), account: null, locale });
const get = () => renderScreen(<GetScreen />, { backend: testnet(), account: ME });

describe("prices that are being updated", () => {
  it.each(["en", "es"] as const)("says so in %s, without holding back the first screen, and then goes away", async (locale) => {
    age = 13 * HOUR;
    let finish = () => {};
    route.mockImplementation(() => new Promise((resolve) => (finish = () => ((age = 0), resolve(new Response("{}"))))));
    enter(locale);
    expect((await screen.findByTestId("prices-updating")).textContent).toBe(COPY[locale].prices.updating);
    // One quiet line, with neither a box nor anything to press.
    const line = screen.getByTestId("prices-updating");
    expect(line.getAttribute("role")).toBe("status");
    expect(line.className).not.toMatch(/border|bg-|sr-only/);
    expect(line.childElementCount).toBe(0);
    expect(screen.getByTestId("enter-start").getAttribute("href")).toBe("/login");
    await waitFor(() => expect(route).toHaveBeenCalledTimes(1));
    finish();
    await waitFor(() => expect(screen.queryByTestId("prices-updating")).toBeNull());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("asks with nothing in the request", async () => {
    age = HOUR + 1;
    enter();
    await waitFor(() => expect(route).toHaveBeenCalledTimes(1));
    const [url, init] = route.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/prices");
    expect(Object.keys(init).sort()).toEqual(["method", "signal"]);
  });

  it("asks nothing at 60 minutes, nor in the simulation", async () => {
    age = HOUR;
    enter();
    await waitFor(() => expect(screen.getByTestId("enter-rate").textContent).toBe("Your bonds earn 2.92% a year."));
    age = 13 * HOUR;
    renderScreen(<EnterScreen />, { world, account: null });
    await waitFor(() => expect(screen.getAllByTestId("enter-rate")[1].textContent).toBe("Your bonds earn 2.92% a year."));
    expect(route).not.toHaveBeenCalled();
  });

  it("holds back Get dollars only while there is no price", async () => {
    age = 13 * HOUR;
    let finish = () => {};
    route.mockImplementation(() => new Promise((resolve) => (finish = () => ((age = 0), resolve(new Response("{}"))))));
    get();
    expect((await screen.findByTestId("prices-updating")).className).not.toMatch(/border|bg-|sr-only/);
    expect(screen.queryByTestId("get-continue")).toBeNull();
    await waitFor(() => expect(route).toHaveBeenCalled());
    finish();
    // The proposed amount is the one of the new price.
    await waitFor(() => expect(screen.getByTestId("get-owe").textContent).toBe("$300.00"));
    expect(route).toHaveBeenCalledTimes(1);
  });

  it("lets the visitor go on while the old readings still count", async () => {
    age = HOUR + 60;
    route.mockImplementation(async () => new Response("{}", { status: 502 }));
    get();
    expect((await screen.findByTestId("prices-late")).textContent).toContain(COPY.en.prices.late);
    expect(screen.getByTestId("get-continue").getAttribute("aria-disabled")).toBeNull();
  });

  it("is asked for from the account screen too, which shows only what went wrong", async () => {
    age = 13 * HOUR;
    let fail = () => {};
    route.mockImplementation(() => new Promise((resolve) => (fail = () => resolve(new Response("{}", { status: 503 })))));
    renderScreen(<BondsScreen />, { backend: testnet(), account: ME });
    await waitFor(() => expect(route).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("prices-updating").className).toBe("sr-only");
    expect(screen.queryByTestId("not-now")).toBeNull();
    fail();
    expect((await screen.findByTestId("prices-late")).textContent).toContain(COPY.en.prices.failed);
    expect(screen.getByTestId("prices-retry")).toBeTruthy();
    expect(screen.getByTestId("not-now")).toBeTruthy();
  });
});

describe("prices that could not be updated", () => {
  it.each([
    ["the route is off", async () => new Response('{"status":"unavailable"}', { status: 503 })],
    ["the network fails", async () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("offers another try and the recorded loan when %s, and no raw error", async (_case, answer) => {
    age = 13 * HOUR;
    route.mockImplementationOnce(answer as () => Promise<Response>);
    get();
    const notice = await screen.findByTestId("prices-late");
    expect(notice.textContent).toBe(`${COPY.en.prices.failed}${COPY.en.common.retry}${COPY.en.prices.recorded}`);
    expect(screen.getByTestId("prices-recorded").getAttribute("href")).toBe("/proof");
    // It is not asked again by itself for the same readings.
    expect(route).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByTestId("prices-retry"));
    await screen.findByTestId("get-continue");
    expect(route).toHaveBeenCalledTimes(2);
  });
});
