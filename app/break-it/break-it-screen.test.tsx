import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ATTACKS, runAttack } from "@/lib/potosi";
import { renderScreen, type Scenario } from "@/tests/render";
import { BreakItScreen } from "./break-it-screen";

const tried = () => screen.getByTestId("attacks-tried").textContent;
const through = () => screen.getByTestId("attacks-through").textContent;

describe("Break It screen", () => {
  it.each<Scenario>(["empty", "normal", "frozen"])("renders in the %s scenario", (scenario) => {
    renderScreen(<BreakItScreen />, { scenario });
    for (const attack of ATTACKS) expect(screen.getByTestId(`attack-${attack.id}`)).toBeTruthy();
    expect(tried()).toBe("0");
    expect(through()).toBe("0");
  });

  it("works with no account and shows the exact call of each attack", async () => {
    const user = userEvent.setup();
    const { world } = renderScreen(<BreakItScreen />, { account: null });
    const before = world.history();
    for (const attack of ATTACKS) {
      await user.click(screen.getByTestId(`attack-${attack.id}`));
      const outcome = runAttack(attack.id);
      expect(screen.getByText(outcome.call, { selector: "p" })).toBeTruthy();
      expect(screen.getByTestId(`attack-${attack.id}-code`).textContent).toBe(`${outcome.errorName} (${outcome.code})`);
    }
    expect(tried()).toBe("5");
    expect(through()).toBe("0");
    expect(screen.getAllByText("Simulated run, no network")).toHaveLength(5);
    // The attacks leave the visitor's own world alone.
    expect(world.history()).toEqual(before);
  });

  it("counts a repeated attack and lets nothing through", async () => {
    const user = userEvent.setup();
    renderScreen(<BreakItScreen />, { account: null });
    await user.click(screen.getByTestId("attack-weekend"));
    await user.click(screen.getByTestId("attack-weekend"));
    expect(tried()).toBe("2");
    expect(through()).toBe("0");
  });
});
