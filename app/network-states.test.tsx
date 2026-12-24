import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MockClient, PotosiError, type Address, type Backend } from "@/lib/potosi";
import { renderScreen, slowBackend, units, type SlowBackend } from "@/tests/render";
import { BreakItScreen } from "./break-it/break-it-screen";
import { STORY_STORAGE_KEY, StoryScreen } from "./demo/story-screen";
import { EvidenceScreen } from "./evidence/evidence-screen";
import { PriceScreen } from "./price/price-screen";
import { ReadProblem } from "./ui/read-problem";
import { VaultScreen } from "./vault/vault-screen";

/** The screens as they are on a real network: waiting takes time and things fail. */
const text = (id: string) => screen.getByTestId(id).textContent;
const show = (ui: React.ReactElement, backend: Backend, account: Address | null = null) => renderScreen(ui, { backend, account });

let slow: SlowBackend;
beforeEach(() => {
  window.sessionStorage.clear();
  slow = slowBackend();
});

describe("account gate", () => {
  it("shows that the account is being created, once, and then the account", async () => {
    show(<VaultScreen />, slow.backend);
    await userEvent.click(screen.getByTestId("enter-demo"));
    const button = screen.getByTestId<HTMLButtonElement>("enter-demo");
    expect(button.textContent).toBe("Creating your test account…");
    expect(button.disabled).toBe(true);
    expect(screen.getByTestId("enter-demo-waiting")).toBeTruthy();
    await userEvent.click(button);
    expect(slow.entries()).toBe(1);

    await act(async () => slow.finish());
    expect(await screen.findByTestId("stat-bond-balance")).toBeTruthy();
    expect(text("stat-bond-balance")).toBe("10,000.00");
  });

  it("says why it failed and lets the visitor try again", async () => {
    show(<VaultScreen />, slow.backend);
    await userEvent.click(screen.getByTestId("enter-demo"));
    await act(async () => slow.fail(new PotosiError("NetworkUnavailable")));
    expect((await screen.findByTestId("enter-demo-problem")).textContent).toContain("did not answer");
    expect(text("enter-demo")).toBe("Try again");

    await userEvent.click(screen.getByTestId("enter-demo"));
    expect(screen.queryByTestId("enter-demo-problem")).toBeNull();
    await act(async () => slow.finish());
    expect(await screen.findByTestId("stat-bond-balance")).toBeTruthy();
  });
});

describe("guided story", () => {
  it("waits for the account, then carries out step 1", async () => {
    show(<StoryScreen />, slow.backend);
    await userEvent.click(await screen.findByTestId("story-action"));
    expect(text("story-action")).toBe("Creating your test account…");
    expect(screen.getByTestId<HTMLButtonElement>("story-action").disabled).toBe(true);
    expect(screen.getByTestId("story-waiting")).toBeTruthy();
    await act(async () => slow.finish());
    expect((await screen.findByTestId("story-change")).textContent).toBe("Locked as collateral: 0.00 → 1,000.00");
    expect(slow.entries()).toBe(1);
  });

  it("keeps the last known numbers in the picture when the reading fails", async () => {
    show(<StoryScreen />, slow.backend);
    await userEvent.click(await screen.findByTestId("story-action"));
    await act(async () => slow.finish());
    await screen.findByTestId("story-change");
    expect(text("money-locked")).toBe("1,000.00");

    // Step 2 goes through, but the picture cannot be read afterwards.
    vi.spyOn(MockClient.prototype, "balances").mockRejectedValue(new PotosiError("NetworkUnavailable"));
    await userEvent.click(screen.getByTestId("story-next"));
    await userEvent.click(screen.getByTestId("story-action"));
    expect((await screen.findByTestId("story-change")).textContent).toBe("Dollars you owe: 0.00 → 500.00");
    expect(text("money-locked")).toBe("1,000.00");
    expect(text("money-owed")).toBe("0.00");
  });

  it("shows the failure, keeps the step and tries again", async () => {
    show(<StoryScreen />, slow.backend);
    await userEvent.click(await screen.findByTestId("story-action"));
    await act(async () => slow.fail(new PotosiError("NetworkUnavailable")));
    expect((await screen.findByTestId("story-problem")).textContent).toContain("did not answer");
    expect(text("story-progress")).toBe("Step 1 of 5");
    await userEvent.click(screen.getByTestId("story-retry"));
    await act(async () => slow.finish());
    expect(await screen.findByTestId("story-change")).toBeTruthy();
    expect(screen.queryByTestId("story-problem")).toBeNull();
  });

  it("does not repeat finished steps when the account is gone after a reload", async () => {
    const changes = [[{ label: "Locked as collateral", before: "0.00", after: "1,000.00" }]];
    window.sessionStorage.setItem(STORY_STORAGE_KEY, JSON.stringify({ state: { done: 1, view: 1 }, changes }));
    show(<StoryScreen />, slow.backend);
    expect((await screen.findByTestId("story-progress")).textContent).toBe("Step 1 of 5");
    expect(slow.entries()).toBe(0);
  });
});

