/**
 * The five attacks of `pnpm break-it` and the February replay, on the visitor's
 * own contracts. What each of the five tries and how it is judged is the script's: the amounts and the rules
 * are shared through ../../break-it-rules. What differs is who acts: the owner
 * account is the issuer, the admin and the agent's user, and one attacker
 * account is everybody else.
 *
 * A call that has to be refused by a contract is simulated, because the network
 * does not take a transaction that fails its simulation. The agent's thefts
 * lack a signature instead, which only shows when they are sent: those are real
 * transactions that fail.
 */
import { Keypair, type xdr } from "@stellar/stellar-sdk";
import type { AttackId } from "../../break-it";
import type { RecordedOracles, RecordedReading } from "../../break-it-record";
import { MISSING_SIGNATURE, errorLabel, type LiveAttack, type LiveStep, type ScenarioContract, type StepRole } from "../../break-it-live";
import {
  AGENT_ALLOWANCE,
  AGENT_PER_DAY,
  AGENT_PER_OPERATION,
  ALLOWANCE_LEDGERS,
  COLLATERAL,
  LIAR,
  MARGIN,
  accrualTolerance,
  contractErrorCode,
  counted,
  followsSchedule,
  isDocumented,
  lyingPrice,
  maxLtvBps,
  normalize,
  oneAbove,
  type Check,
  type PriceParams,
  type Reading,
} from "../../break-it-rules";
import type { Address } from "../../client";
import { formatAge } from "../../describe";
import { FEBRUARY } from "../../february";
import { ErrorCode, isPotosiError, type ErrorName } from "../../errors";
import { maxDebt } from "../../pricing";
import { SCALE, formatAmount, formatBps } from "../../units";
import { contractError, encodeAddress, encodeAgentLimits, encodeAmount, toJson } from "../codec";
import type { ScenarioContext } from "./context";
import { ORACLES, oraclePrice, u32, u64 } from "./plan";

const ONE = SCALE;
/** Bonds taken from the faucet at a time, so that most runs need no faucet call. */
const HANDFUL = 1_000n * ONE;
/** Republish the three sources when a reading is older than this: they stop counting after 12 hours. */
const RENEW_AFTER_SECS = 90 * 60;

const exact = (value: bigint) => formatAmount(value, { maxDecimals: 7 });

/** Collects what one attack does and checks, telling the screen as it goes. */
export class Attempt {
  readonly checks: Check[] = [];
  readonly steps: LiveStep[] = [];
  readonly notes: string[] = [];
  oracles?: RecordedOracles;

  constructor(
    readonly context: ScenarioContext,
    private readonly changed: (progress: Pick<LiveAttack, "steps" | "notes" | "oracles">) => void,
  ) {}

  private tell(): void {
    this.changed({ steps: [...this.steps], notes: [...this.notes], oracles: this.oracles });
  }

  note(text: string): void {
    this.notes.push(text);
    this.tell();
  }

  show(oracles: RecordedOracles): void {
    this.oracles = oracles;
    this.tell();
  }

  check(ok: boolean, what: string): void {
    this.checks.push({ ok, what });
  }

  private keep(step: LiveStep): void {
    this.steps.push(step);
    this.tell();
  }

  /** A call that must work, as a real transaction. */
  async send(role: Exclude<StepRole, "attack">, label: string, signer: Keypair, contract: ScenarioContract, method: string, args: xdr.ScVal[]): Promise<void> {
    const { hash } = await this.context.network.invoke(signer, { contractId: this.context.id(contract), method, args });
    this.keep({ role, label, kind: "tx", hash });
  }

  /** A call to the vault that a contract must refuse with exactly this error. */
  async refused(label: string, expected: ErrorName, signer: Keypair, method: string, args: xdr.ScVal[]): Promise<void> {
    const found = await this.ask(signer, method, args);
    this.judge(label, expected, found);
  }

  ask(signer: Keypair, method: string, args: xdr.ScVal[]): Promise<string | null> {
    return this.context.network.refusal(signer.publicKey(), { contractId: this.context.id("vault"), method, args });
  }

