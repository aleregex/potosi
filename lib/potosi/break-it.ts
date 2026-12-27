/**
 * The attacks behind the Break It screen. Each run builds its own simulated
 * world, sets the scene with real operations and sends the attack through the
 * same rules as everything else. Nothing is shared between runs.
 */
import type { Address, Operation } from "./client";
import { describeCall, formatAge } from "./describe";
import { isPotosiError, type ErrorCodeValue, type ErrorName, type PotosiError } from "./errors";
import { FEBRUARY, largestLoan } from "./february";
import { MockWorld } from "./mock/world";
import { DAY, HOUR } from "./params";
import { maxDebt, type OracleStatus } from "./pricing";
import { SCALE, formatAmount, formatBps } from "./units";

export type AttackId = "over-mint" | "lying-oracle" | "frozen-collateral" | "thieving-agent" | "weekend" | "february";

export interface Attack {
  id: AttackId;
  title: string;
  /** One sentence saying what it is about to try. */
  intent: string;
  /** The rejection it has to end in. */
  expected: ErrorName;
}

export const ATTACKS: readonly Attack[] = [
  {
    id: "over-mint",
    title: "Take too many dollars",
    intent: "Get the smallest possible amount of PTSI above the limit of an account in the vault.",
    expected: "AboveLimit",
  },
  {
    id: "lying-oracle",
    title: "Lying price source",
    intent: "Make one price source report double the price, then get the dollars the doubled price would allow.",
    expected: "AboveLimit",
  },
  {
    id: "frozen-collateral",
    title: "Frozen bonds",
    intent: "Get dollars from an account in the vault whose bond the issuer froze.",
    expected: "PositionFrozen",
  },
  {
    id: "thieving-agent",
    title: "Thieving agent",
    intent: "Use the agent key to withdraw the owner's collateral.",
    expected: "NotAuthorized",
  },
  {
    id: "weekend",
    title: "Weekend",
    intent: "Get the most dollars possible when the last official price is 100 hours old.",
    expected: "StalePrice",
  },
  {
    id: "february",
    title: "The February attack, replayed",
    intent: "Take the three loans that were taken on 22 February 2026, when one trade moved a bond's market price about 100 times.",
    expected: "NotEnoughOracles",
  },
];

/** What the oracles said during an attack on the price, and what it did to the price. */
export interface OracleEvidence {
  readings: Array<{
    name: string;
    /** null when the source gave no price. */
    price: bigint | null;
    /** False when the reading was left out of the median. */
    counted: boolean;
    /** Why it was left out, in words. null when it counted. */
    reason: string | null;
  }>;
  priceBefore: bigint | null;
  priceAfter: bigint | null;
  /** True when the mint price is the same before and after the attack. */
  unchanged: boolean;
}

export interface AttackOutcome {
  id: AttackId;
  /** The exact call that was sent. */
  call: string;
  rejected: boolean;
  errorName: ErrorName | null;
  code: ErrorCodeValue | null;
  /** The rejection sentence. */
  message: string | null;
  /** True when the attack succeeded or was rejected for a reason other than the expected one. */
  gotThrough: boolean;
  /** Plain facts about the run. */
  notes: string[];
  /** The legitimate version of the same action, run in the same world. */
  control: { call: string; ok: boolean };
  /** Present for attacks on the price. */
  oracles: OracleEvidence | null;
}

interface Step {
  signer: Address;
  operation: Operation;
}

interface Scene {
  world: MockWorld;
  attack: Step;
  /** The legitimate version, or how to get to it once the attack has been sent. */
  control: Step | (() => Step);
  notes: string[];
  oracles?: OracleEvidence;
}

const DROP_REASONS: Record<Exclude<OracleStatus, "ok">, string> = {
  failed: "gave no price",
  stale: "too old",
  out_of_range: "too far from the official price",
};

const COLLATERAL = 1_000n * SCALE;

/** A fresh world where each of these accounts has bonds deposited. */
function worldWithPositions(...users: Address[]): MockWorld {
  const world = new MockWorld();
  for (const user of users) {
    world.faucet(user);
    world.execute(user, { kind: "deposit", user, amount: COLLATERAL });
  }
  return world;
}

function mint(user: Address, amount: bigint): Step {
  return { signer: user, operation: { kind: "mint", user, amount } };
}

function price(value: bigint | null): string {
  return value === null ? "unavailable" : `$${formatAmount(value, { minDecimals: 7 })}`;
}

