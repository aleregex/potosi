/**
 * The guided story: five steps a first-time visitor clicks through.
 *
 * Every step is one or two ordinary operations sent through `PotosiClient`,
 * the same door the dashboard uses, and each "before → after" line is read
 * back from that client. There is no second set of rules here.
 */
import type { Address, PotosiClient } from "./client";
import { PTSI_SYMBOL } from "./config";
import { formatAge, weekdayName } from "./describe";
import { minCollateral } from "./pricing";
import { SCALE, formatAmount, formatBps } from "./units";

export const STORY_BONDS = 1_000n * SCALE;
export const STORY_MINT = 500n * SCALE;
export const STORY_PAYMENT = 100n * SCALE;
/** Who the invoice of step 4 is paid to. */
export const STORY_PAYEE: Address = "invoice-supplier";

export interface StoryStep {
  id: "lock" | "mint" | "sunday" | "pay" | "return";
  /** Short name shown in the list of steps. */
  name: string;
  sentence: string;
  button: string;
  /** One plain line under the sentence saying why the step is safe to take. */
  why: string;
}

export const STORY_STEPS: readonly StoryStep[] = [
  { id: "lock", name: "Lock", sentence: "You hold 1,000 in Treasury bonds. They earn yield, but you cannot spend them.", button: "Lock them as collateral", why: "Locking does not sell them. They are still yours and still earn." },
  { id: "mint", name: "Get dollars", sentence: "Get dollars without selling your bonds.", button: "Get 500 PTSI", why: "You can get up to 90% of what the bonds are worth. Here you take about half." },
  { id: "sunday", name: "Sunday", sentence: "It is Sunday. The bond issuer is closed.", button: "Jump to Sunday", why: "On weekends the bond issuer publishes no price. Potosí keeps working and simply lends a little less." },
  { id: "pay", name: "Pay", sentence: "Pay an invoice anyway.", button: "Pay 100 PTSI", why: "The vault pays the supplier right away. You owe 100 more and keep the dollars in your wallet." },
  { id: "return", name: "Return", sentence: "Give the dollars back and get your bonds back.", button: "Repay and withdraw", why: "Pay back what you still hold. The 100 you spent stays owed, so a small part of the bonds stays locked." },
];

/** Step 3 where time is real: nobody can jump to Sunday, so it shows today as it is. */
const LIVE_STEP: StoryStep = {
  id: "sunday",
  name: "Today",
  sentence: "Your bonds count for a little less while their official price gets older. This works every day, weekends included.",
  button: "See today's limit",
  why: "Nobody can move the clock of a real network, so this shows today's real limit.",
};

/** The text of a step. `live` is true where time is real. */
export function storyStep(index: number, live: boolean): StoryStep {
  return live && STORY_STEPS[index].id === "sunday" ? LIVE_STEP : STORY_STEPS[index];
}

export const STORY_LENGTH = STORY_STEPS.length;

// ------------------------------------------------------------ state machine

/**
 * `done` counts the steps already carried out (0 to 5). `view` is the screen
 * on display: a step index, or 5 for the final screen. A visitor can look
 * back at finished steps but can never be ahead of what was done.
 */
export interface StoryState {
  done: number;
  view: number;
}

export const STORY_START: StoryState = { done: 0, view: 0 };

export type StoryPhase = "action" | "result" | "final";

/** What the screen offers: the step's own button, its result, or the ending. */
export function storyPhase(state: StoryState): StoryPhase {
  if (state.view >= STORY_LENGTH) return "final";
  return state.view < state.done ? "result" : "action";
}

/** The step on display was carried out. Its result is shown next, on the same screen. */
export function completeStep(state: StoryState): StoryState {
  if (storyPhase(state) !== "action") return state;
  return { done: state.done + 1, view: state.view };
}

/** From a result to the next screen. Does nothing on a step that is not done yet. */
export function nextScreen(state: StoryState): StoryState {
  if (storyPhase(state) !== "result") return state;
  return { done: state.done, view: state.view + 1 };
}