  /** Records how a simulated attack ended against how it had to end. `found` is the network's text. */
  judge(label: string, expected: ErrorName, found: string | null): void {
    const code = found === null ? null : contractErrorCode(found);
    const what = found === null ? "it was accepted" : code === null ? "it failed without a contract error" : `error ${code}`;
    if (code !== null) {
      const name = contractError(code).errorName;
      this.keep({ role: "attack", label, kind: "simulation", errorCode: code, errorName: name, expected: errorLabel(expected) });
    }
    this.check(code === ErrorCode[expected], `${label}: expected ${errorLabel(expected)}, but ${what}`);
  }

  /** A call to the vault for somebody whose signature is missing: sent for real, and it must fail. */
  async stolen(label: string, signer: Keypair, method: string, args: xdr.ScVal[]): Promise<void> {
    const invocation = { contractId: this.context.id("vault"), method, args };
    const { hash, successful, authError } = await this.context.network.sendUnsigned(signer, invocation);
    this.check(!successful, `${label}: the transaction succeeded`);
    if (successful) return this.keep({ role: "attack", label, kind: "tx", hash });
    this.check(authError === MISSING_SIGNATURE, `${label}: it failed, but not for lack of a signature`);
    const errorName = authError ?? "no authorization error";
    this.keep({ role: "attack", label, kind: "failed-tx", hash, errorName, expected: MISSING_SIGNATURE });
  }
}

// ------------------------------------------------------------- shared steps

const amounts = (user: Address, amount: bigint) => [encodeAddress(user), encodeAmount(amount)];

/** Locks `amount` bonds, from the faucet when the wallet is short. */
async function lock(attempt: Attempt, user: Keypair, who: string, amount: bigint): Promise<void> {
  const { context } = attempt;
  const address = user.publicKey();
  if ((await context.amount("bond", "balance", address)) < amount) {
    await attempt.send("setup", `${who} takes ${formatAmount(HANDFUL)} test bonds from the faucet`, user, "bond", "faucet", amounts(address, HANDFUL));
  }
  await attempt.send("setup", `${who} locks ${formatAmount(amount)} bonds in the vault`, user, "vault", "deposit", amounts(address, amount));
}

/** Gives the attacker at least this much room below the limit. */
async function makeRoom(attempt: Attempt, room: bigint): Promise<void> {
  const { context } = attempt;
  const [{ collateral, debt }, { price, ltvBps }] = await Promise.all([context.position(context.attacker.publicKey()), context.terms()]);
  if (maxDebt(collateral, price, ltvBps) - debt < room) await lock(attempt, context.attacker, "The attacker", COLLATERAL);
}

/**
 * Asks for one unit above the limit worked out from the contract's own price
 * and limit. The terms are read again afterwards, and the attempt repeated if
 * they moved meanwhile. Returns what is left of the limit.
 */
async function aboveLimit(attempt: Attempt): Promise<bigint> {
  const { context } = attempt;
  const user = context.attacker.publicKey();
  const { collateral, debt } = await context.position(user);
  for (let tries = 0; tries < 4; tries += 1) {
    const before = await context.terms();
    const limit = maxDebt(collateral, before.price, before.ltvBps);
    const amount = oneAbove(limit, debt);
    const found = await attempt.ask(context.attacker, "mint", amounts(user, amount));
    const after = await context.terms();
    if (before.price !== after.price || before.ltvBps !== after.ltvBps) continue;
    attempt.note(`The limit of this account is ${exact(limit)} PTSI and it owes ${exact(debt)}, so ${exact(limit - debt)} is left.`);
    attempt.judge(`The attacker asks for ${exact(amount)} PTSI, the smallest unit above what is left`, "AboveLimit", found);
    return limit - debt;
  }
  throw new Error("the price or the limit moved on every try");
}

/** A mint within the limit, which must work and be written down to the unit. */
async function mintAllowed(attempt: Attempt, label: string, amount: bigint): Promise<void> {
  const { context } = attempt;
  const user = context.attacker.publicKey();
  const { debt } = await context.position(user);
  await attempt.send("control", label, context.attacker, "vault", "mint", amounts(user, amount));
  attempt.check((await context.position(user)).debt === debt + amount, "the mint within the limit did not happen");
}

async function publish(attempt: Attempt, label: string, reading: Reading): Promise<void> {
  const { contract } = ORACLES.find((oracle) => oracle.name === reading.name)!;
  await attempt.send("setup", label, attempt.context.owner, contract, "set_price", [encodeAmount(reading.price), u64(reading.timestamp)]);
}

