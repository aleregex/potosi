import type { RampOrder } from "@pollar/core";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccountScreen } from "@/app/first/account-screen";
import { usePotosi } from "@/app/potosi-provider";
import { keepPayee, keptPayee } from "@/lib/cash-payee";
import { MockWorld, SCALE, mockBackend, type Backend } from "@/lib/potosi";
import { COPY } from "@/lib/i18n/load";
import { MAINNET_COPY } from "@/lib/i18n/mainnet";
import { withOver } from "@/lib/i18n/over";
import { ADDRESS, HASH, PAYEE, fakeRamps, orderAt } from "@/tests/pollar-ramps";
import { renderScreen } from "@/tests/render";
import { CashScreen } from "./cash-screen";

vi.mock("next/navigation", () => ({ usePathname: () => "/cash", useRouter: () => ({ push: () => {}, replace: () => {} }) }));

const order = {
  id: "order-1", direction: "ONRAMP", state: "awaiting_payment", createdAt: "2026-12-31T20:00:00Z", updatedAt: "2026-12-31T20:00:00Z", failure: null,
  legs: [{
    index: 0, kind: "PROVIDER_ONRAMP", status: "AWAITING_ACTION", from: { kind: "fiat", currency: "BOB" }, to: { kind: "asset", code: "USDC", chain: "STELLAR" },
    amountInPlanned: "20", amountOutPlanned: "1.665", amountInActual: null, amountOutActual: null, onchainTxHash: HASH, steps: [],
  }],
} as unknown as RampOrder;

const fake = vi.hoisted(() => ({ made: vi.fn<(key: string) => void>(), client: null as unknown, window: vi.fn<(task: unknown) => void>() }));
vi.mock("@/app/pollar-mainnet-client", () => ({ pollarMainnetClient: (key: string) => { fake.made(key); return fake.client; } }));
vi.mock("./pollar-window", () => ({ default: ({ task }: { task: unknown }) => { fake.window(task); return <div data-testid="pollar-window" />; } }));

let ramps: ReturnType<typeof fakeRamps>;
const KEY = "pub_mainnet_example";

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv("NEXT_PUBLIC_POLLAR_MAINNET_PUBLISHABLE_KEY", "");
  window.localStorage.clear();
  ramps = fakeRamps();
  fake.client = ramps.client;
});

/** Mainnet with the simulated rules: signed in through Pollar, with another wallet, or nobody. */
function onMainnet(who: "pollar" | "wallet" | null): { backend: Backend; account: string | null } {
  const backend = {
    ...mockBackend(new MockWorld()), mode: "mainnet", demo: null,
    pollar: {
      load: async () => {}, wallets: async () => [], signIn: async () => ADDRESS, cancel: () => {}, signOut: async () => {},
      current: () => (who === "pollar" ? { address: ADDRESS, way: "google" } : null), onAsk: () => () => {}, onQuestion: () => () => {}, onEnd: () => () => {},
    },
  } as unknown as Backend;
  return { backend, account: who === null ? null : ADDRESS };
}
/** What the network says that the wallet holds. null: it could not be read. */
function holding(backend: Backend, usdc: bigint | null) {
  const standing = { account: { cap: 0n, used: 0n }, total: { cap: 0n, used: 0n }, room: 0n, trustsBond: false, trustsUsdc: true, usdc };
  const client = backend.client;
  backend.client = (who) => Object.assign(client(who), { standing: async () => (usdc === null ? null : standing) });
}
const turnOn = () => {
  vi.stubEnv("NEXT_PUBLIC_POTOSI_MAINNET", "on");
  vi.stubEnv("NEXT_PUBLIC_POLLAR_MAINNET_PUBLISHABLE_KEY", KEY);
};