/** One screen back. Nothing is undone: the earlier step shows its result again. */
export function previousScreen(state: StoryState): StoryState {
  return state.view === 0 ? state : { done: state.done, view: state.view - 1 };
}

/**
 * A story that was started needs its account. Without one (the simulated
 * world was reset) it begins again.
 */
export function reconcileStory(state: StoryState, hasAccount: boolean): StoryState {
  return hasAccount || state.done === 0 ? state : STORY_START;
}

// ------------------------------------------------------------------- money

/** Where the visitor's money is at one moment: what the picture on screen shows. */
export interface Money {
  /** Bonds in the wallet. */
  bond: bigint;
  /** Dollars in the wallet. */
  ptsi: bigint;
  /** Bonds locked in the vault. */
  collateral: bigint;
  /** Dollars owed to the vault. */
  debt: bigint;
  /** Dollars the visitor has paid to somebody else. */
  paidOut: bigint;
}

/** Something that just changed hands. Forward goes from the wallet towards the vault and beyond. */
export interface Move {
  /** Between the wallet and the vault, or between the vault and whoever was paid. */
  lane: "vault" | "payee";
  forward: boolean;
  amount: bigint;
  unit: "bonds" | "PTSI";
}

/** Before the account exists: the bonds the story is about to start with. */
export const STORY_OPENING: Money = { bond: STORY_BONDS, ptsi: 0n, collateral: 0n, debt: 0n, paidOut: 0n };

/** The picture on either side of one step. null where the reading failed. */
export interface StepMoney {
  before: Money | null;
  after: Money | null;
}

/** What the story has paid out once `done` steps are carried out. */
export function paidSoFar(done: number): bigint {
  return done > STORY_STEPS.findIndex((step) => step.id === "pay") ? STORY_PAYMENT : 0n;
}

/** Reads where the money is. null when the network did not answer: the picture then keeps what it had. */
export async function readMoney(client: PotosiClient, account: Address, done: number): Promise<Money | null> {
  try {
    const [{ bond, ptsi }, { collateral, debt }] = await Promise.all([client.balances(account), client.position(account)]);
    return { bond, ptsi, collateral, debt, paidOut: paidSoFar(done) };
  } catch {
    return null;
  }
}

/** What changed hands between two readings, for the arrows of the picture. */
export function movements(before: Money, after: Money): Move[] {
  const moves: Move[] = [];
  const add = (lane: Move["lane"], unit: Move["unit"], delta: bigint) => {
    if (delta !== 0n) moves.push({ lane, unit, forward: delta > 0n, amount: delta > 0n ? delta : -delta });
  };
  // Dollars leaving the wallet go towards the vault; dollars arriving come from it.
  add("vault", "PTSI", before.ptsi - after.ptsi);
  add("vault", "bonds", after.collateral - before.collateral);
  add("payee", "PTSI", after.paidOut - before.paidOut);
  return moves;
}

/** The story in three lines, for the final screen. Empty until every step is recorded. */
export function storyRecap(changes: readonly StoryChange[][]): string[] {
  if (changes.length < STORY_LENGTH) return [];
  return [
    `You locked ${formatAmount(STORY_BONDS)} bonds`,
    `You got ${formatAmount(STORY_MINT)} dollars and spent ${formatAmount(STORY_PAYMENT)}`,
    "You paid back what you held and took most of your bonds out",
  ];
}

// ------------------------------------------------------------- persistence

export interface StoryChange {
  label: string;
  /** Empty for a reading of something the step did not change. */
  before: string;
  after: string;
  /** Why it changed, when that is not obvious. */
  reason?: string;
}

export interface StoredStory {
  state: StoryState;
  /** One list of changes per finished step. */
  changes: StoryChange[][];
  /** The picture of each finished step. Only the picture depends on it. */
  money?: StepMoney[];
}

export function formatChange(change: StoryChange): string {
  const line = change.before === "" ? `${change.label}: ${change.after}` : `${change.label}: ${change.before} → ${change.after}`;
  return change.reason ? `${line}, ${change.reason}` : line;
}