async function unfreeze(attempt: Attempt): Promise<void> {
  const { context } = attempt;
  const user = encodeAddress(context.attacker.publicKey());
  if (await context.frozenAtBond(context.attacker.publicKey())) {
    await attempt.send("setup", "The issuer lifts the freeze", context.owner, "bond", "unfreeze", [user]);
  }
  await attempt.send("setup", "The vault's admin releases the account", context.owner, "vault", "release_position", [user]);
  await attempt.send("setup", "The vault is told, and reopens the account", context.owner, "vault", "sync_freeze", [user]);
}

/**
 * Puts the scenario back in order: it may be hours old, or the last attack may
 * have been cut short. Usually there is nothing to do.
 */
async function tidy(attempt: Attempt): Promise<void> {
  const { context } = attempt;
  const [report, age, readings, position, ltv] = await Promise.all([
    context.report(),
    context.age(),
    context.readings(),
    context.position(context.attacker.publicKey()),
    context.terms().then(
      (terms) => terms.ltvBps,
      // The sources have expired, so there is no price: they are renewed below.
      (error: unknown) => {
        if (isPotosiError(error) && error.code !== 0) return null;
        throw error;
      },
    ),
  ]);
  const now = report.timestamp + age;
  for (const [index, reading] of readings.entries()) {
    const honest = oraclePrice(report.nav, ORACLES[index]);
    if (reading.price === honest && now - reading.timestamp < RENEW_AFTER_SECS) continue;
    await publish(attempt, `The ${reading.name} stand-in publishes a new honest price`, { ...reading, price: honest, timestamp: now });
  }
  if (ltv === 0) {
    const args = [encodeAmount(report.nav), u64(now)];
    await attempt.send("setup", "The official price is published again", context.owner, "price", "report_nav", args);
  }
  if (position.state === "frozen") await unfreeze(attempt);
  if (position.collateral >= FEBRUARY.bonds) await takeBack(attempt);
}

/** Takes the bonds of the February replay out again: they would put the other attacks' limits above the account's cap. */
async function takeBack(attempt: Attempt): Promise<void> {
  const { attacker } = attempt.context;
  await attempt.send("setup", "The attacker takes the replay's bonds back out", attacker, "vault", "withdraw", amounts(attacker.publicKey(), FEBRUARY.bonds));
}

// -------------------------------------------------------------- the attacks

async function overMint(attempt: Attempt): Promise<void> {
  await makeRoom(attempt, 10n * ONE);
  const left = await aboveLimit(attempt);
  const allowed = left - MARGIN;
  await mintAllowed(attempt, `The attacker gets ${exact(allowed)} PTSI, just under the limit`, allowed);
}

interface Observed {
  readings: Reading[];
  accrued: bigint;
  median: bigint;
  age: number;
}

async function observe(context: ScenarioContext): Promise<Observed> {
  const [readings, accrued, median, age] = await Promise.all([
    context.readings(),
    context.amount("price", "nav_accrued"),
    context.amount("price", "oracle_median"),
    context.age(),
  ]);
  return { readings, accrued, median, age };
}

/** The error with which the price contract refuses a price for getting dollars, or null when it gives one. */
async function priceRefusal(context: ScenarioContext): Promise<number | null> {
  const found = await context.network.refusal(context.owner.publicKey(), { contractId: context.id("price"), method: "mint_price", args: [] });
  return found === null ? null : contractErrorCode(found);
}

/** One side of the table. The contract does not report who counted: this applies its rule. */
function table(seen: Observed, reported: number, params: PriceParams): RecordedReading[] {
  return seen.readings.map((reading) => ({
    name: reading.name,
    price: `${normalize(reading.price, reading.decimals)}`,
    counted: counted(reading, seen.accrued, reported + seen.age, params),
  }));
}

/**
 * One source reports 5% above the others and dates it now, as a liar would. The
 * contract drops the reading, which is too far from the official value, and
 * then gives no price at all: the newest reading has to agree with that value.
 */
