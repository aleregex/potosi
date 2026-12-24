// @vitest-environment node
import { Address, Keypair, StrKey } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { SETUP_STEPS } from "../../break-it-live";
import { PotosiError } from "../../errors";
import { TESTNET_DEPLOYMENT } from "../deployment";
import type { Creation, Invocation, SorobanNetwork } from "../network";
import { SessionStore, memoryStore, type KeyValueStore } from "../store";
import { Attempt } from "./attacks";
import { ScenarioContext } from "./context";
import { WASM } from "./plan";
import { TestnetScenario } from "./scenario";

let serial = 0;
const newContract = () => StrKey.encodeContract(new Uint8Array(32).fill((serial += 1)));

/** Answers the setup without a network, and writes down what was asked of it. */
function fakeNetwork() {
  const log: string[] = [];
  const touched = new Set<string>();
  const created: string[] = [];
  let vaultOfPtsi: string | null = null;
  let failOn: string | null = null;
  const hash = () => (log.length + 0x1000).toString(16).padStart(64, "0");
  const network = {
    deployment: TESTNET_DEPLOYMENT,
    missing: [] as string[],
    refusalText: null as string | null,
    ledgerTime: async () => 1_798_000_000,
    exclusively: async (_account: string, work: () => Promise<unknown>) => work(),
    missingCode: async () => network.missing,
    create: async (signer: Keypair, { args }: Creation) => {
      if (failOn === `create ${created.length}`) throw new PotosiError("NetworkUnavailable");
      const contractId = newContract();
      created.push(contractId);
      log.push(`create by ${signer.publicKey()} with ${args.length}`);
      return { hash: hash(), contractId };
    },
    invoke: async (_signer: Keypair, { contractId, method, args }: Invocation) => {
      touched.add(contractId);
      log.push(method);
      if (method === "set_vault") vaultOfPtsi = Address.fromScVal(args[0]).toString();
      return { hash: hash() };
    },
    view: async (contractId: string, method: string) => {
      touched.add(contractId);
      const [reflector, redstone, chainlink, price, bond, ptsi] = created.slice(-7);
      const replies: Record<string, unknown> = {
        contracts: { bond, ptsi, price },
        vault: vaultOfPtsi,
        oracles: [reflector, redstone, chainlink],
        admin: owner(),
        mint_price: 10_850_000n,
        max_ltv_bps: 9_000,
      };
      return replies[method];
    },
    refusal: async () => network.refusalText,
  };
  let owner = () => "";
  return {
    network: network as unknown as SorobanNetwork,
    control: network,
    log,
    touched,
    created,
    failOn: (what: string | null) => (failOn = what),
    ownedBy: (read: () => string) => (owner = read),
  };
}

function visit(storage: KeyValueStore = memoryStore(), fake = fakeNetwork()) {
  const session = new SessionStore(storage, TESTNET_DEPLOYMENT.vault);
  const funded: string[] = [];
  fake.ownedBy(() => session.account()!.keypair.publicKey());
  const scenario = new TestnetScenario({
    network: fake.network,
    session,
    storage,
    exists: async (address) => funded.includes(address),
    fund: async (address) => void funded.push(address),
  });
  return { ...fake, fake, storage, session, funded, scenario };
}

