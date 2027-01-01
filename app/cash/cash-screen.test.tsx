import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsScreen } from "@/app/first/settings-screen";
import { renderScreen } from "@/tests/render";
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
  const client = { listRampOrders: vi.fn(), createRampOrder: vi.fn(), startKyc: vi.fn() };
  return {
    client,
    made: vi.fn(),
    widget: vi.fn(),
    pollar: {
      configStatus: "ready", retryConfig: vi.fn(), isAuthenticated: false, wallet: null as { address: string; provisioning?: string } | null,
      openLoginModal: vi.fn(), logout: vi.fn(), walletBalance: { step: "loaded" }, recoveryLocked: false, openRecoveryModal: vi.fn(), refreshWalletBalance: vi.fn(async () => {}), getClient: () => client,
    },
  };
});

vi.mock("@pollar/react/styles.css", () => ({}));
vi.mock("@pollar/core", () => ({ PollarClient: class { constructor(config: unknown) { fake.made(config); } } }));
vi.mock("@pollar/react", () => ({
  PollarProvider: ({ children }: { children: ReactNode }) => children,
  usePollar: () => fake.pollar,
  useWalletAvailable: () => "1.665",
  RampWidget: (props: object) => { fake.widget(props); return <div data-testid="widget" />; },
}));
vi.mock("@pollar/stellar-wallets-kit-adapter", () => ({ stellarWalletsKitAdapters: ({ network }: { network: string }) => [network] }));
vi.mock("@creit.tech/stellar-wallets-kit", () => ({ Networks: { PUBLIC: "public", TESTNET: "testnet" } }));

const KEY = "pub_mainnet_example";

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv("NEXT_PUBLIC_POLLAR_MAINNET_PUBLISHABLE_KEY", "");
  Object.assign(fake.pollar, { configStatus: "ready", isAuthenticated: false, wallet: null, recoveryLocked: false });
  fake.client.listRampOrders.mockResolvedValue({ orders: [] });
});

const enter = () => Object.assign(fake.pollar, { isAuthenticated: true, wallet: { address: ADDRESS, provisioning: "READY" } });

describe("the page of real money", () => {
  it.each([["es", "Dinero real"], ["en", "Real money"], ["pt", "Dinheiro real"]] as const)("says in %s that the money is real, and without a key that it is not set up", (locale, words) => {
    renderScreen(<CashScreen />, { locale });
    expect(screen.getByTestId("real-money-band").textContent).toContain(words);
    expect(screen.getByTestId("cash-real")).toBeTruthy();
    expect(screen.getByTestId("cash-missing").textContent).toContain("NEXT_PUBLIC_POLLAR_MAINNET_PUBLISHABLE_KEY");
    // The band of test money would say the opposite.
    expect(screen.queryByTestId("network-bar")).toBeNull();
    expect(fake.made).not.toHaveBeenCalled();
  });

  it("is led to from the settings and the foot only where it has its key", async () => {
    const without = renderScreen(<SettingsScreen />);
    await screen.findByTestId("settings-advanced");
    for (const id of ["settings-cash", "footer-cash"]) expect(screen.queryByTestId(id)).toBeNull();
    without.unmount();
    vi.stubEnv("NEXT_PUBLIC_POLLAR_MAINNET_PUBLISHABLE_KEY", KEY);
    renderScreen(<SettingsScreen />);
    for (const id of ["settings-cash", "footer-cash"]) expect((await screen.findByTestId(id)).getAttribute("href")).toBe("/cash");
  });
});

describe("Pollar on mainnet", () => {
  it("opens with the key it is given, on the public network, and enters through Pollar's own window", async () => {
    renderScreen(<CashPollar apiKey={KEY} />);
    expect(fake.made).toHaveBeenCalledWith(expect.objectContaining({ apiKey: KEY, walletAdapters: ["public"] }));
    await userEvent.click(screen.getByTestId("cash-enter"));
    expect(fake.pollar.openLoginModal).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("widget")).toBeNull();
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
    expect(screen.getByRole("link", { name: HASH }).getAttribute("href")).toBe(`https://stellar.expert/explorer/public/tx/${HASH}`);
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
