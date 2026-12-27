import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MockWorld } from "@/lib/potosi";
import { renderScreen, type Scenario } from "@/tests/render";
import { EvidenceScreen } from "./evidence-screen";

describe("Evidence screen", () => {
  it.each<Scenario>(["empty", "normal", "frozen"])("says the data is simulated in the %s scenario", async (scenario) => {
    const { world } = renderScreen(<EvidenceScreen />, { scenario });
    expect(screen.getByTestId("evidence-mode").textContent).toBe("simulated data");
    expect(screen.getAllByText("not deployed in this mode")).toHaveLength(3);
    const count = world.history().length;
    await waitFor(() => expect(screen.queryAllByTestId("evidence-row")).toHaveLength(count));
  });

  it("lists the session's operations, newest first, with simulated hashes", async () => {
    const { world } = renderScreen(<EvidenceScreen />, { scenario: "normal" });
    const rows = await screen.findAllByTestId("evidence-row");
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("mint(demo-TEST, 500.00)");
    expect(rows[1].textContent).toContain("deposit(demo-TEST, 1,000.00)");
    const [deposit, mint] = world.history();
    expect(rows[0].textContent).toContain(mint.hash);
    expect(rows[1].textContent).toContain(deposit.hash);
    expect(mint.hash.startsWith("sim-")).toBe(true);
    for (const row of rows) expect(within(row).queryByRole("link")).toBeNull();
    // The only links are to the pages that show real transactions, and none is to an explorer.
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/proof", "/accounts"]);
  });

  it("says that the list is the visitor's own before anything is read", () => {
    renderScreen(<EvidenceScreen />, { world: new MockWorld(), account: null });
    expect(screen.getByTestId("evidence-elsewhere").textContent).toContain("it is empty until you do something");
  });

  it("shows an empty state with no account and no operations", async () => {
    renderScreen(<EvidenceScreen />, { world: new MockWorld(), account: null });
    expect(await screen.findByTestId("evidence-empty")).toBeTruthy();
    expect(screen.queryByTestId("evidence-row")).toBeNull();
    expect(screen.getByTestId("evidence-mode").textContent).toBe("simulated data");
  });
});
