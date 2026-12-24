import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { MockClient, PotosiError, RECORDED_TRANSFER, mockBackend, type Address, type Backend, type Bridge, type PotosiClient } from "@/lib/potosi";
import { renderScreen, units, worldFor } from "@/tests/render";
import { BridgeScreen } from "./bridge-screen";

const text = (id: string) => screen.getByTestId(id).textContent;
const found = (id: string) => screen.findByTestId(id).then((element) => element.textContent);

function show(read: () => Promise<Bridge>) {
  const world = worldFor("empty");
  class Reader extends MockClient {
    override as(signer: Address): PotosiClient {
      return new Reader(world, signer);
    }
    override bridge() {
      return read();
    }
  }
  const backend: Backend = { ...mockBackend(world), client: (account) => new Reader(world, account ?? "visitor") };
  return renderScreen(<BridgeScreen />, { world, backend });
}

describe("Dollars from Ethereum", () => {
  it("shows the recorded transfer with both links, and offers an account", () => {
    renderScreen(<BridgeScreen />, { account: null });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("1.00 USDC came from Ethereum");
    expect(screen.getByTestId("bridge-burn").getAttribute("href")).toBe(RECORDED_TRANSFER.burnUrl);
    expect(screen.getByTestId("bridge-mint").getAttribute("href")).toBe(RECORDED_TRANSFER.mintUrl);
    expect(screen.getByTestId("bridge-gate")).toBeTruthy();
    expect(document.body.textContent).toContain("cannot be used in either pool");
    // It starts no transfer: the only button is the one for a test account.
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("shows the three balances of the account", async () => {
    show(async () => ({ simulated: false, own: { circle: null, swapPool: units(2), lendingPool: units(3) }, recipientNow: units(1) }));
    expect(await found("bridge-circle")).toBe("0.00");
    expect(text("bridge-swap-usdc")).toBe("2.00");
    expect(text("bridge-lending-usdc")).toBe("3.00");
    expect(text("bridge-recipient")).toBe("1.00 USDC, read now");
    expect(document.body.textContent).toContain("Your account is not set up to hold it");
  });

  it("says it is reading until the network answers", async () => {
    show(() => new Promise(() => {}));
    expect(await found("bridge-loading")).toBe("Reading your balances…");
    expect(text("bridge-recipient")).toBe("Not read yet");
  });

  it("says the balances could not be read, and tries again", async () => {
    let answers = false;
    show(async () => {
      if (!answers) throw new PotosiError("NetworkUnavailable");
      return { simulated: true, own: { circle: 0n, swapPool: 0n, lendingPool: 0n }, recipientNow: null };
    });
    expect(await found("bridge-failed")).toContain("Could not read the balances");
    expect(screen.queryByTestId("bridge-circle")).toBeNull();
    answers = true;
    await userEvent.click(screen.getByTestId("bridge-retry"));
    await waitFor(() => expect(text("bridge-circle")).toBe("0.00"));
    expect(text("bridge-recipient")).toBe("Not read in the simulation");
  });
});
