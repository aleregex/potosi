import { act, cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FAUCET_AMOUNT, MockWorld, PotosiError, mockBackend, type Backend, type PasskeyAccess } from "@/lib/potosi";
import { renderScreen } from "@/tests/render";
import { AccountGate } from "./account-gate";
import { PasskeyBar } from "./passkey-bar";

const ACCOUNT = `C${"A".repeat(51)}WXYZ`;

/** The simulated rules presented as testnet, with a passkey account under the test's control. */
function withPasskeys(overrides: Partial<PasskeyAccess> = {}) {
  const world = new MockWorld();
  let signedIn: string | null = null;
  const access: PasskeyAccess = {
    create: vi.fn(async () => (signedIn = ACCOUNT)),
    signIn: vi.fn(async () => (signedIn = ACCOUNT)),
    signOut: vi.fn(async () => {
      signedIn = null;
    }),
    current: () => signedIn,
    known: () => false,
    ...overrides,
  };
  const backend: Backend = { ...mockBackend(world), mode: "testnet", demo: null, passkey: access };
  return { world, backend, access };
}

const gate = (
  <>
    <PasskeyBar />
    <AccountGate intro={<h1>Screen</h1>}>{(account) => <p data-testid="inside">{account.address}</p>}</AccountGate>
  </>
);

afterEach(cleanup);

describe("the account gate with passkeys", () => {
  const show = (parts: ReturnType<typeof withPasskeys>) => renderScreen(gate, { ...parts, account: null });

  it("offers a passkey account and the tab's test account", async () => {
    show(withPasskeys());
    expect(screen.getByTestId("passkey-create").textContent).toBe("Create an account with a passkey");
    expect(screen.getByTestId("enter-demo").textContent).toBe("Use a test account in this browser");
  });

  it("opens the account, shows its short address and signs out", async () => {
    const parts = withPasskeys();
    show(parts);
    await userEvent.click(screen.getByTestId("passkey-create"));
    expect((await screen.findByTestId("inside")).textContent).toBe(ACCOUNT);
    expect(screen.getByTestId("passkey-address").textContent).toBe("CAAA…WXYZ");
    await userEvent.click(screen.getByTestId("passkey-sign-out"));
    expect(await screen.findByTestId("account-gate")).toBeTruthy();
    expect(screen.queryByTestId("passkey-account")).toBeNull();
  });

  it("gives an account made here the full test bonds, and says where they are to one that holds none", async () => {
    const parts = withPasskeys();
    show(parts);
    await userEvent.click(screen.getByTestId("passkey-create"));
    expect(parts.access.create).toHaveBeenCalledWith(FAUCET_AMOUNT);
    // This stand-in made the account without them.
    expect((await screen.findByTestId("no-bonds-notice")).querySelector("a")?.getAttribute("href")).toBe("/account");
    await act(async () => void parts.world.faucet(ACCOUNT));
    await waitFor(() => expect(screen.queryByTestId("no-bonds-notice")).toBeNull());
  });

  it("stays usable after a cancelled prompt", async () => {
    const create = vi.fn<PasskeyAccess["create"]>().mockRejectedValueOnce(new PotosiError("PasskeyCancelled")).mockResolvedValueOnce(ACCOUNT);
    show(withPasskeys({ create }));
    await userEvent.click(screen.getByTestId("passkey-create"));
    expect((await screen.findByTestId("passkey-problem")).textContent).toContain("cancelled");
    await userEvent.click(screen.getByTestId("passkey-create"));
    expect(await screen.findByTestId("inside")).toBeTruthy();
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("takes the choice away where the site says it has no sponsor", async () => {
    show(withPasskeys({ offered: async () => false }));
    await waitFor(() => expect(screen.queryByTestId("passkey-create")).toBeNull());
    expect(screen.getByTestId("enter-demo").textContent).toBe("Enter the demo");
  });

  it("is today's gate where there are no passkeys", () => {
    renderScreen(gate, { account: null });
    expect(screen.queryByTestId("passkey-create")).toBeNull();
    expect(screen.getByTestId("enter-demo").textContent).toBe("Enter the demo");
  });
});
