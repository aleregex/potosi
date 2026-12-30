/**
 * Break It live on testnet: the visitor's own copy of the contracts and what
 * the six attacks did to it. This file is what the screen works on: types, the
 * list of setup steps and the verdicts, with no network and no Stellar SDK.
 * What does the work is in ./soroban/scenario.
 */
import { ATTACKS, type AttackId } from "./break-it";
import type { RecordedOracles, RecordedStep } from "./break-it-record";
import { failures, type Check } from "./break-it-rules";
import type { Address } from "./client";
import { ErrorCode, type ErrorName } from "./errors";

// --------------------------------------------------------------- the setup

export type ScenarioContract = "reflector" | "redstone" | "chainlink" | "price" | "bond" | "ptsi" | "vault";

export type SetupStepId =
  | "accounts"
  | "code"
  | `deploy-${ScenarioContract}`
  | "publish-reflector"
  | "publish-redstone"
  | "publish-chainlink"
  | "wire"
  | "verify";

export interface SetupStep {
  id: SetupStepId;
  label: string;
}

/** In this order: each contract is given the addresses of the ones before it. */
export const SETUP_STEPS: readonly SetupStep[] = [
  { id: "accounts", label: "Create your two test accounts: the owner and the attacker" },
  { id: "code", label: "Check that the contracts' code is on testnet" },
  { id: "deploy-reflector", label: "Create price source 1, a stand-in for Reflector" },
  { id: "publish-reflector", label: "Publish its first price" },
  { id: "deploy-redstone", label: "Create price source 2, a stand-in for RedStone" },
  { id: "publish-redstone", label: "Publish its first price" },
  { id: "deploy-chainlink", label: "Create price source 3, a stand-in for Chainlink" },
  { id: "publish-chainlink", label: "Publish its first price" },
  { id: "deploy-price", label: "Create the price contract over the three sources" },
  { id: "deploy-bond", label: "Create the test bond" },
  { id: "deploy-ptsi", label: "Create the PTSI token" },
  { id: "deploy-vault", label: "Create the vault, wired to the bond, PTSI and the price" },
  { id: "wire", label: "Tell PTSI that only this vault can create it" },
  { id: "verify", label: "Read the wiring back" },
];

export interface SetupRecord {
  id: SetupStepId;
  /** null when the step sends no transaction, or testnet did not say which. */
  hash: string | null;
  seconds: number;
}

/** The first step not done yet, or null when all are. */
export function nextStep(done: readonly SetupRecord[]): SetupStep | null {
  return SETUP_STEPS.find((step) => !done.some((record) => record.id === step.id)) ?? null;
}

export const setupSeconds = (done: readonly SetupRecord[]) => done.reduce((sum, record) => sum + record.seconds, 0);

// ------------------------------------------------------------- the attacks

/** What a step is for: getting ready, the attack itself, or what must still work. */
export type StepRole = "setup" | "attack" | "control";

export type LiveStep = RecordedStep & {
  role: StepRole;
  /** What an attack has to end in. */
  expected?: string;
};

export interface LiveAttack {
  id: AttackId;
  /**
   * `rejected`: everything ended as it had to. `failed`: something did not.
   * `stopped`: testnet did not let it finish, so there is no verdict.
   */
  status: "running" | "rejected" | "failed" | "stopped";
  /** Why, when it did not end as expected. */
  detail: string;
  steps: LiveStep[];
  /** Facts read from the contracts during the run. */
  notes: string[];
  oracles?: RecordedOracles;
}

/** The rejection each attack is known by. The agent attack has others besides. */
export const LIVE_EXPECTED: Record<AttackId, ErrorName> = {
  "over-mint": "AboveLimit",
  "lying-oracle": "PriceDeviation",
  "frozen-collateral": "PositionFrozen",
  "thieving-agent": "NotAuthorized",
  // The price is hours old, not 96 h: the limit has moved, minting is not paused.
  weekend: "AboveLimit",
  february: "NotEnoughOracles",
};

/** What the network itself answers when a signature is missing. No contract code is involved. */
export const MISSING_SIGNATURE = "Error(Auth, InvalidAction)";

export const errorLabel = (name: ErrorName) => `${name} (${ErrorCode[name]})`;

/** What a step of an attack ended in, as text to compare with `expected`. */
export function observed(step: LiveStep): string | null {
  if (step.kind === "simulation") return `${step.errorName} (${step.errorCode})`;
  return step.kind === "failed-tx" ? step.errorName : null;
}

/** The rejection to put in the heading of an attack, once it was seen. */
export function mainRejection(attack: LiveAttack): string | null {
  const wanted = errorLabel(LIVE_EXPECTED[attack.id]);
  const seen = attack.steps.filter((step) => step.role === "attack").map(observed);
  return seen.includes(wanted) ? wanted : (seen.find((text) => text !== null) ?? null);
}

export function verdict(checks: Check[]): Pick<LiveAttack, "status" | "detail"> {
  const wrong = failures(checks);
  return wrong.length === 0 ? { status: "rejected", detail: "as expected" } : { status: "failed", detail: wrong.join("; ") };
}

// --------------------------------------------------------------- the state

export interface ScenarioState {
  phase: "none" | "setting-up" | "failed" | "ready";
  /** Admin, bond issuer and price reporter of this scenario, and nothing outside it. */
  owner: Address | null;
  attacker: Address | null;
  contracts: Partial<Record<ScenarioContract, Address>>;
  done: SetupRecord[];
  /** Why the setup stopped, in one sentence. */
  problem: string | null;
  /** The attack now running. One at a time: they share the scenario. */
  busy: AttackId | null;
  attacks: Partial<Record<AttackId, LiveAttack>>;
  /** Attacks that reached a verdict, and those that did not end as expected. */
  tried: number;
  through: number;
}

export const EMPTY_SCENARIO: ScenarioState = {
  phase: "none",
  owner: null,
  attacker: null,
  contracts: {},
  done: [],
  problem: null,
  busy: null,
  attacks: {},
  tried: 0,
  through: 0,
};

/** The visitor's scenario. It never holds or shows a key. */
export interface BreakItScenario {
  /** The same object until something changes. */
  state(): ScenarioState;
  subscribe(listener: () => void): () => void;
  /** Deploys what is missing. After a failure it goes on from the step that failed. */
  setUp(): Promise<void>;
  run(id: AttackId): Promise<void>;
  /** Forgets the contracts and the results. The two accounts are kept, so nothing is funded again. */
  startOver(): void;
}

/**
 * A state as this tab saved it, or null when it is not one. Whatever was going
 * on when the page closed is over: its result was not seen.
 */
export function reviveScenario(value: unknown): ScenarioState | null {
  if (typeof value !== "object" || value === null) return null;
  const saved = value as ScenarioState;
  if (typeof saved.owner !== "string" || typeof saved.attacker !== "string" || !Array.isArray(saved.done)) return null;
  if (typeof saved.contracts !== "object" || typeof saved.attacks !== "object") return null;
  const attacks = { ...saved.attacks };
  for (const { id } of ATTACKS) {
    const attack = attacks[id];
    if (attack?.status === "running") attacks[id] = { ...attack, status: "stopped", detail: "The page was closed before it finished." };
  }
  const complete = nextStep(saved.done) === null;
  return {
    ...EMPTY_SCENARIO,
    ...saved,
    attacks,
    busy: null,
    phase: complete ? "ready" : saved.done.length === 0 ? "none" : "failed",
    problem: complete || saved.done.length === 0 ? null : (saved.problem ?? "The page was closed before the setup finished."),
  };
}