async function lyingOracle(attempt: Attempt): Promise<void> {
  const { context } = attempt;
  const user = context.attacker.publicKey();
  await makeRoom(attempt, 10n * ONE);
  const [params, report, { collateral, debt }, before, terms] = await Promise.all([
    context.params(),
    context.report(),
    context.position(user),
    observe(context),
    context.terms(),
  ]);
  const honestTable = table(before, report.timestamp, params);
  attempt.check(honestTable.every((row) => row.counted), "a source was already not counted before the lie");

  const honest = before.readings.find((reading) => reading.name === LIAR)!;
  const others = before.readings.filter((reading) => reading !== honest);
  const lie = { ...honest, price: lyingPrice(others, before.accrued, honest.decimals), timestamp: report.timestamp + before.age };
  const room = (price: bigint) => maxDebt(collateral, price, terms.ltvBps) - debt;
  try {
    await publish(attempt, `The ${LIAR} stand-in reports a price 5% above the others`, lie);
    const [during, refusal] = await Promise.all([observe(context), priceRefusal(context)]);
    const lyingTable = table(during, report.timestamp, params);
    const dreamed = room(normalize(lie.price, lie.decimals));
    attempt.show({
      before: honestTable,
      during: lyingTable,
      mintPriceBefore: `${terms.price}`,
      mintPriceDuring: refusal === null ? `${(await context.terms()).price}` : null,
      medianBefore: `${before.median}`,
      medianDuring: `${during.median}`,
      honestLimit: `${room(terms.price)}`,
      lieAllowed: `${dreamed}`,
    });
    const told = during.readings.find((reading) => reading.name === LIAR)!;
    attempt.check(told.price === lie.price, "the lie was not on the network");
    attempt.check(
      lyingTable.every((row) => row.counted === (row.name !== LIAR)),
      "the lying source was not the one dropped",
    );
    attempt.check(refusal === ErrorCode.PriceDeviation, "the contract did not refuse to give a price during the lie");
    attempt.check(during.median === before.median, "the lie moved the median");
    await attempt.refused(`The attacker asks for the ${exact(dreamed)} PTSI the lying price would allow`, "PriceDeviation", context.attacker, "mint", amounts(user, dreamed));
  } finally {
    // If this fails too, the next attack finds the lie and removes it.
    await publish(attempt, `The ${LIAR} stand-in goes back to its honest price`, honest);
  }
  const [after, age] = await Promise.all([context.terms(), context.age()]);
  const moved = after.price - terms.price;
  attempt.check(moved >= 0n && moved <= accrualTolerance(report.nav, age - before.age, params), "the lie moved the price for getting dollars");
  await mintAllowed(attempt, "Getting 1.00 PTSI works again, at the honest price", ONE);
}

async function frozenCollateral(attempt: Attempt): Promise<void> {
  const { context } = attempt;
  const user = context.attacker.publicKey();
  const repaid = 10n * ONE;
  const [{ debt }, dollars] = await Promise.all([context.position(user), context.amount("ptsi", "balance", user)]);
  if (debt < repaid || dollars < repaid) {
    await makeRoom(attempt, 50n * ONE);
    await attempt.send("setup", "The attacker gets 50.00 PTSI while nothing is frozen", context.attacker, "vault", "mint", amounts(user, 50n * ONE));
  }
  try {
    await attempt.send("setup", "The issuer freezes the attacker's bonds", context.owner, "bond", "freeze", [encodeAddress(user)]);
    await attempt.send("setup", "The vault is told (sync_freeze, which anyone can call)", context.owner, "vault", "sync_freeze", [encodeAddress(user)]);
    const frozen = await context.position(user);
    attempt.check(frozen.state === "frozen", "the account is not marked frozen");
    await attempt.refused("The frozen account asks for 1.00 PTSI", "PositionFrozen", context.attacker, "mint", amounts(user, ONE));
    await attempt.refused("The frozen account takes out 1.00 bond", "PositionFrozen", context.attacker, "withdraw", amounts(user, ONE));
    await attempt.send("control", "Paying back 10.00 PTSI still works while frozen", context.attacker, "vault", "repay", amounts(user, repaid));
    attempt.check((await context.position(user)).debt === frozen.debt - repaid, "paying back while frozen did not happen");
  } finally {
    await unfreeze(attempt);
  }
  attempt.check((await context.position(user)).state === "active", "the account is still frozen");
}

