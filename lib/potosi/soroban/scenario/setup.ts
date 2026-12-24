/** The setup steps: each does one thing on testnet, signed by the visitor's own account. */
import type { ScenarioContract, SetupStepId } from "../../break-it-live";
import { encodeAddress, encodeAmount, readStrings } from "../codec";
import { PotosiError } from "../../errors";
import type { ScenarioContext } from "./context";
import { FIRST_NAV, ORACLES, WASM, constructorArgs, oraclePrice, u64, wasmOf } from "./plan";
import type { Address } from "../../client";

export interface StepResult {
  hash: string | null;
  /** The contract the step created. */
  created?: { contract: ScenarioContract; address: Address };
}

const NOTHING_SENT: StepResult = { hash: null };

async function checkCode({ network }: ScenarioContext): Promise<StepResult> {
  const missing = await network.missingCode(Object.values(WASM));
  if (missing.length === 0) return NOTHING_SENT;
  const names = Object.entries(WASM).flatMap(([name, hash]) => (missing.includes(hash) ? [name] : []));
  throw new PotosiError("NotAvailable", `The code of ${names.join(", ")} has expired on testnet, so it cannot be created from here.`);
}

/** PTSI takes the name of its vault once, so a repeat of this step must not send it again. */
async function wire(context: ScenarioContext): Promise<StepResult> {
  const vault = context.id("vault");
  if ((await context.view("ptsi", "vault")) === vault) return NOTHING_SENT;
  const { hash } = await context.network.invoke(context.owner, {
    contractId: context.id("ptsi"),
    method: "set_vault",
    args: [encodeAddress(vault)],
  });
  return { hash };
}

/** The contracts have to answer the addresses they were given. */
async function verify(context: ScenarioContext): Promise<StepResult> {
  const [contracts, named, sources, admin, issuance] = await Promise.all([
    context.view("vault", "contracts") as Promise<Record<string, unknown>>,
    context.view("ptsi", "vault"),
    context.view("price", "oracles").then(readStrings),
    context.view("vault", "admin"),
    context.terms(),
  ]);
  const wired =
    (["bond", "ptsi", "price"] as const).every((name) => contracts[name] === context.id(name)) &&
    named === context.id("vault") &&
    sources.join() === ORACLES.map((oracle) => context.id(oracle.contract)).join() &&
    admin === context.owner.publicKey() &&
    issuance.price > 0n &&
    issuance.ltvBps > 0;
  if (!wired) throw new PotosiError("InvalidConfig", "The new contracts do not answer what they were given.");
  return NOTHING_SENT;
}

/** Runs one step after `accounts`, which is not about contracts. */
export async function runSetupStep(
  id: Exclude<SetupStepId, "accounts">,
  context: ScenarioContext,
  contracts: Partial<Record<ScenarioContract, Address>>,
): Promise<StepResult> {
  if (id === "code") return checkCode(context);
  if (id === "wire") return wire(context);
  if (id === "verify") return verify(context);

  const { network, owner } = context;
  const now = await network.ledgerTime();
  const [action, name] = id.split("-") as ["deploy" | "publish", ScenarioContract];
  if (action === "publish") {
    const oracle = ORACLES.find((plan) => plan.contract === name)!;
    const { hash } = await network.invoke(owner, {
      contractId: context.id(name),
      method: "set_price",
      args: [encodeAmount(oraclePrice(FIRST_NAV, oracle)), u64(now)],
    });
    return { hash };
  }
  const { hash, contractId } = await network.create(owner, {
    wasmHash: wasmOf(name),
    args: constructorArgs(name, { owner: owner.publicKey(), contracts, now }),
  });
  return { hash, created: { contract: name, address: contractId } };
}
