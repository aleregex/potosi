import { describe, expect, it } from "vitest";
import { ATTACKS } from "../break-it";
import {
  EMPTY_SCENARIO,
  LIVE_EXPECTED,
  SETUP_STEPS,
  errorLabel,
  mainRejection,
  nextStep,
  reviveScenario,
  verdict,
  type LiveAttack,
  type LiveStep,
  type ScenarioState,
} from "../break-it-live";

const refusal = (errorName: string, errorCode: number): LiveStep => ({ role: "attack", label: "x", kind: "simulation", errorName, errorCode });
const attack = (id: LiveAttack["id"], steps: LiveStep[], status: LiveAttack["status"] = "rejected"): LiveAttack => ({ id, status, detail: "", steps, notes: [] });
const allDone = SETUP_STEPS.map(({ id }) => ({ id, hash: null, seconds: 1 }));

describe("the setup plan", () => {
  it("creates every contract after the ones it is given", () => {
    const order = SETUP_STEPS.map(({ id }) => id);
    const before = (a: string, b: string) => expect(order.indexOf(a as never)).toBeLessThan(order.indexOf(b as never));
    for (const oracle of ["reflector", "redstone", "chainlink"]) {
      before(`deploy-${oracle}`, `publish-${oracle}`);
      before(`publish-${oracle}`, "deploy-price");
    }
    for (const contract of ["price", "bond", "ptsi"]) before(`deploy-${contract}`, "deploy-vault");
    before("deploy-vault", "wire");
    expect(new Set(order).size).toBe(order.length);
  });

  it("goes on from the first step that is missing", () => {
    expect(nextStep([])?.id).toBe("accounts");
    expect(nextStep(allDone.slice(0, 5))?.id).toBe(SETUP_STEPS[5].id);
    expect(nextStep(allDone)).toBeNull();
  });
});

describe("verdicts", () => {
  it("needs checks, and all of them", () => {
    expect(verdict([]).status).toBe("failed");
    expect(verdict([{ ok: true, what: "a" }]).status).toBe("rejected");
    expect(verdict([{ ok: true, what: "a" }, { ok: false, what: "b" }])).toEqual({ status: "failed", detail: "b" });
  });

  it("names the rejection the attack is known by, or the one that came instead", () => {
    expect(errorLabel("AboveLimit")).toBe("AboveLimit (4)");
    const agent = attack("thieving-agent", [
      { role: "attack", label: "x", kind: "failed-tx", hash: "ab", errorName: "Error(Auth, InvalidAction)" },
      refusal("AgentLimitExceeded", 15),
      refusal("NotAuthorized", 1),
    ]);
    expect(mainRejection(agent)).toBe("NotAuthorized (1)");
    expect(mainRejection(attack("over-mint", [refusal("StalePrice", 5)]))).toBe("StalePrice (5)");
    expect(mainRejection(attack("over-mint", [{ role: "setup", label: "x", kind: "tx", hash: "ab" }]))).toBeNull();
  });

  it("expects a rejection for each of the five attacks", () => {
    expect(Object.keys(LIVE_EXPECTED).sort()).toEqual(ATTACKS.map(({ id }) => id).sort());
  });
});

describe("a saved scenario", () => {
  const saved: ScenarioState = { ...EMPTY_SCENARIO, phase: "ready", owner: "G1", attacker: "G2", done: allDone, busy: "over-mint" };

  it("comes back ready, with a run that was cut short marked as such", () => {
    const attacks = { "over-mint": attack("over-mint", [], "running"), weekend: attack("weekend", []) };
    const found = reviveScenario({ ...saved, attacks })!;
    expect(found).toMatchObject({ phase: "ready", busy: null });
    expect(found.attacks["over-mint"]?.status).toBe("stopped");
    expect(found.attacks.weekend?.status).toBe("rejected");
  });

  it("offers to go on when the setup was cut short", () => {
    const found = reviveScenario({ ...saved, phase: "setting-up", done: allDone.slice(0, 4) })!;
    expect(found.phase).toBe("failed");
    expect(found.problem).toContain("before the setup finished");
  });

  it("is ignored when it is not one", () => {
    for (const value of [null, 3, {}, { owner: "G1" }, EMPTY_SCENARIO]) expect(reviveScenario(value)).toBeNull();
  });
});
