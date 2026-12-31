import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PollarQuestion } from "@/app/ui/pollar-question";
import { MockClient, MockWorld, PotosiError, SCALE, type Backend, type PollarQuestion as Question } from "@/lib/potosi";
import { mockBackend } from "@/lib/potosi/backend";
import { confirmIt, renderScreen } from "@/tests/render";
import { agreementEnds } from "./agreed";
import { BondsScreen } from "./bonds-screen";

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ usePathname: () => "/bonds", useRouter: () => router }));

const ME = "visitor-1";
let world: MockWorld;
/** Whoever listens to what Pollar asks: the app's own sheet for it. */
let ask: (question: Question | null) => void;
/** How many times Pollar asked for a yes before it signed. */
let asked: number;
/** Whether the network refuses what was signed. */
let refuses: boolean;

beforeEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
  window.localStorage.clear();
  agreementEnds();
  world = new MockWorld();
  world.usdcFaucet(ME, 500n * SCALE);
  ask = () => {};
  asked = 0;
  refuses = true;
  // Pollar, as the app sees it: before it signs a purchase it asks, and signs only after a yes.
  const buyBonds = MockClient.prototype.buyBonds;
  vi.spyOn(MockClient.prototype, "buyBonds").mockImplementation(async function (this: MockClient, ...purchase: Parameters<MockClient["buyBonds"]>) {
    asked += 1;
    await new Promise<void>((yes, no) =>
      ask({
        passkey: false,
        yes: () => {
          ask(null);
          yes();
        },
        no: () => {
          ask(null);
          no(new PotosiError("NetworkUnavailable"));
        },
      }),
    );
    if (refuses) throw new PotosiError("NetworkUnavailable");
    return buyBonds.apply(this, purchase);
  });
});

const pollar: Backend["pollar"] = {
  load: async () => {},
  wallets: async () => [],
  signIn: async () => ME,
  cancel: () => {},
  signOut: async () => {},
  current: () => ({ address: ME, way: "google" }),
  onAsk: () => () => {},
  onQuestion: (listener) => {
    ask = listener;
    return () => {
      ask = () => {};
    };
  },
  onEnd: () => () => {},
};

const sheet = () => screen.getByTestId<HTMLDialogElement>("sheet");
const question = () => screen.getByTestId<HTMLDialogElement>("pollar-question");
const figure = () => within(sheet()).getByTestId("buy-receive").textContent;

/** Buys with all the USDC there is through Pollar, and the network refuses it: the sheet says so, with the way to try again. */
async function failOnce(): Promise<void> {
  renderScreen(
    <>
      <BondsScreen />
      <PollarQuestion />
    </>,
    { backend: { ...mockBackend(world), mode: "testnet", demo: null, restore: () => ME, pollar }, account: ME, locale: "en" },
  );
  await userEvent.click(await screen.findByTestId("buy-bonds"));
  await confirmIt("buy");
  await within(sheet()).findByTestId("progress-again");
  // The press on Confirm, right under its summary, was the yes: nobody was asked a second time.
  expect([asked, question().open]).toEqual([1, false]);
  expect(world.balances(ME).bond).toBe(0n);
}

describe("trying again after a failure, with an account that Pollar signs for", () => {
  it("does not ask again for the same thing: the yes was for what the summary said", async () => {
    await failOnce();
    refuses = false;
    await userEvent.click(within(sheet()).getByTestId("progress-again"));
    await within(sheet()).findByTestId("receipt");
    expect([asked, question().open]).toEqual([2, false]);
    expect(world.desk(ME).usdc).toBe(0n);
    expect(world.position(ME).collateral).toBeGreaterThan(0n);
  });

  it("asks for consent again when the bonds of the summary changed meanwhile, and sends nothing until it is given", async () => {
    await failOnce();
    const agreedTo = figure();
    // More USDC arrives while the failure is on screen: the form under it, which is all of it, is now for twice the bonds.
    world.usdcFaucet(ME, 500n * SCALE);
    await waitFor(() => expect(figure()).not.toBe(agreedTo));
    refuses = false;
    await userEvent.click(within(sheet()).getByTestId("progress-again"));
    // That is not what was agreed to: the question is put to the person, and nothing is signed.
    await waitFor(() => expect(question().open).toBe(true));
    expect(asked).toBe(2);
    expect(world.balances(ME).bond).toBe(0n);
    expect(world.desk(ME).usdc).toBe(1_000n * SCALE);
    expect(within(sheet()).queryByTestId("receipt")).toBeNull();
    await userEvent.click(within(question()).getByTestId("pollar-question-yes"));
    await within(sheet()).findByTestId("receipt");
    expect(question().open).toBe(false);
    expect(world.desk(ME).usdc).toBe(0n);
  });

  it("sends nothing when the answer to that question is no", async () => {
    await failOnce();
    const agreedTo = figure();
    world.usdcFaucet(ME, 500n * SCALE);
    await waitFor(() => expect(figure()).not.toBe(agreedTo));
    refuses = false;
    await userEvent.click(within(sheet()).getByTestId("progress-again"));
    await waitFor(() => expect(question().open).toBe(true));
    await userEvent.click(within(question()).getByTestId("pollar-question-no"));
    await waitFor(() => expect(question().open).toBe(false));
    await within(sheet()).findByTestId("progress-again");
    expect(world.desk(ME).usdc).toBe(1_000n * SCALE);
    expect(world.balances(ME).bond).toBe(0n);
    expect(world.position(ME).collateral).toBe(0n);
  });
});