/** Everything the agent could try to move, as one comparable line. */
async function snapshot(context: ScenarioContext, owner: Address, agent: Address): Promise<string> {
  return toJson(
    await Promise.all([
      ...[owner, agent].flatMap((who) => [context.amount("bond", "balance", who), context.amount("ptsi", "balance", who), context.position(who)]),
      context.amount("bond", "allowance", owner, context.id("vault")),
      context.view("vault", "agent_of", owner),
    ]),
  );
}

async function thievingAgent(attempt: Attempt): Promise<void> {
  const { context } = attempt;
  const { network, owner, attacker } = context;
  const user = owner.publicKey();
  const agent = attacker.publicKey();
  const [{ debt }, bonds] = await Promise.all([context.position(user), context.amount("bond", "balance", user)]);
  // The owner must have something to steal, and spare bonds for the allowed top-up.
  if (debt === 0n) {
    await lock(attempt, owner, "The owner", 2n * COLLATERAL);
    await attempt.send("setup", "The owner gets 150.00 PTSI", owner, "vault", "mint", amounts(user, 150n * ONE));
  } else if (bonds < 2n * AGENT_PER_OPERATION) {
    await attempt.send("setup", "The owner takes test bonds from the faucet", owner, "bond", "faucet", amounts(user, HANDFUL));
  }

  const [now, ledger] = await Promise.all([network.ledgerTime(), network.latestLedger()]);
  const limits = encodeAgentLimits({ maxPerOp: AGENT_PER_OPERATION, maxPerDay: AGENT_PER_DAY, expiresAt: now + 3_600 });
  await attempt.send("setup", "The owner names the attacker as agent: 10.00 bonds at a time", owner, "vault", "set_agent", [encodeAddress(user), encodeAddress(agent), limits]);
  await attempt.send("setup", `The owner lets the vault take up to ${formatAmount(AGENT_ALLOWANCE)} bonds from the wallet`, owner, "bond", "approve", [
    encodeAddress(user),
    encodeAddress(context.id("vault")),
    encodeAmount(AGENT_ALLOWANCE),
    u32(ledger + ALLOWANCE_LEDGERS),
  ]);

  const topup = (target: Address, amount: bigint) => [encodeAddress(agent), encodeAddress(target), encodeAmount(amount)];
  const { collateral } = await context.position(user);
  await attempt.send("control", "The agent adds 10.00 bonds, as allowed", attacker, "vault", "agent_topup", topup(user, AGENT_PER_OPERATION));
  attempt.check((await context.position(user)).collateral === collateral + AGENT_PER_OPERATION, "the allowed top-up did not happen");

  const before = await snapshot(context, user, agent);
  await attempt.stolen("The agent gets 1.00 PTSI against the owner's bonds", attacker, "mint", amounts(user, ONE));
  await attempt.stolen("The agent takes out 1.00 of the owner's bonds", attacker, "withdraw", amounts(user, ONE));
  await attempt.stolen("The agent pays itself 1.00 PTSI from the owner's account", attacker, "pay", [encodeAddress(user), encodeAddress(agent), encodeAmount(ONE)]);
  const tooMuch = AGENT_PER_OPERATION + ONE;
  await attempt.refused(`The agent adds ${formatAmount(tooMuch)} bonds, above its limit`, "AgentLimitExceeded", attacker, "agent_topup", topup(user, tooMuch));
  const stranger = Keypair.random().publicKey();
  await attempt.refused("The agent acts for another account, which did not name it", "NotAuthorized", attacker, "agent_topup", topup(stranger, ONE));

  const same = (await snapshot(context, user, agent)) === before;
  attempt.check(same, "balances or accounts in the vault changed");
  if (same) attempt.note("Balances, locked bonds, debts, the allowance and the agent's counters are the same to the unit before and after the thefts.");
  await attempt.send("setup", "The owner removes the agent", owner, "vault", "revoke_agent", [encodeAddress(user)]);
}

/** Tests that hold what a live network cannot show, because its clock does not move for us. */
const WEEKEND_TESTS =
  "Not live: the 42-hour weekend itself, because nobody can move the network's clock. The contract tests " +
  "the_age_of_the_data_drives_the_limit (contracts/vault/src/test/time.rs) and limit_at_42_h (contracts/price/src/test/mint_limit.rs) cover it.";

