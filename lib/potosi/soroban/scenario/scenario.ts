/**
 * The visitor's scenario on testnet: contracts only this tab's accounts have
 * any power over. The state (addresses, hashes and results) and the attacker's
 * key are in the tab's sessionStorage. The owner is the test account the tab
 * already has, or the one it would get, so a visitor never needs more than two.
 */
import { Keypair } from "@stellar/stellar-sdk";
import type { AttackId } from "../../break-it";
import {
  EMPTY_SCENARIO,
  nextStep,
  reviveScenario,
  verdict,
  type BreakItScenario,
  type LiveAttack,
  type ScenarioState,
} from "../../break-it-live";
import type { Address } from "../../client";
import { isPotosiError } from "../../errors";
import type { SorobanNetwork } from "../network";
import type { KeyValueStore, SessionStore } from "../store";
import { Attempt, runLiveAttack } from "./attacks";
import { ScenarioContext } from "./context";
import { runSetupStep, type StepResult } from "./setup";

export interface ScenarioOptions {
  network: SorobanNetwork;
  session: SessionStore;
  storage: KeyValueStore;
  exists(address: Address): Promise<boolean>;
  /** Friendbot, and the wait until the network knows the account. */
  fund(address: Address): Promise<void>;
}

/** Why something stopped, in one sentence. */
const reason = (error: unknown) =>
  isPotosiError(error) ? error.message : `Something unexpected happened: ${error instanceof Error ? error.message : String(error)}.`;

export class TestnetScenario implements BreakItScenario {
  private readonly stateKey: string;
  private readonly keyKey: string;
  private readonly listeners = new Set<() => void>();
  private current: ScenarioState;
  /** Goes up when the scenario is dropped: work begun before must not write to the new one. */
  private generation = 0;

  constructor(private readonly options: ScenarioOptions) {
    const { vault } = options.network.deployment;
    this.stateKey = `potosi.testnet.break-it.${vault}`;
    this.keyKey = `potosi.testnet.break-it.attacker.${vault}`;
    this.current = this.saved() ?? EMPTY_SCENARIO;
  }

  /** What this tab remembers, if its keys are still here to use it. */
  private saved(): ScenarioState | null {
    try {
      const found = reviveScenario(JSON.parse(this.options.storage.getItem(this.stateKey) ?? "null"));
      const mine = found?.owner === this.options.session.account()?.keypair.publicKey() && found?.attacker === this.attackerKey()?.publicKey();
      return mine ? found : null;
    } catch {
      return null;
    }
  }

  private attackerKey(): Keypair | null {
    const secret = this.options.storage.getItem(this.keyKey);
    return secret === null ? null : Keypair.fromSecret(secret);
  }

  state = (): ScenarioState => this.current;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  private update(generation: number, change: Partial<ScenarioState>): void {
    if (generation !== this.generation) return;
    this.current = { ...this.current, ...change };
    this.options.storage.setItem(this.stateKey, JSON.stringify(this.current));
    this.listeners.forEach((listener) => listener());
  }

  /** The two accounts, created and funded if they do not exist. */
  private async accounts(): Promise<{ owner: Keypair; attacker: Keypair }> {
    const { session, storage, exists, fund } = this.options;
    const known = session.account();
    const owner = known?.keypair ?? Keypair.random();
    // Not ready for the rest of the app, which still has to give it bonds: Start finishes it.
    if (known === null) session.saveAccount(owner, false);
    const knownAttacker = this.attackerKey();
    const attacker = knownAttacker ?? Keypair.random();
    storage.setItem(this.keyKey, attacker.secret());
    const ensure = async (address: Address, isNew: boolean) => {
      // Nobody can have funded a key made just now, so there is nothing to ask.
      if (isNew || !(await exists(address))) await fund(address);
    };
    await ensure(owner.publicKey(), known === null);
    await ensure(attacker.publicKey(), knownAttacker === null);
    return { owner, attacker };
  }

  private context(): ScenarioContext {
    const owner = this.options.session.account()?.keypair;
    const attacker = this.attackerKey();
    if (!owner || !attacker) throw new Error("the keys of this scenario are gone");
    return new ScenarioContext(this.options.network, owner, attacker, this.current.contracts);
  }

  /** Runs `work` with the owner's account to itself: the rest of the app may send from it too. */
  private exclusively<T>(work: () => Promise<T>): Promise<T> {
    const owner = this.options.session.account()?.keypair.publicKey();
    return owner === undefined ? work() : this.options.network.exclusively(owner, work);
  }

  setUp = async (): Promise<void> => {
    const { phase } = this.current;
    if (phase === "setting-up" || phase === "ready") return;
    const generation = this.generation;
    this.update(generation, { phase: "setting-up", problem: null });
    try {
      for (let step = nextStep(this.current.done); step !== null; step = nextStep(this.current.done)) {
        const started = Date.now();
        let result: StepResult = { hash: null };
        if (step.id === "accounts") {
          const { owner, attacker } = await this.accounts();
          this.update(generation, { owner: owner.publicKey(), attacker: attacker.publicKey() });
        } else {
          const { id } = step;
          result = await this.exclusively(() => runSetupStep(id, this.context(), this.current.contracts));
        }
        if (generation !== this.generation) return;
        const { created, hash } = result;
        this.update(generation, {
          contracts: created ? { ...this.current.contracts, [created.contract]: created.address } : this.current.contracts,
          done: [...this.current.done, { id: step.id, hash, seconds: (Date.now() - started) / 1000 }],
        });
      }
      this.update(generation, { phase: "ready" });
    } catch (error) {
      this.update(generation, { phase: "failed", problem: reason(error) });
    }
  };

  run = async (id: AttackId): Promise<void> => {
    if (this.current.phase !== "ready" || this.current.busy !== null) return;
    const generation = this.generation;
    let attack: LiveAttack = { id, status: "running", detail: "", steps: [], notes: [] };
    const show = (change: Partial<LiveAttack>, more: Partial<ScenarioState> = {}) => {
      attack = { ...attack, ...change };
      this.update(generation, { attacks: { ...this.current.attacks, [id]: attack }, ...more });
    };
    show({}, { busy: id });
    try {
      const attempt = new Attempt(this.context(), show);
      await this.exclusively(() => runLiveAttack(id, attempt));
      const ended = verdict(attempt.checks);
      show(ended, {
        busy: null,
        tried: this.current.tried + 1,
        through: this.current.through + (ended.status === "failed" ? 1 : 0),
      });
    } catch (error) {
      if (isPotosiError(error) && error.code !== 0) {
        // A contract refused something that had to work: that is a verdict.
        const { tried, through } = this.current;
        show({ status: "failed", detail: `Something that had to work was refused: ${error.message}` }, { busy: null, tried: tried + 1, through: through + 1 });
        return;
      }
      // No verdict: an attack that did not finish is neither rejected nor through.
      show({ status: "stopped", detail: reason(error) }, { busy: null });
    }
  };

  startOver = (): void => {
    if (this.current.busy !== null || this.current.phase === "setting-up") return;
    this.generation += 1;
    this.update(this.generation, EMPTY_SCENARIO);
  };

  /** Drops the scenario with its keys, for when the tab's test account is dropped. */
  forget(): void {
    this.generation += 1;
    this.current = EMPTY_SCENARIO;
    this.options.storage.removeItem(this.stateKey);
    this.options.storage.removeItem(this.keyKey);
  }
}
