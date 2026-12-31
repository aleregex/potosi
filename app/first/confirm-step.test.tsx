import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { COPY } from "@/lib/i18n/load";
import { MockWorld, SCALE, TEST_WALLET_BONDS, type Backend, type PollarSession } from "@/lib/potosi";
import { mockBackend } from "@/lib/potosi/backend";
import { confirmIt, goOn, renderScreen } from "@/tests/render";
import { BuyScreen } from "./buy-screen";
import { ExitSheet } from "./exit-sheet";
import { GetScreen } from "./get-screen";
import { GiveBackScreen } from "./give-back-screen";
import { MoveScreen } from "./move-screen";
import { SellSheet } from "./sell-sheet";
import { SendSheet } from "./send-sheet";

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ usePathname: () => "/account", useRouter: () => router }));

const ME = "visitor-1";
/** An address of the network, which the forms ask for outside the simulation. */
const TO = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
let world: MockWorld;

beforeEach(() => {
  router.push.mockClear();
  router.replace.mockClear();
  window.sessionStorage.clear();
  window.localStorage.clear();
  world = new MockWorld();
  // Something for each of them: free bonds, locked bonds, dollars, a debt and test USDC.
  world.faucet(ME, TEST_WALLET_BONDS);
  world.usdcFaucet(ME, 1_000n * SCALE);
  world.execute(ME, { kind: "deposit", user: ME, amount: 600n * SCALE });
  world.execute(ME, { kind: "mint", user: ME, amount: 100n * SCALE });
  world.faucet(TO, SCALE);
});

const FORMS: Array<[string, ReactElement]> = [
  ["buy", <BuyScreen key="buy" />],
  ["sell", <SellSheet key="sell" />],
  ["get", <GetScreen key="get" />],
  ["give-back", <GiveBackScreen key="give-back" />],
  ["deposit", <MoveScreen key="deposit" kind="deposit" />],
  ["withdraw", <MoveScreen key="withdraw" kind="withdraw" />],
  ["send", <SendSheet key="send" />],
  ["exit", <ExitSheet key="exit" />],
];

const pollar = (way: PollarSession["way"]): Backend["pollar"] => ({
  load: async () => {},
  wallets: async () => [],
  signIn: async () => ME,
  cancel: () => {},
  signOut: async () => {},
  current: () => ({ address: ME, way }),
  onAsk: () => () => {},
  onQuestion: () => () => {},
  onEnd: () => () => {},
});
const ACCOUNTS: Array<[string, () => Partial<Backend>]> = [
  ["the simulation", () => ({})],
  ["a test account on testnet", () => ({ mode: "testnet", demo: null })],
  ["Google on testnet", () => ({ mode: "testnet", demo: null, restore: () => ME, pollar: pollar("google") })],
  ["a wallet on testnet", () => ({ mode: "testnet", demo: null, restore: () => ME, pollar: pollar("wallet") })],
  ["a passkey on testnet", () => ({ mode: "testnet", demo: null, restore: () => ME, pollar: pollar("passkey") })],
];

describe.each(ACCOUNTS)("with %s", (_, backend) => {
  it.each(FORMS)("%s sends nothing before the summary is confirmed, and one press there sends it", async (name, form) => {
    renderScreen(form, { backend: { ...mockBackend(world), ...backend() }, account: ME, locale: "en" });
    if (name === "send") {
      fireEvent.change(await screen.findByTestId("send-to"), { target: { value: TO } });
      await goOn(name);
    }
    const before = world.save();
    fireEvent.change(await screen.findByTestId(`${name}-amount`), { target: { value: "10" } });
    // There is no button that sends beside the amount.
    expect(screen.queryByTestId(`${name}-submit`)).toBeNull();
    await goOn(name);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(COPY.en.steps.confirmTitle);
    expect(screen.getByTestId("operation-step").dataset.step).toBe("confirm");
    expect(screen.getByTestId("lines").children.length).toBeGreaterThan(1);
    expect(screen.getByTestId(`${name}-submit`).textContent).toBe(COPY.en.steps.confirm);
    expect([world.save() === before, router.replace.mock.calls]).toEqual([true, []]);
    // Back is not a yes either.
    await userEvent.click(screen.getByTestId("step-back"));
    expect(world.save()).toBe(before);
    await confirmIt(name);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/receipt\//)));
    expect(world.save()).not.toBe(before);
  });
});