describe("receiving and sending from the home", () => {
  it.each(["send", "receive"] as const)("%s offers an address, and off mainnet shows local currency without letting it be pressed", async (action) => {
    renderScreen(<AccountScreen />);
    await userEvent.click(await screen.findByTestId(`go-${action}`));
    const local = await screen.findByTestId(`${action}-local-way`);
    expect([local.getAttribute("aria-disabled"), local.textContent]).toEqual(["true", expect.stringContaining("Available on mainnet.")]);
    await userEvent.click(local);
    expect(screen.queryByTestId("ways-go-mainnet")).toBeNull();
    await userEvent.click(screen.getByTestId(`${action}-address-way`));
    await screen.findByTestId(action === "send" ? "send-to" : "receive-address");
    expect(fake.made).not.toHaveBeenCalled();
  });

  it("leads to mainnet where it is turned on", async () => {
    turnOn();
    renderScreen(<AccountScreen />);
    await userEvent.click(await screen.findByTestId("go-receive"));
    await userEvent.click(await screen.findByTestId("ways-go-mainnet"));
    expect(await screen.findByTestId("network-go")).toBeTruthy();
  });

  it.each(["receive", "send"] as const)("on mainnet %s opens the app's own screen with the session of the app, and orders nothing", async (action) => {
    turnOn();
    const ordered = vi.spyOn(ramps.client, "createRampOrder");
    renderScreen(<AccountScreen />, onMainnet("pollar"));
    await userEvent.click(await screen.findByTestId(`go-${action}`));
    await userEvent.click(await screen.findByTestId(`${action}-local-way`));
    await screen.findByTestId("cash-amount-step");
    expect(fake.made).toHaveBeenCalledWith(KEY);
    // The side was chosen before.
    expect(screen.queryByTestId("cash-buy")).toBeNull();
    // None of Pollar's windows, and where one is needed it hangs from the body: a modal dialog would cover it.
    expect(fake.window).not.toHaveBeenCalled();
    expect(screen.getByTestId("sheet").dataset.under).toBe("true");
    expect(ordered).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "Escape" });
    await waitFor(() => expect(screen.getByTestId<HTMLDialogElement>("sheet").open).toBe(false));
  });

  it("asks whoever came in with another wallet to enter through Pollar, instead of failing", async () => {
    turnOn();
    renderScreen(<AccountScreen />, onMainnet("wallet"));
    await userEvent.click(await screen.findByTestId("go-receive"));
    await userEvent.click(await screen.findByTestId("receive-local-way"));
    expect((await screen.findByTestId("cash-other-wallet")).textContent).toContain("Enter through Pollar");
    expect(fake.made).not.toHaveBeenCalled();
  });

  it("counts on the home the USDC of the wallet", async () => {
    turnOn();
    const { backend, account } = onMainnet("pollar");
    holding(backend, 5n * SCALE);
    renderScreen(<AccountScreen />, { backend, account });
    expect((await screen.findByTestId("held")).textContent).toContain("5");
  });

  it.each(["es", "en", "pt"] as const)("does not say in %s that an address of mainnet is of the test network", (locale) => {
    const { text, network } = (withOver(COPY[locale], MAINNET_COPY[locale]) as (typeof COPY)["en"]).receive;
    expect(`${text} ${network}`).not.toMatch(/prueba|test|teste/i);
  });

  it("shows the last orders on the home, and nothing where there is none", async () => {
    turnOn();
    ramps.set(order);
    const shown = renderScreen(<AccountScreen />, onMainnet("pollar"));
    expect((await screen.findByTestId("home-orders")).textContent).toContain("order-1");
    // One line, closed: the number and the transactions are inside.
    expect(screen.getByTestId("cash-order-amounts").textContent).toBe("20 BOB → 1.66 USDC");
    expect(screen.getByTestId("cash-order").querySelector("details")?.open).toBe(false);
    const link = screen.getByTestId("cash-order-hashes").querySelector("a")!;
    expect([link.textContent, link.title]).toEqual(["Stellarabababab…ababab↗", HASH]);
    shown.unmount();
    ramps = fakeRamps();
    fake.client = ramps.client;
    const listed = vi.spyOn(ramps.client, "listRampOrders");
    renderScreen(<AccountScreen />, onMainnet("pollar"));
    await waitFor(() => expect(listed).toHaveBeenCalled());
    expect(screen.queryByTestId("home-orders")).toBeNull();
  });
});

