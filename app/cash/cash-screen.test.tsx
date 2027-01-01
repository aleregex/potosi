import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccountScreen } from "@/app/first/account-screen";
import { MockWorld, SCALE, mockBackend, type Backend } from "@/lib/potosi";
import { COPY } from "@/lib/i18n/load";
import { MAINNET_COPY } from "@/lib/i18n/mainnet";
import { withOver } from "@/lib/i18n/over";
import { renderScreen } from "@/tests/render";
import { isAskedByPollar } from "@/app/first/agreed";
import CashPollar from "./cash-pollar";
import { CashScreen } from "./cash-screen";

vi.mock("next/navigation", () => ({ usePathname: () => "/cash", useRouter: () => ({ push: () => {}, replace: () => {} }) }));

const HASH = "ab".repeat(32);
const ADDRESS = `G${"A".repeat(55)}`;
const order = {
  id: "order-1", direction: "ONRAMP", state: "awaiting_payment", createdAt: "2026-12-31T20:00:00Z", updatedAt: "2026-12-31T20:00:00Z", failure: null,
  legs: [{
    index: 0, kind: "PROVIDER_ONRAMP", status: "AWAITING_ACTION", from: { kind: "fiat", currency: "BOB" }, to: { kind: "asset", code: "USDC", chain: "STELLAR" },
    amountInPlanned: "20", amountOutPlanned: "1.665", amountInActual: null, amountOutActual: null, onchainTxHash: HASH, steps: [],
  }],
};

const fake = vi.hoisted(() => {
  const client = { ready: async () => {}, onConfirmationRequest: vi.fn<(tell: (pending: { reject: () => void }[]) => void) => () => void>(() => () => {}), listRampOrders: vi.fn(), createRampOrder: vi.fn(), startKyc: vi.fn() };
  return {
    client,
    made: vi.fn(),
    widget: vi.fn(),
    pollar: {
      configStatus: "ready", retryConfig: vi.fn(), isAuthenticated: false, wallet: null as { address: string; provisioning?: string } | null,
      walletBalance: { step: "loaded" }, recoveryLocked: false, openRecoveryModal: vi.fn(), refreshWalletBalance: vi.fn(async () => {}), getClient: () => client,
    },
  };
});

vi.mock("@pollar/react/styles.css", () => ({}));
vi.mock("@/app/pollar-mainnet-client", () => ({ pollarMainnetClient: (key: string) => { fake.made(key); return fake.client; } }));
vi.mock("@pollar/react", () => ({
  PollarProvider: ({ children }: { children: ReactNode }) => children,
  usePollar: () => fake.pollar,
  useWalletAvailable: () => "1.665",
  RampWidget: (props: object) => { fake.widget(props); return <div data-testid="widget" />; },
}));

const KEY = "pub_mainnet_example";

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv("NEXT_PUBLIC_POLLAR_MAINNET_PUBLISHABLE_KEY", "");
  Object.assign(fake.pollar, { configStatus: "ready", isAuthenticated: false, wallet: null, recoveryLocked: false });
  fake.client.listRampOrders.mockResolvedValue({ orders: [] });
});