const SCENES: Record<AttackId, () => Scene> = {
  "over-mint": () => {
    const world = worldWithPositions("attacker");
    const { available } = world.limit("attacker");
    return {
      world,
      attack: mint("attacker", available + 1n),
      control: mint("attacker", available),
      notes: [`The limit of that account is ${formatAmount(available)} PTSI.`],
    };
  },

  "lying-oracle": () => {
    const world = worldWithPositions("attacker");
    const before = world.price();
    world.tamperOracle("Reflector", { multiplierBps: 20_000 });
    const after = world.price();
    const liar = after.oracles.find((oracle) => oracle.name === "Reflector");
    const dreamed = maxDebt(COLLATERAL, liar?.price ?? 0n, after.maxLtvBps);
    const honest = world.limit("attacker").available;
    return {
      world,
      attack: mint("attacker", dreamed),
      control: mint("attacker", honest),
      notes: [
        `Reflector reports ${price(liar?.price ?? null)} and the median drops it (${liar?.status.replaceAll("_", " ")}).`,
        `Price for getting dollars before: ${price(before.mintPrice)}. After: ${price(after.mintPrice)}.`,
        `The true limit is ${formatAmount(honest)} PTSI.`,
      ],
      oracles: {
        readings: after.oracles.map((oracle) => ({
          name: oracle.name,
          price: oracle.price,
          counted: oracle.status === "ok",
          reason: oracle.status === "ok" ? null : DROP_REASONS[oracle.status],
        })),
        priceBefore: before.mintPrice,
        priceAfter: after.mintPrice,
        unchanged: before.mintPrice !== null && before.mintPrice === after.mintPrice,
      },
    };
  },

  "frozen-collateral": () => {
    const world = worldWithPositions("attacker", "neighbor");
    world.issuerFreeze("attacker");
    world.execute("anyone", { kind: "sync_freeze", user: "attacker" });
    return {
      world,
      attack: mint("attacker", 100n * SCALE),
      control: mint("neighbor", 100n * SCALE),
      notes: ["The issuer froze the attacker's bond. The neighbor's account in the vault is a separate one."],
    };
  },

  "thieving-agent": () => {
    const world = worldWithPositions("owner");
    const amount = 100n * SCALE;
    world.execute("owner", {
      kind: "set_agent",
      user: "owner",
      agent: "agent",
      limits: { maxPerOp: amount, maxPerDay: amount, expiresAt: world.now() + 30 * DAY },
    });
    world.execute("owner", { kind: "approve_topups", user: "owner", amount, expiresAt: world.now() + 30 * DAY });
    return {
      world,
      attack: { signer: "agent", operation: { kind: "withdraw", user: "owner", amount: COLLATERAL } },
      control: { signer: "agent", operation: { kind: "agent_topup", agent: "agent", user: "owner", amount } },
      notes: [
        "The call is signed by the agent key, not by the owner.",
        `The owner allowed this agent to top up at most ${formatAmount(amount)} TBOND a day.`,
      ],
    };
  },

  weekend: () => {
    const world = worldWithPositions("attacker");
    const debt = 500n * SCALE;
    world.execute("attacker", { kind: "mint", user: "attacker", amount: debt });
    // The issuer stops publishing, as over a long holiday weekend.
    world.setReporterHalted(true);
    world.advance(100 * HOUR - world.price().stalenessSecs);
    const info = world.price();
    const lastLtv = world.params.ltvAgedBps;
    const maximum = maxDebt(COLLATERAL, info.navAccrued, lastLtv) - debt;
    return {
      world,
      attack: mint("attacker", maximum),
      control: { signer: "attacker", operation: { kind: "repay", user: "attacker", amount: debt } },
      notes: [
        `The last official price is ${formatAge(info.stalenessSecs)} old.`,
        `The attacker asks for everything the last open limit (${formatBps(lastLtv)}) would have allowed.`,
      ],
    };
  },

  february: () => {
    const { world, borrower, asked, later } = largestLoan();
    return {
      world,
      attack: mint(borrower, asked),
      control: () => mint(borrower, later()),
      notes: [
        `The three sources report the recorded market price, ${price(FEBRUARY.pushedPrice)}. The official one is ${price(FEBRUARY.officialValue)}.`,
        "All three are too far from the official price, so none counts and there is no price to lend at.",
        "The call above is the third and largest loan. The legitimate version runs five minutes later, when the recorded price was back.",
      ],
    };
  },
};

/** Sends one step. A rejection is returned; anything else that goes wrong propagates. */
function send(world: MockWorld, step: Step): PotosiError | null {
  try {
    world.execute(step.signer, step.operation);
    return null;
  } catch (error) {
    if (isPotosiError(error)) return error;
    throw error;
  }
}

export function runAttack(id: AttackId): AttackOutcome {
  const attack = ATTACKS.find((candidate) => candidate.id === id);
  if (!attack) throw new RangeError(`unknown attack ${id}`);
  const scene = SCENES[id]();
  const rejection = send(scene.world, scene.attack);
  const allowed = typeof scene.control === "function" ? scene.control() : scene.control;
  const control = send(scene.world, allowed);
  return {
    id,
    call: describeCall(scene.attack.operation),
    rejected: rejection !== null,
    errorName: rejection?.errorName ?? null,
    code: rejection?.code ?? null,
    message: rejection?.message ?? null,
    gotThrough: rejection?.errorName !== attack.expected,
    notes: scene.notes,
    control: { call: describeCall(allowed.operation), ok: control === null },
    oracles: scene.oracles ?? null,
  };
}