describe("the page of its own", () => {
  it("says what is missing: the key, mainnet, or somebody signed in", async () => {
    const without = renderScreen(<CashScreen />);
    expect(screen.getByTestId("cash-missing").textContent).toContain("NEXT_PUBLIC_POLLAR_MAINNET_PUBLISHABLE_KEY");
    expect(screen.queryByTestId("cash-real")).toBeNull();
    without.unmount();
    turnOn();
    const elsewhere = renderScreen(<CashScreen />);
    expect(screen.getByTestId("cash-go-mainnet")).toBeTruthy();
    elsewhere.unmount();
    renderScreen(<CashScreen />, onMainnet(null));
    expect(screen.getByTestId("cash-real")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Enter" }).getAttribute("href")).toBe("/login");
  });
});

describe("Pollar on mainnet", () => {
  /** /cash, with whoever is in through Pollar. */
  const open = (usdc: bigint | null = 52_027_421n) => {
    turnOn();
    const { backend, account } = onMainnet("pollar");
    holding(backend, usdc);
    return renderScreen(<CashScreen />, { backend, account });
  };

  it("names this site where Pollar does not answer, and tries again when asked", async () => {
    const routes = vi.spyOn(ramps.client, "getRampRoutes").mockRejectedValueOnce(new Error("down"));
    open();
    expect((await screen.findByTestId("cash-config-error")).textContent).toContain(window.location.origin);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByTestId("cash-amount-step");
    expect(routes).toHaveBeenCalledTimes(2);
  });

  it("shows the account and both sides, and starts no order by itself", async () => {
    const ordered = vi.spyOn(ramps.client, "createRampOrder");
    open();
    await screen.findByText("There are none yet.");
    expect(screen.getByTestId("cash-address").textContent).toBe(ADDRESS);
    await userEvent.click(screen.getByTestId("cash-sell"));
    expect(screen.getByTestId("cash-sell").getAttribute("aria-pressed")).toBe("true");
    await screen.findByTestId("cash-balance");
    expect(ordered).not.toHaveBeenCalled();
  });

  // Pollar's list of balances leaves out a network that it could not read, and that was shown as "0 USDC" to somebody who had five.
  it("says the USDC that the network counts, whole, and never a zero that nobody read", async () => {
    const shown = open();
    await waitFor(() => expect(screen.getByTestId("cash-account-balance").textContent).toBe("5.2027421 USDC"));
    await userEvent.click(screen.getByTestId("cash-sell"));
    expect((await screen.findByTestId("cash-balance")).textContent).toContain("Available: 5.2027421 USDC");
    shown.unmount();
    open(null);
    await userEvent.click(await screen.findByTestId("cash-sell"));
    await waitFor(() => expect(screen.getByTestId("cash-balance").textContent).toContain("could not be read"));
    expect(screen.getByTestId("cash-balance").textContent).not.toContain("0 USDC");
  });

  it("asks for a way to recover the account before paying, when Pollar needs one, in Pollar's window", async () => {
    vi.spyOn(ramps.client.cosign.recovery, "status").mockResolvedValue({ required: true, configured: false });
    open();
    await userEvent.click(await screen.findByRole("button", { name: "Choose how to recover it" }));
    await screen.findByTestId("pollar-window");
    expect(fake.window).toHaveBeenCalledWith({ kind: "recovery" });
  });

  it("lists each order with its number, state, amounts and transactions, and keeps none of it in the browser", async () => {
    ramps.set(order);
    open();
    const shown = await screen.findByTestId("cash-order");
    for (const part of ["order-1", "Waiting for the payment", "20 BOB → 1.665 USDC (STELLAR) (planned)"]) expect(shown.textContent).toContain(part);
    expect(screen.getByRole("link", { name: `Stellar ${HASH}` }).getAttribute("href")).toBe(`https://stellar.expert/explorer/public/tx/${HASH}`);
    expect(JSON.stringify({ ...window.localStorage })).not.toContain("order-1");
  });

  it("says that the orders could not be read, and reads them again when asked", async () => {
    vi.spyOn(ramps.client, "listRampOrders").mockRejectedValueOnce(new Error("down"));
    open();
    await screen.findByTestId("cash-orders-unread");
    await act(async () => userEvent.click(screen.getByRole("button", { name: "Refresh" })));
    expect(screen.queryByTestId("cash-orders-unread")).toBeNull();
  });

  it("finds on the home an order that is not over, and opens it where it was, after a reload too", async () => {
    turnOn();
    ramps.set(orderAt("OFFRAMP", "bridge"));
    renderScreen(<AccountScreen />, onMainnet("pollar"));
    await userEvent.click(await screen.findByTestId("home-order-go"));
    expect((await screen.findByTestId("order-waits")).textContent).toContain("Your BOB are on their way.");
    ramps.move("order-1");
    act(() => void ramps.move("order-1"));
    await screen.findByTestId("order-done");
    await waitFor(() => expect(screen.queryByTestId("home-order-open")).toBeNull());
  });

  it("forgets the bank details on leaving the account", async () => {
    keepPayee(ADDRESS, PAYEE);
    turnOn();
    function Leave() {
      const { leave } = usePotosi();
      return <button onClick={() => void leave()}>leave</button>;
    }
    renderScreen(<Leave />, onMainnet("pollar"));
    await userEvent.click(await screen.findByRole("button", { name: "leave" }));
    expect(keptPayee(ADDRESS)).toBeNull();
  });
});
