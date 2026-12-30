import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PollarCheck from "./pollar-check";

const client = {
  loginWithPasskey: vi.fn(),
  signUpWithPasskey: vi.fn(),
  onAuthStateChange: () => () => {},
};
const pollar = {
  login: vi.fn(),
  openLoginModal: vi.fn(),
  isAuthenticated: false,
  verified: false,
  wallet: null as { custody: string; provider: string; address: string } | null,
  hasWallet: false,
  appConfig: { application: { chains: ["STELLAR"], walletProvisioning: "AT_LOGIN" }, styles: { passkeyLogin: true } },
  configStatus: "ready",
  passkeySigning: null as { active: boolean } | null,
  getClient: () => client,
};

vi.mock("@pollar/react/styles.css", () => ({}));
vi.mock("@pollar/react", () => ({ PollarProvider: ({ children }: { children: React.ReactNode }) => children, usePollar: () => pollar }));
vi.mock("@pollar/stellar-wallets-kit-adapter", () => ({ stellarWalletsKitAdapters: () => [] }));
vi.mock("@creit.tech/stellar-wallets-kit", () => ({ Networks: { TESTNET: "testnet" } }));
vi.mock("@/lib/pollar-proof/testnet", () => ({ readXlm: async () => null, readFee: async () => null, fundWithFriendbot: async () => {} }));

describe("the sign-ins of the Pollar check", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(pollar, { isAuthenticated: false, wallet: null, passkeySigning: null });
  });

  it("offers Google, an own wallet and a passkey, each through its own call", async () => {
    render(<PollarCheck apiKey="pub_testnet_x" />);
    await userEvent.click(screen.getByRole("button", { name: /Google/ }));
    expect(pollar.login).toHaveBeenCalledWith({ provider: "google" });
    await userEvent.click(screen.getByRole("button", { name: /own wallet/ }));
    expect(pollar.openLoginModal).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: /passkey I have/ }));
    expect(client.loginWithPasskey).toHaveBeenCalledOnce();
    expect(client.signUpWithPasskey).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: /new passkey/ }));
    expect(client.signUpWithPasskey).toHaveBeenCalledOnce();
    expect(client.loginWithPasskey).toHaveBeenCalledOnce();
  });

  it("says when the dashboard gives nobody a Stellar wallet", () => {
    const { rerender } = render(<PollarCheck apiKey="pub_testnet_x" />);
    expect(screen.queryByTestId("pollar-no-wallets")).toBeNull();
    pollar.appConfig = { ...pollar.appConfig, application: { chains: [], walletProvisioning: "NONE" } };
    rerender(<PollarCheck apiKey="pub_testnet_x" />);
    expect(screen.getByTestId("pollar-no-wallets")).toBeTruthy();
  });

  it("says that a passkey account's signatures are approved with the passkey", async () => {
    Object.assign(pollar, { isAuthenticated: true, wallet: { custody: "internal", provider: "passkey", address: "GTEST" }, passkeySigning: { active: true } });
    render(<PollarCheck apiKey="pub_testnet_x" />);
    expect(await screen.findByText("passkey (wallet managed by Pollar, each signature approved with the passkey)")).toBeTruthy();
    expect(await screen.findByText("the account is not on testnet yet")).toBeTruthy();
  });
});