describe("setting up a scenario", () => {
  it("makes seven contracts for two new accounts and touches none of the shared ones", async () => {
    const { scenario, funded, created, touched, session } = visit();
    await scenario.setUp();
    const state = scenario.state();
    expect(state).toMatchObject({ phase: "ready", problem: null });
    expect(state.done.map(({ id }) => id)).toEqual(SETUP_STEPS.map(({ id }) => id));
    expect(funded).toEqual([state.owner, state.attacker]);
    expect(session.account()?.keypair.publicKey()).toBe(state.owner);
    expect(Object.values(state.contracts).sort()).toEqual([...created].sort());
    expect(created).toHaveLength(7);
    const { bond, price, ptsi, vault, oracles } = TESTNET_DEPLOYMENT;
    for (const shared of [bond, price, ptsi, vault, ...oracles.map(({ contractId }) => contractId)]) expect(touched.has(shared)).toBe(false);
  });

  it("uses the test account the tab already has", async () => {
    const { scenario, session, funded } = visit();
    const mine = Keypair.random();
    session.saveAccount(mine, true);
    funded.push(mine.publicKey());
    await scenario.setUp();
    expect(scenario.state().owner).toBe(mine.publicKey());
    expect(funded).toHaveLength(2);
  });

  it("keeps what was made when it fails, and goes on from there", async () => {
    const { scenario, failOn, created, funded } = visit();
    failOn("create 3");
    await scenario.setUp();
    expect(scenario.state().phase).toBe("failed");
    expect(scenario.state().problem).toContain("did not answer");
    const kept = [...created];
    failOn(null);
    await scenario.setUp();
    expect(scenario.state().phase).toBe("ready");
    expect(created.slice(0, 3)).toEqual(kept);
    expect(created).toHaveLength(7);
    expect(funded).toHaveLength(2);
  });

  it("stops before creating anything when the code has expired", async () => {
    const { scenario, control, created } = visit();
    control.missing = [WASM.bond];
    await scenario.setUp();
    expect(scenario.state().phase).toBe("failed");
    expect(scenario.state().problem).toContain("The code of bond has expired on testnet");
    expect(created).toHaveLength(0);
  });

  it("never puts a secret key in the state, and forgets both keys when asked", async () => {
    const { scenario, session, storage } = visit();
    await scenario.setUp();
    expect(JSON.stringify(scenario.state())).not.toMatch(/\bS[A-Z2-7]{55}\b/);
    expect(new TestnetScenario({ network: fakeNetwork().network, session, storage, exists: async () => true, fund: async () => {} }).state().phase).toBe("ready");
    session.clear();
    // Without its owner's key a saved scenario is of no use.
    expect(new TestnetScenario({ network: fakeNetwork().network, session, storage, exists: async () => true, fund: async () => {} }).state().phase).toBe("none");
    scenario.forget();
    expect(scenario.state().phase).toBe("none");
  });

  it("starts over with new contracts and the same accounts", async () => {
    const { scenario, funded } = visit();
    await scenario.setUp();
    const { owner, attacker, contracts } = scenario.state();
    scenario.startOver();
    expect(scenario.state().phase).toBe("none");
    await scenario.setUp();
    expect(scenario.state()).toMatchObject({ phase: "ready", owner, attacker });
    expect(scenario.state().contracts.vault).not.toBe(contracts.vault);
    expect(funded).toHaveLength(2);
  });
});

describe("judging a refusal", () => {
  const judged = async (text: string | null) => {
    const { network, control } = fakeNetwork();
    control.refusalText = text;
    const context = new ScenarioContext(network, Keypair.random(), Keypair.random(), { vault: newContract() });
    const attempt = new Attempt(context, () => {});
    await attempt.refused("the attack", "AboveLimit", context.attacker, "mint", []);
    return attempt;
  };

  it("passes only on the exact contract error", async () => {
    const good = await judged("HostError: Error(Contract, #4)\nEvent log: Error(Contract, #5)");
    expect(good.checks).toEqual([{ ok: true, what: expect.any(String) }]);
    expect(good.steps).toEqual([
      { role: "attack", label: "the attack", kind: "simulation", errorCode: 4, errorName: "AboveLimit", expected: "AboveLimit (4)" },
    ]);
    const other = await judged("HostError: Error(Contract, #5)");
    expect(other.checks[0]).toMatchObject({ ok: false, what: "the attack: expected AboveLimit (4), but error 5" });
    expect(other.steps[0]).toMatchObject({ errorName: "StalePrice", expected: "AboveLimit (4)" });
  });

  it("fails when the call is accepted, or refused by something that is not the contract", async () => {
    const accepted = await judged(null);
    expect(accepted.checks[0]).toMatchObject({ ok: false, what: expect.stringContaining("it was accepted") });
    expect(accepted.steps).toEqual([]);
    expect((await judged("HostError: Error(Budget, ExceededLimit)")).checks[0].ok).toBe(false);
  });
});