export function serializeStory(stored: StoredStory): string {
  return JSON.stringify(stored, (_key, value: unknown) => (typeof value === "bigint" ? value.toString() : value));
}

const MONEY_FIELDS = ["bond", "ptsi", "collateral", "debt", "paidOut"] as const;

/** undefined when the value is not a reading `serializeStory` wrote. */
function parseMoney(value: unknown): Money | null | undefined {
  if (value === null) return null;
  if (typeof value !== "object") return undefined;
  const source = value as Record<string, unknown>;
  const money: Money = { bond: 0n, ptsi: 0n, collateral: 0n, debt: 0n, paidOut: 0n };
  for (const field of MONEY_FIELDS) {
    const text = source[field];
    if (typeof text !== "string" || !/^\d+$/.test(text)) return undefined;
    money[field] = BigInt(text);
  }
  return money;
}

function parseStepMoney(value: unknown, done: number): StepMoney[] | undefined {
  if (!Array.isArray(value) || value.length !== done) return undefined;
  const steps: StepMoney[] = [];
  for (const item of value as unknown[]) {
    if (typeof item !== "object" || item === null) return undefined;
    const before = parseMoney((item as Record<string, unknown>).before);
    const after = parseMoney((item as Record<string, unknown>).after);
    if (before === undefined || after === undefined) return undefined;
    steps.push({ before, after });
  }
  return steps;
}

function isChange(value: unknown): value is StoryChange {
  if (typeof value !== "object" || value === null) return false;
  const { label, before, after, reason } = value as Record<string, unknown>;
  return (
    typeof label === "string" &&
    typeof before === "string" &&
    typeof after === "string" &&
    (reason === undefined || typeof reason === "string")
  );
}

/** Reads what `serializeStory` wrote. Anything unexpected means a fresh start. */
export function parseStory(text: string | null): StoredStory {
  const fresh: StoredStory = { state: STORY_START, changes: [] };
  if (text === null) return fresh;
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null) return fresh;
    const { state, changes, money } = parsed as { state?: Partial<StoryState>; changes?: unknown; money?: unknown };
    const done = state?.done;
    const view = state?.view;
    if (!Number.isInteger(done) || !Number.isInteger(view)) return fresh;
    if (done! < 0 || done! > STORY_LENGTH || view! < 0 || view! > done!) return fresh;
    if (!Array.isArray(changes) || changes.length !== done) return fresh;
    if (!changes.every((step) => Array.isArray(step) && step.every(isChange))) return fresh;
    const stored: StoredStory = { state: { done: done!, view: view! }, changes: changes as StoryChange[][] };
    const pictures = parseStepMoney(money, done!);
    if (pictures !== undefined) stored.money = pictures;
    return stored;
  } catch {
    return fresh;
  }
}

// ------------------------------------------------------------------- steps

export interface StoryContext {
  client: PotosiClient;
  account: Address;
  /**
   * Moves the simulated clock to Sunday. null where time is real: step 3
   * then reports the day and the limit as they are.
   */
  jumpToSunday: (() => void) | null;
  /** True on a real network: step 3 only reads. */
  live?: boolean;
  /** Who gets paid in step 4. Defaults to STORY_PAYEE, which only exists in the simulation. */
  payee?: Address;
}

function limitText(maxLtvBps: number): string {
  return maxLtvBps === 0 ? "paused" : formatBps(maxLtvBps);
}

