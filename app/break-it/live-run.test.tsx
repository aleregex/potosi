import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ATTACKS } from "@/lib/potosi";
import { SAMPLE_HASH, sampleRecord } from "@/lib/potosi/__tests__/break-it-record.sample";
import { EMPTY_SCENARIO, SETUP_STEPS, type BreakItScenario, type LiveAttack, type ScenarioState } from "@/lib/potosi/break-it-live";
import { loadBreakItRecord } from "@/lib/potosi/break-it-record";
import { renderScreen, slowBackend } from "@/tests/render";
import { BreakItScreen } from "./break-it-screen";

const record = sampleRecord();
const recorded = loadBreakItRecord(JSON.stringify(record), record.vault);
const done = SETUP_STEPS.map(({ id }) => ({ id, hash: id === "accounts" ? null : SAMPLE_HASH, seconds: 5 }));
const READY: ScenarioState = {
  ...EMPTY_SCENARIO,
  phase: "ready",
  owner: "GOWNER",
  attacker: "GATTACKER",
  contracts: { vault: "CVAULT" },
  done,
};

/** The screen on testnet, over a scenario the test moves by hand. */
function show(initial: ScenarioState) {
  let state = initial;
  const listeners = new Set<() => void>();
  const scenario = {
    state: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    setUp: vi.fn(async () => {}),
    run: vi.fn(async () => {}),
    startOver: vi.fn(),
  } satisfies BreakItScenario;
  renderScreen(<BreakItScreen recorded={recorded} />, { backend: { ...slowBackend().backend, breakIt: scenario }, account: null });
  const change = (next: Partial<ScenarioState>) =>
    act(() => {
      state = { ...state, ...next };
      listeners.forEach((listener) => listener());
    });
  return { scenario, change };
}

const button = (id: string) => screen.getByTestId(`attack-${id}`) as HTMLButtonElement;

describe("Break It live on testnet", () => {
  it("asks for the setup first, and shows neither the record nor the simulation", async () => {
    const { scenario } = show(EMPTY_SCENARIO);
    for (const { id } of ATTACKS) expect(button(id).disabled).toBe(true);
    expect(screen.queryByTestId("recorded-run")).toBeNull();
    expect(screen.queryByTestId("break-it-simulated")).toBeNull();
    await userEvent.setup().click(screen.getByTestId("scenario-setup"));
    expect(scenario.setUp).toHaveBeenCalledOnce();
  });

  it("ticks off the steps, each with its transaction", () => {
    show({ ...EMPTY_SCENARIO, phase: "setting-up", done: done.slice(0, 3) });
    expect(screen.getByTestId("scenario-progress").textContent).toContain("Step 4 of 14");
    const step = (index: number) => screen.getByTestId(`scenario-step-${SETUP_STEPS[index].id}`);
    expect([0, 2, 3, 4].map((index) => step(index).dataset.status)).toEqual(["done", "done", "running", "waiting"]);
    expect(within(step(2)).getByRole("link").getAttribute("href")).toContain(SAMPLE_HASH);
    expect(within(step(0)).queryByRole("link")).toBeNull();
  });

  it("falls back to the record, labelled as not live, when the setup fails", () => {
    show({ ...EMPTY_SCENARIO, phase: "failed", done: done.slice(0, 3), problem: "Testnet did not answer." });
    expect(screen.getByTestId("scenario-problem").textContent).toContain("Testnet did not answer.");
    expect(screen.getByRole("heading", { name: "Recorded run from 2026-01-02, not live" })).toBeTruthy();
    expect(screen.getByTestId("break-it-simulated")).toBeTruthy();
    expect(screen.getByTestId("scenario-setup").textContent).toBe("Continue the setup");
  });

  it("runs one attack at a time and shows what came back next to what had to", async () => {
    const { scenario, change } = show(READY);
    await userEvent.setup().click(button("over-mint"));
    expect(scenario.run).toHaveBeenCalledWith("over-mint");
    const attack: LiveAttack = { id: "over-mint", status: "running", detail: "", steps: [], notes: [] };
    change({ busy: "over-mint", attacks: { "over-mint": attack } });
    for (const { id } of ATTACKS) expect(button(id).disabled).toBe(true);

    attack.steps = [
      { role: "attack", label: "Asks for one unit more", kind: "simulation", errorCode: 4, errorName: "AboveLimit", expected: "AboveLimit (4)" },
      { role: "control", label: "Gets what the limit allows", kind: "tx", hash: SAMPLE_HASH },
    ];
    change({ busy: null, tried: 1, attacks: { "over-mint": { ...attack, status: "rejected" } } });
    expect(screen.getByTestId("attack-over-mint-verdict").textContent).toBe("Rejected as expected");
    expect(screen.getByTestId("attack-over-mint-code").textContent).toBe("AboveLimit (4)");
    expect(screen.getByTestId("attack-over-mint-expected").textContent).toBe("Expected: AboveLimit (4)");
    expect(screen.getByTestId("attack-over-mint-attack").textContent).toContain("Rejected in simulation, not sent");
    expect(within(screen.getByTestId("attack-over-mint-control")).getByRole("link").getAttribute("title")).toBe(SAMPLE_HASH);
    expect(screen.getByTestId("attacks-tried").textContent).toBe("1");
    expect(screen.queryByTestId("recorded-run")).toBeNull();
  });

  it("shows the February loans next to what the visitor's contracts answered", () => {
    const refusal = { role: "attack", label: "Loan", kind: "simulation", errorCode: 7, errorName: "NotEnoughOracles", expected: "NotEnoughOracles (7)" } as const;
    const { change } = show({ ...READY, attacks: { february: { id: "february", status: "rejected", detail: "", steps: [refusal, refusal, refusal], notes: [] } } });
    expect(screen.getByTestId("attack-february-code").textContent).toBe("NotEnoughOracles (7)");
    expect(screen.getByTestId("february-replay").textContent).toContain("on your own contracts. It is not the pool where it happened.");
    expect(screen.getAllByTestId("february-loan").map((row) => row.textContent)).toEqual(["1$14,000.00Refused", "2$1,000,196.70Refused", "3$9,857,140.35Refused"]);
    expect(screen.getByTestId("february-potosi").textContent).toBe("$0.00");
    // A loan the contracts did not refuse is never shown as refused.
    change({ attacks: { february: { id: "february", status: "failed", detail: "", steps: [refusal, refusal], notes: [] } } });
    expect(screen.getAllByTestId("february-loan")[2].textContent).toContain("Not refused");
    expect(screen.getByTestId("february-potosi").textContent).toBe("—");
    expect(screen.queryByTestId("february-reason")).toBeNull();
  });

  it("gives no verdict to an attack testnet did not let finish, and offers the record", () => {
    show({ ...READY, attacks: { weekend: { id: "weekend", status: "stopped", detail: "No answer.", steps: [], notes: [] } } });
    expect(screen.getByTestId("attack-weekend-verdict").textContent).toBe("Did not finish");
    expect(screen.getByTestId("attacks-tried").textContent).toBe("0");
    expect(screen.getByTestId("recorded-run").textContent).toContain("not live");
    expect(button("weekend").disabled).toBe(false);
  });
});