const enter = () => Object.assign(fake.pollar, { isAuthenticated: true, wallet: { address: ADDRESS, provisioning: "READY" } });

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

  it.each([["receive", "buy", "QR"], ["send", "sell", "ACH"]] as const)("on mainnet %s opens Pollar on its side with the session of the app, and orders nothing", async (action, direction, rail) => {
    turnOn();
    enter();
    renderScreen(<AccountScreen />, onMainnet("pollar"));
    await userEvent.click(await screen.findByTestId(`go-${action}`));
    await userEvent.click(await screen.findByTestId(`${action}-local-way`));
    await screen.findByTestId("widget");
    expect(fake.made).toHaveBeenCalledWith(KEY);
    expect(fake.widget).toHaveBeenLastCalledWith(expect.objectContaining({ inline: true, initial: expect.objectContaining({ direction, country: "BO", fiat: "BOB", rail, asset: "USDC", chain: "STELLAR" }) }));
    // The side was chosen before.
    expect(screen.queryByTestId("cash-buy")).toBeNull();
    // Pollar's windows hang from the body: a modal dialog would cover them.
    expect(screen.getByTestId("sheet").dataset.under).toBe("true");
    expect(fake.client.createRampOrder).not.toHaveBeenCalled();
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
    const standing = { account: { cap: 0n, used: 0n }, total: { cap: 0n, used: 0n }, room: 0n, trustsBond: false, trustsUsdc: true, usdc: 5n * SCALE };
    const client = backend.client;
    backend.client = (who) => Object.assign(client(who), { standing: async () => standing });
    renderScreen(<AccountScreen />, { backend, account });
    expect((await screen.findByTestId("held")).textContent).toContain("5");
  });

  it.each(["es", "en", "pt"] as const)("does not say in %s that an address of mainnet is of the test network", (locale) => {
    const { text, network } = (withOver(COPY[locale], MAINNET_COPY[locale]) as (typeof COPY)["en"]).receive;
    expect(`${text} ${network}`).not.toMatch(/prueba|test|teste/i);
  });

  it("shows the last orders on the home, and nothing where there is none", async () => {
    turnOn();
    fake.client.listRampOrders.mockResolvedValue({ orders: [order] });
    const shown = renderScreen(<AccountScreen />, onMainnet("pollar"));
    expect((await screen.findByTestId("home-orders")).textContent).toContain("order-1");
    // One line, closed: the number and the transactions are inside.
    expect(screen.getByTestId("cash-order-amounts").textContent).toBe("20 BOB → 1.66 USDC");
    expect(screen.getByTestId("cash-order").querySelector("details")?.open).toBe(false);
    const link = screen.getByTestId("cash-order-hashes").querySelector("a")!;
    expect([link.textContent, link.title]).toEqual(["Stellarabababab…ababab↗", HASH]);
    shown.unmount();
    fake.client.listRampOrders.mockClear().mockResolvedValue({ orders: [] });
    renderScreen(<AccountScreen />, onMainnet("pollar"));
    await waitFor(() => expect(fake.client.listRampOrders).toHaveBeenCalled());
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
  it("asks for what is done in its window while it is open, and takes nothing unanswered out of it", () => {
    const reject = vi.fn();
    fake.client.onConfirmationRequest.mockImplementationOnce((tell) => { tell([{ reject }]); return () => {}; });
    const { unmount } = renderScreen(<CashPollar apiKey={KEY} />);
    expect([isAskedByPollar(), reject.mock.calls.length]).toEqual([true, 0]);
    unmount();
    expect([isAskedByPollar(), reject.mock.calls.length]).toEqual([false, 1]);
  });

  it("names this site where Pollar does not answer, and tries again when asked", async () => {
    fake.pollar.configStatus = "error";
    renderScreen(<CashPollar apiKey={KEY} />);
    expect(screen.getByTestId("cash-config-error").textContent).toContain(window.location.origin);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(fake.pollar.retryConfig).toHaveBeenCalledOnce();
  });

  it("shows the account, its USDC and Pollar's window on bolivianos, and starts no order by itself", async () => {
    enter();
    renderScreen(<CashPollar apiKey={KEY} />);
    await screen.findByText("There are none yet.");
    expect(screen.getByTestId("cash-address").textContent).toBe(ADDRESS);
    expect(screen.getByTestId("cash-balance").textContent).toBe("1.665 USDC");
    expect(fake.widget).toHaveBeenCalledWith(expect.objectContaining({ inline: true, language: "en", initial: expect.objectContaining({ direction: "buy", country: "BO", fiat: "BOB", rail: "QR", asset: "USDC", chain: "STELLAR" }) }));
    expect(fake.client.createRampOrder).not.toHaveBeenCalled();
    expect(fake.client.startKyc).not.toHaveBeenCalled();
  });

  it("opens Pollar's window on the other side for a transfer to a bank", async () => {
    enter();
    renderScreen(<CashPollar apiKey={KEY} />);
    await userEvent.click(await screen.findByTestId("cash-sell"));
    expect(screen.getByTestId("cash-sell").getAttribute("aria-pressed")).toBe("true");
    expect(fake.widget).toHaveBeenLastCalledWith(expect.objectContaining({ initial: expect.objectContaining({ direction: "sell", country: "BO", fiat: "BOB", rail: "ACH" }) }));
  });

  it("asks for a way to recover the account before paying, when Pollar needs one", async () => {
    enter();
    fake.pollar.recoveryLocked = true;
    renderScreen(<CashPollar apiKey={KEY} />);
    await userEvent.click(await screen.findByRole("button", { name: "Choose how to recover it" }));
    expect(fake.pollar.openRecoveryModal).toHaveBeenCalledOnce();
  });

  it("lists each order with its number, state, amounts and transactions, and keeps none of it in the browser", async () => {
    enter();
    fake.client.listRampOrders.mockResolvedValue({ orders: [order] });
    window.localStorage.clear();
    renderScreen(<CashPollar apiKey={KEY} />);
    const shown = await screen.findByTestId("cash-order");
    for (const part of ["order-1", "Waiting for the payment", "20 BOB → 1.665 USDC (STELLAR) (planned)"]) expect(shown.textContent).toContain(part);
    expect(screen.getByRole("link", { name: `Stellar ${HASH}` }).getAttribute("href")).toBe(`https://stellar.expert/explorer/public/tx/${HASH}`);
    expect(JSON.stringify({ ...window.localStorage })).not.toContain("order-1");
  });

  it("says that the orders could not be read, and reads them and the balance again when asked", async () => {
    enter();
    fake.client.listRampOrders.mockRejectedValueOnce(new Error("down"));
    renderScreen(<CashPollar apiKey={KEY} />);
    await screen.findByTestId("cash-orders-unread");
    await act(async () => userEvent.click(screen.getByRole("button", { name: "Refresh" })));
    expect(screen.queryByTestId("cash-orders-unread")).toBeNull();
    expect(fake.pollar.refreshWalletBalance).toHaveBeenCalled();
  });
});
