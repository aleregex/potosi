import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { PotosiError, mockBackend, type ActivityFeed, type Address, type Backend, type PotosiClient, type Usage } from "@/lib/potosi";
import { MockClient } from "@/lib/potosi/mock/client";
import { renderScreen, worldFor } from "@/tests/render";
import { RecentActivity } from "./recent-activity";
import { UsageScreen } from "@/app/usage/usage-screen";

/** A backend whose history answers when and how the test says. */
function reading(answer: { activity: () => Promise<ActivityFeed>; usage: () => Promise<Usage> }): Backend {
  const world = worldFor("normal");
  class Reader extends MockClient {
    override as(signer: Address): PotosiClient {
      return new Reader(world, signer);
    }
    override recentActivity() {
      return answer.activity();
    }
    override usage() {
      return answer.usage();
    }
  }
  return { ...mockBackend(world), mode: "testnet", demo: null, client: (account) => new Reader(world, account ?? "visitor") };
}

const never = () => new Promise<never>(() => {});
const failing = async () => {
  throw new PotosiError("NetworkUnavailable");
};
const real = () => new MockClient(worldFor("empty"), "visitor");
const empty = async () => ({ ...(await real().recentActivity(8)), simulated: false, windowStart: 0 });

describe("latest activity", () => {
  it("shows a skeleton while it is being read", () => {
    renderScreen(<RecentActivity />, { backend: reading({ activity: never, usage: never }), account: null });
    expect(screen.getByTestId("activity-loading")).toBeTruthy();
    expect(screen.queryByTestId("activity-row")).toBeNull();
  });

  it("says that there was none", async () => {
    renderScreen(<RecentActivity />, { backend: reading({ activity: empty, usage: never }), account: null });
    expect((await screen.findByTestId("activity-empty")).textContent).toBe("No activity in the last days.");
  });

  it("says that the network could not be read, and reads again when asked", async () => {
    let broken = true;
    renderScreen(<RecentActivity />, { backend: reading({ activity: () => (broken ? failing() : empty()), usage: never }), account: null });
    expect((await screen.findByTestId("activity-failed")).textContent).toContain("Could not read the network");
    expect(screen.queryByTestId("activity-loading")).toBeNull();
    broken = false;
    await userEvent.click(screen.getByTestId("activity-refresh"));
    expect(await screen.findByTestId("activity-empty")).toBeTruthy();
    expect(screen.queryByTestId("activity-failed")).toBeNull();
  });

  it("lists the operations of the simulation, marked as simulated", async () => {
    renderScreen(<RecentActivity />, { scenario: "normal" });
    const rows = await screen.findAllByTestId("activity-row");
    expect(rows.map((row) => row.textContent)).toEqual([expect.stringContaining("Got 500.00 dollars"), expect.stringContaining("Locked 1,000.00 bonds")]);
    expect(rows[0].textContent).toContain("Simulated");
    expect(screen.getByRole("heading").textContent).toBe("Latest simulated operations");
  });
});

describe("usage", () => {
  it("shows a skeleton while it is being read", () => {
    renderScreen(<UsageScreen />, { backend: reading({ activity: never, usage: never }), account: null });
    expect(screen.getByTestId("usage-loading")).toBeTruthy();
    expect(screen.queryByTestId("usage-bonds-locked")).toBeNull();
  });

  it("shows no figures when the network could not be read", async () => {
    renderScreen(<UsageScreen />, { backend: reading({ activity: never, usage: failing }), account: null });
    expect(await screen.findByTestId("usage-failed")).toBeTruthy();
    expect(screen.queryByTestId("usage-bonds-locked")).toBeNull();
  });

  it("states the window of what it counts, also when there was nothing", async () => {
    const usage = async () => ({ ...(await real().usage()), simulated: false, now: 1_000_000 + 7 * 86_400, windowStart: 1_000_000 });
    renderScreen(<UsageScreen />, { backend: reading({ activity: never, usage }), account: null });
    expect((await screen.findByTestId("usage-window")).textContent).toContain("Jan 12, 13:46 UTC");
    expect(screen.getByText("Counted in the last 7 days")).toBeTruthy();
    expect(screen.getByTestId("usage-accounts").textContent).toBe("0");
    expect(screen.getByTestId("activity-empty").textContent).toBe("No activity in the last days.");
  });

  it("puts the current figures in the headline", async () => {
    renderScreen(<UsageScreen />, { scenario: "normal" });
    await screen.findByTestId("usage-bonds-locked");
    expect(screen.getByTestId("usage-bonds-locked").textContent).toBe("66,000.00");
    expect(screen.getByTestId("usage-headline").textContent).toContain("66,000.00 bonds are locked in the vault");
    expect(screen.getByTestId("usage-issued").textContent).toBe("500.00");
    expect(screen.getAllByTestId("activity-row")).toHaveLength(2);
  });
});