/** Carries out step `index` for the account and returns what changed. Rejections propagate. */
export async function runStep(index: number, context: StoryContext): Promise<StoryChange[]> {
  const { account } = context;
  const client = context.client.as(account);
  const step = STORY_STEPS[index];
  if (step === undefined) throw new RangeError(`no story step ${index}`);

  switch (step.id) {
    case "lock": {
      const before = await client.position(account);
      await client.deposit(account, STORY_BONDS);
      const after = await client.position(account);
      return [{ label: "Locked as collateral", before: formatAmount(before.collateral), after: formatAmount(after.collateral) }];
    }
    case "mint": {
      const before = await client.position(account);
      await client.mint(account, STORY_MINT);
      const after = await client.position(account);
      return [{ label: "Dollars you owe", before: formatAmount(before.debt), after: formatAmount(after.debt) }];
    }
    case "sunday": {
      const before = await client.price();
      if (context.live) {
        return [
          { label: "Today", before: "", after: weekdayName(before.now) },
          {
            label: "Borrowing limit",
            before: "",
            after: limitText(before.maxLtvBps),
            reason: `because the official price is ${formatAge(before.stalenessSecs)} old`,
          },
        ];
      }
      context.jumpToSunday?.();
      const after = await client.price();
      const hours = Math.floor(after.stalenessSecs / 3600);
      return [
        { label: "Day", before: weekdayName(before.now), after: weekdayName(after.now) },
        {
          label: "Borrowing limit",
          before: limitText(before.maxLtvBps),
          after: limitText(after.maxLtvBps),
          reason: `because the official price is ${hours} hours old`,
        },
      ];
    }
    case "pay": {
      const before = await client.position(account);
      await client.pay(account, context.payee ?? STORY_PAYEE, STORY_PAYMENT);
      const after = await client.position(account);
      return [{ label: "Dollars you owe", before: formatAmount(before.debt), after: formatAmount(after.debt) }];
    }
    case "return": {
      const before = await client.position(account);
      const { ptsi } = await client.balances(account);
      const repayment = ptsi < before.debt ? ptsi : before.debt;
      if (repayment > 0n) await client.repay(account, repayment);
      const repaid = await client.position(account);
      // Whatever is still owed keeps just enough bonds locked to cover it.
      let locked = 0n;
      if (repaid.debt > 0n) {
        const price = await client.price();
        // On a real network the limit can drop by a hundredth of a percent before this is applied.
        const ltvBps = context.live ? price.maxLtvBps - 1 : price.maxLtvBps;
        locked =
          price.mintPrice === null || price.maxLtvBps === 0
            ? repaid.collateral
            : minCollateral(repaid.debt, price.mintPrice, ltvBps);
      }
      if (repaid.collateral > locked) await client.withdraw(account, repaid.collateral - locked);
      const after = await client.position(account);
      const changes: StoryChange[] = [{ label: "Dollars you owe", before: formatAmount(before.debt), after: formatAmount(after.debt) }];
      const collateral: StoryChange = {
        label: "Locked as collateral",
        before: formatAmount(before.collateral),
        after: formatAmount(after.collateral),
      };
      if (after.debt > 0n) {
        collateral.reason = `because the ${formatAmount(after.debt)} ${PTSI_SYMBOL} you paid out is still owed`;
      }
      changes.push(collateral);
      return changes;
    }
  }
}

/** Carries out the first `done` steps again, in order: how a reloaded page catches up. */
export async function replayStory(done: number, context: StoryContext): Promise<StoryChange[][]> {
  const changes: StoryChange[][] = [];
  for (let index = 0; index < done; index += 1) changes.push(await runStep(index, context));
  return changes;
}

/** `runStep`, with the money read on both sides of it for the picture. */
export async function runPictured(index: number, context: StoryContext): Promise<{ changes: StoryChange[]; money: StepMoney }> {
  const { client, account } = context;
  const before = await readMoney(client, account, index);
  const changes = await runStep(index, context);
  return { changes, money: { before, after: await readMoney(client, account, index + 1) } };
}

/** `replayStory`, keeping the pictures too. */
export async function replayPictured(done: number, context: StoryContext): Promise<{ changes: StoryChange[][]; money: StepMoney[] }> {
  const changes: StoryChange[][] = [];
  const money: StepMoney[] = [];
  for (let index = 0; index < done; index += 1) {
    const step = await runPictured(index, context);
    changes.push(step.changes);
    money.push(step.money);
  }
  return { changes, money };
}