describe("a transaction in flight", () => {
  it("shows that it is waiting and cannot be sent twice", async () => {
    const world = slow.world;
    world.faucet("me");
    show(<VaultScreen />, slow.backend, "me");
    await userEvent.type(await screen.findByTestId("deposit-amount"), "10");
    await userEvent.click(screen.getByTestId("deposit-review"));
    const confirm = await screen.findByTestId<HTMLButtonElement>("deposit-confirm");
    // Two clicks in the same instant, before the button can be redrawn as disabled.
    await act(async () => {
      confirm.click();
      confirm.click();
    });
    expect(screen.getByTestId("deposit-pending")).toBeTruthy();
    expect(text("deposit-confirm")).toBe("Sending…");
    await act(async () => slow.release());
    expect(await screen.findByTestId("deposit-result")).toBeTruthy();
    expect(slow.submissions()).toBe(1);
    // The balances next to the result are already the new ones.
    expect(text("stat-collateral")).toBe("10.00");
    expect(world.position("me").collateral).toBe(units(10));
  });

  it("does not call a silent network a rejection", async () => {
    slow.world.faucet("me");
    show(<VaultScreen />, slow.backend, "me");
    await userEvent.type(await screen.findByTestId("deposit-amount"), "10");
    await userEvent.click(screen.getByTestId("deposit-review"));
    await userEvent.click(await screen.findByTestId("deposit-confirm"));
    await act(async () => slow.release(new PotosiError("Unconfirmed")));
    const notice = await screen.findByTestId("deposit-rejection");
    expect(notice.textContent).toContain("Not confirmed yet");
    expect(notice.textContent).toContain("It may still go through.");
  });
});

describe("reading the network", () => {
  it("says when it does not answer, and recovers", async () => {
    slow.breakReads(true);
    show(
      <>
        <ReadProblem />
        <PriceScreen />
      </>,
      slow.backend,
    );
    expect((await screen.findByTestId("read-problem")).textContent).toContain("did not answer");
    slow.breakReads(false);
    await userEvent.click(screen.getByTestId("read-retry"));
    expect(await screen.findByTestId("price-limit")).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId("read-problem")).toBeNull());
  });
});

describe("what each screen says about its data on testnet", () => {
  it("Evidence shows the contracts with links and says testnet", async () => {
    show(<EvidenceScreen />, slow.backend);
    expect(await screen.findByTestId("evidence-empty")).toBeTruthy();
    expect(text("evidence-mode")).toBe("testnet data");
    for (const name of ["bond", "price", "ptsi", "vault"]) {
      const link = screen.getByTestId(`contract-${name}`);
      expect(link.getAttribute("href")).toBe(`https://stellar.expert/explorer/testnet/contract/${link.textContent}`);
    }
  });

  it("Break It says that it is a simulation", () => {
    show(<BreakItScreen />, slow.backend);
    expect(text("break-it-simulated")).toContain("Nothing on this page is sent to the network.");
  });

  it("Price has no mark for real time on its simulated week", async () => {
    show(<PriceScreen />, slow.backend);
    await screen.findByTestId("price-limit");
    expect(screen.getByTestId("price-chart")).toBeTruthy();
    expect(screen.queryByTestId("chart-now-marker")).toBeNull();
  });
});