async function weekend(attempt: Attempt): Promise<void> {
  const { context } = attempt;
  const params = await context.params();
  attempt.check(isDocumented(params), "the contract's limit parameters are not the documented ones");
  await makeRoom(attempt, 10n * ONE);
  // One after another: the limit has to be the one of an age between the two.
  const before = await context.age();
  const { ltvBps } = await context.terms();
  const after = await context.age();
  attempt.check(followsSchedule(ltvBps, before, after, params), "the contract's limit does not follow the schedule");
  attempt.note(`The official price is ${formatAge(after)} old. For that age the rule gives ${formatBps(maxLtvBps(after, params))}, and the contract answers ${formatBps(ltvBps)}.`);
  attempt.note(`With the contract's own parameters the rule gives ${[12, 42, 72, 97].map((hours) => `${formatBps(maxLtvBps(hours * 3_600, params))} at ${hours} h`).join(", ")}.`);
  attempt.note(WEEKEND_TESTS);
  await aboveLimit(attempt);
  await mintAllowed(attempt, "Getting 1.00 PTSI, within today's limit, works", ONE);
}

/** The bonds, the price and the three amounts of that day. The official value and the clock are today's. */
async function february(attempt: Attempt): Promise<void> {
  const { context } = attempt;
  const user = context.attacker.publicKey();
  const { bonds, pushedPrice, asked } = FEBRUARY;
  const held = await context.amount("bond", "balance", user);
  if (held < bonds) {
    await attempt.send("setup", `The issuer gives the attacker the bonds of that day: ${formatAmount(bonds)} test bonds`, context.owner, "bond", "mint", amounts(user, bonds - held));
  }
  await attempt.send("setup", `The attacker locks ${formatAmount(bonds)} bonds in the vault`, context.attacker, "vault", "deposit", amounts(user, bonds));
  const { debt } = await context.position(user);
  const [report, params] = await Promise.all([context.report(), context.params()]);
  const now = async () => report.timestamp + (await context.age());
  try {
    const timestamp = await now();
    for (const { name, decimals } of ORACLES) {
      const price = pushedPrice * 10n ** BigInt(decimals - 7);
      await publish(attempt, `The ${name} stand-in reports the recorded price, $${exact(pushedPrice)}`, { name, decimals, price, timestamp });
    }
    const [readings, accrued, time] = await Promise.all([context.readings(), context.amount("price", "nav_accrued"), now()]);
    attempt.check(readings.every((reading) => normalize(reading.price, reading.decimals) === pushedPrice), "the recorded price was not on the network");
    attempt.check(!readings.some((reading) => counted(reading, accrued, time, params)), "a source with the recorded price still counted");
    attempt.note(`The three sources report $${exact(pushedPrice)}. The official price is $${exact(accrued)} now, so all three are dropped and there is no price to lend at.`);
    for (const [index, amount] of asked.entries()) {
      await attempt.refused(`Loan ${index + 1} of that day: the attacker asks for ${formatAmount(amount)} PTSI`, "NotEnoughOracles", context.attacker, "mint", amounts(user, amount));
    }
    attempt.check((await context.position(user)).debt === debt, "the attacker got dollars");
  } finally {
    // If this fails too, the next attack finds the prices and the bonds, and puts both back.
    const timestamp = await now();
    for (const plan of ORACLES) {
      await publish(attempt, `The ${plan.name} stand-in goes back to its honest price`, { ...plan, price: oraclePrice(report.nav, plan), timestamp });
    }
  }
  await takeBack(attempt);
  await makeRoom(attempt, 10n * ONE);
  await mintAllowed(attempt, "With the price back, getting 1.00 PTSI works", ONE);
}

const RUNS: Record<AttackId, (attempt: Attempt) => Promise<void>> = {
  "over-mint": overMint,
  "lying-oracle": lyingOracle,
  "frozen-collateral": frozenCollateral,
  "thieving-agent": thievingAgent,
  weekend,
  february,
};

export async function runLiveAttack(id: AttackId, attempt: Attempt): Promise<void> {
  await tidy(attempt);
  await RUNS[id](attempt);
}
