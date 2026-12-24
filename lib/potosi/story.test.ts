import { describe, expect, it } from "vitest";
import {
  MockClient,
  MockWorld,
  PotosiError,
  SCALE,
  STORY_BONDS,
  STORY_LENGTH,
  STORY_PAYEE,
  STORY_OPENING,
  STORY_START,
  STORY_STEPS,
  completeStep,
  formatChange,
  maxDebt,
  minCollateral,
  movements,
  nextScreen,
  parseStory,
  previousScreen,
  readMoney,
  reconcileStory,
  replayPictured,
  replayStory,
  runStep,
  serializeStory,
  storyPhase,
  storyRecap,
  storyStep,
  type StoryContext,
  type StoryState,
} from "@/lib/potosi";

const USER = "demo-STORY";

function setup(): { world: MockWorld; context: StoryContext } {
  const world = new MockWorld();
  world.faucet(USER, STORY_BONDS);
  const context: StoryContext = {
    client: new MockClient(world, "visitor"),
    account: USER,
    jumpToSunday: () => world.advanceToWeekday(0),
  };
  return { world, context };
}

const lines = async (index: number, context: StoryContext) => (await runStep(index, context)).map(formatChange);

describe("story state machine", () => {
  it("starts on step 1 with its action", () => {
    expect(STORY_START).toEqual({ done: 0, view: 0 });
    expect(storyPhase(STORY_START)).toBe("action");
    expect(STORY_LENGTH).toBe(5);
  });

  it("walks action, result, next action through all five steps to the final screen", () => {
    let state: StoryState = STORY_START;
    for (let step = 0; step < STORY_LENGTH; step += 1) {
      expect(state).toEqual({ done: step, view: step });
      expect(storyPhase(state)).toBe("action");
      state = completeStep(state);
      expect(state).toEqual({ done: step + 1, view: step });
      expect(storyPhase(state)).toBe("result");
      state = nextScreen(state);
    }
    expect(state).toEqual({ done: 5, view: 5 });
    expect(storyPhase(state)).toBe("final");
  });

  it("cannot skip a step that was not carried out", () => {
    expect(nextScreen(STORY_START)).toBe(STORY_START);
    const waiting: StoryState = { done: 2, view: 2 };
    expect(nextScreen(waiting)).toBe(waiting);
  });

  it("cannot complete a step twice, nor from a result or the final screen", () => {
    const result: StoryState = { done: 3, view: 1 };
    expect(completeStep(result)).toBe(result);
    const final: StoryState = { done: 5, view: 5 };
    expect(completeStep(final)).toBe(final);
    expect(nextScreen(final)).toBe(final);
  });

  it("Back shows the earlier step as a result and undoes nothing", () => {
    const state: StoryState = { done: 2, view: 2 };
    const back = previousScreen(state);
    expect(back).toEqual({ done: 2, view: 1 });
    expect(storyPhase(back)).toBe("result");
    // Going forward again returns to the pending step without repeating anything.
    expect(nextScreen(back)).toEqual(state);
  });

  it("Back from the final screen shows step 5's result, and Back on step 1 stays put", () => {
    expect(previousScreen({ done: 5, view: 5 })).toEqual({ done: 5, view: 4 });
    expect(previousScreen(STORY_START)).toBe(STORY_START);
    const first: StoryState = { done: 3, view: 0 };
    expect(previousScreen(first)).toBe(first);
  });

  it("starts again when the account is gone, and only then", () => {
    const state: StoryState = { done: 3, view: 2 };
    expect(reconcileStory(state, true)).toBe(state);
    expect(reconcileStory(state, false)).toBe(STORY_START);
    expect(reconcileStory(STORY_START, false)).toBe(STORY_START);
  });
});

describe("story persistence (reloading the page)", () => {
  it("round-trips the state and the changes", () => {
    const stored = {
      state: { done: 2, view: 1 },
      changes: [
        [{ label: "Locked as collateral", before: "0.00", after: "1,000.00" }],
        [{ label: "Borrowing limit", before: "90%", after: "85%", reason: "because" }],
      ],
    };
    expect(parseStory(serializeStory(stored))).toEqual(stored);
  });

  it("falls back to a fresh start on anything unexpected", () => {
    const fresh = { state: STORY_START, changes: [] };
    const bad = [
      null,
      "",
      "not json",
      "42",
      "{}",
      JSON.stringify({ state: { done: 6, view: 0 }, changes: [[], [], [], [], [], []] }),
      JSON.stringify({ state: { done: -1, view: 0 }, changes: [] }),
      JSON.stringify({ state: { done: 1, view: 2 }, changes: [[]] }),
      JSON.stringify({ state: { done: 1.5, view: 0 }, changes: [[]] }),
      JSON.stringify({ state: { done: 2, view: 0 }, changes: [[]] }),
      JSON.stringify({ state: { done: 1, view: 0 }, changes: [[{ label: "x", before: 1, after: "2" }]] }),
      JSON.stringify({ state: { done: 1, view: 0 }, changes: "none" }),
    ];
    for (const text of bad) expect(parseStory(text)).toEqual(fresh);
  });

  it("a reload mid-story replays the finished steps through the client and lands on the same numbers", async () => {
    // First visit: three steps done.
    const first = setup();
    const original = await replayStory(3, first.context);

    // Reload: a new world, a new account, the same three steps replayed.
    const second = setup();
    const replayed = await replayStory(3, second.context);
    expect(replayed).toEqual(original);
    expect(second.world.position(USER)).toEqual(first.world.position(USER));
    expect(second.world.now()).toBe(first.world.now());

    // The story continues from step 4 exactly as if nothing had happened.
    expect(await lines(3, second.context)).toEqual(["Dollars you owe: 500.00 → 600.00"]);
  });

  it("replaying nothing does nothing", async () => {
    const { world, context } = setup();
    expect(await replayStory(0, context)).toEqual([]);
    expect(world.position(USER).collateral).toBe(0n);
  });
});

describe("story steps run on PotosiClient", () => {
  it("has the five sentences and buttons", () => {
    expect(STORY_STEPS.map((step) => step.button)).toEqual([
      "Lock them as collateral",
      "Get 500 PTSI",
      "Jump to Sunday",
      "Pay 100 PTSI",
      "Repay and withdraw",
    ]);
    expect(STORY_STEPS[0].sentence).toBe("You hold 1,000 in Treasury bonds. They earn yield, but you cannot spend them.");
  });

  it("names the steps, and calls the third one Today where time is real", () => {
    expect(STORY_STEPS.map((step) => step.name)).toEqual(["Lock", "Get dollars", "Sunday", "Pay", "Return"]);
    expect(storyStep(2, true).name).toBe("Today");
  });

  it("says why under every step, without jargon", () => {
    const lines = [...STORY_STEPS, storyStep(2, true)].map((step) => step.why);
    for (const line of lines) {
      expect(line).toMatch(/\.$/);
      expect(line).not.toMatch(/LTV|collateral ratio|oracle|NAV|mint/i);
    }
    expect(storyStep(2, true).why).toContain("today's real limit");
  });

  it("shows the exact before and after of every step", async () => {
    const { world, context } = setup();
    expect(world.balances(USER).bond).toBe(1_000n * SCALE);

    expect(await lines(0, context)).toEqual(["Locked as collateral: 0.00 → 1,000.00"]);
    expect(world.balances(USER).bond).toBe(0n);

    expect(await lines(1, context)).toEqual(["Dollars you owe: 0.00 → 500.00"]);
    expect(world.balances(USER).ptsi).toBe(500n * SCALE);

    expect(await lines(2, context)).toEqual([
      "Day: Friday → Sunday",
      "Borrowing limit: 90% → 85%, because the official price is 42 hours old",
    ]);

    expect(await lines(3, context)).toEqual(["Dollars you owe: 500.00 → 600.00"]);
    expect(world.balances(STORY_PAYEE).ptsi).toBe(100n * SCALE);
    expect(world.balances(USER).ptsi).toBe(500n * SCALE);

    // The 100 PTSI paid out cannot be given back, so bonds worth that stay locked.
    const price = world.price();
    const locked = minCollateral(100n * SCALE, price.mintPrice!, price.maxLtvBps);
    expect(await lines(4, context)).toEqual([
      "Dollars you owe: 600.00 → 100.00",
      "Locked as collateral: 1,000.00 → 108.43, because the 100.00 PTSI you paid out is still owed",
    ]);
    const position = world.position(USER);
    expect(position).toMatchObject({ debt: 100n * SCALE, collateral: locked });
    expect(world.balances(USER)).toEqual({ bond: 1_000n * SCALE - locked, ptsi: 0n });
    // Exactly at the limit: one bond unit less would not cover the debt.
    expect(maxDebt(locked, price.mintPrice!, price.maxLtvBps)).toBeGreaterThanOrEqual(100n * SCALE);
    expect(maxDebt(locked - 1n, price.mintPrice!, price.maxLtvBps)).toBeLessThan(100n * SCALE);
  });

  it("recaps the story in three lines once all five steps are recorded", async () => {
    const { context } = setup();
    const changes = await replayStory(5, context);
    expect(storyRecap(changes.slice(0, 4))).toEqual([]);
    expect(storyRecap(changes)).toEqual([
      "You locked 1,000.00 bonds",
      "You got 500.00 dollars and spent 100.00",
      "You paid back what you held and took most of your bonds out",
    ]);
  });

  it("leaves a receipt for every operation, signed by the account", async () => {
    const { world, context } = setup();
    await replayStory(5, context);
    const receipts = world.history();
    expect(receipts.map((receipt) => receipt.operation.kind)).toEqual(["deposit", "mint", "pay", "repay", "withdraw"]);
    expect(receipts.every((receipt) => receipt.signer === USER)).toBe(true);
  });

  it("where time is real, step 3 reports the day and the limit as they are", async () => {
    const { world, context } = setup();
    const before = world.now();
    expect((await runStep(2, { ...context, jumpToSunday: null })).map(formatChange)).toEqual([
      "Day: Friday → Friday",
      "Borrowing limit: 90% → 90%, because the official price is 1 hours old",
    ]);
    expect(world.now()).toBe(before);
  });

  it("on a real network step 3 only reads today's limit, and the payee is the one given", async () => {
    const { world, context } = setup();
    const live = { ...context, jumpToSunday: null, live: true, payee: "somebody-real" };
    expect(storyStep(2, true).button).toBe("See today's limit");
    expect(storyStep(2, false)).toBe(STORY_STEPS[2]);
    expect(storyStep(0, true)).toBe(STORY_STEPS[0]);
    await runStep(0, live);
    await runStep(1, live);
    expect(await lines(2, live)).toEqual(["Today: Friday", "Borrowing limit: 90%, because the official price is 1 h old"]);
    await runStep(3, live);
    expect(world.balances("somebody-real").ptsi).toBe(100n * SCALE);
    await runStep(4, live);
    // A hair more than the bare minimum stays locked, so a small change of the limit does not reject it.
    const { mintPrice, maxLtvBps } = world.price();
    expect(world.position(USER).collateral).toBe(minCollateral(100n * SCALE, mintPrice!, maxLtvBps - 1));
  });

  it("a rejected step changes nothing and surfaces the error", async () => {
    const { world, context } = setup();
    await runStep(0, context);
    world.issuerFreeze(USER);
    const before = world.position(USER);
    await expect(runStep(1, context)).rejects.toBeInstanceOf(PotosiError);
    expect(world.position(USER)).toEqual(before);
  });

  it("rejects a step number that does not exist", async () => {
    const { context } = setup();
    await expect(runStep(5, context)).rejects.toBeInstanceOf(RangeError);
  });
});

describe("minCollateral", () => {
  it("is the inverse of maxDebt, rounded up", () => {
    const price = 10_850_000n;
    for (const debt of [1n, 7n, 100n * SCALE, 976_5000000n, 123_456_789n]) {
      for (const ltv of [9000, 8500, 8000]) {
        const need = minCollateral(debt, price, ltv);
        expect(maxDebt(need, price, ltv)).toBeGreaterThanOrEqual(debt);
        if (need > 0n) expect(maxDebt(need - 1n, price, ltv)).toBeLessThan(debt);
      }
    }
    expect(minCollateral(0n, price, 9000)).toBe(0n);
    expect(minCollateral(976_5000000n, price, 9000)).toBe(1_000n * SCALE);
  });
});

describe("the money picture of the story", () => {
  const amounts = (bond: bigint, ptsi: bigint, collateral: bigint, debt: bigint, paidOut: bigint) => ({
    bond: bond * SCALE,
    ptsi: ptsi * SCALE,
    collateral: collateral * SCALE,
    debt: debt * SCALE,
    paidOut: paidOut * SCALE,
  });

  it("reads the money on both sides of every step", async () => {
    const { context } = setup();
    const { changes, money } = await replayPictured(5, context);
    expect(changes.map((step) => step.map(formatChange))).toHaveLength(5);
    expect(money[0].before).toEqual(STORY_OPENING);
    expect(money[0].after).toEqual(amounts(0n, 0n, 1_000n, 0n, 0n));
    expect(money[1].after).toEqual(amounts(0n, 500n, 1_000n, 500n, 0n));
    expect(money[3].before).toEqual(amounts(0n, 500n, 1_000n, 500n, 0n));
    expect(money[3].after).toEqual(amounts(0n, 500n, 1_000n, 600n, 100n));
    expect(money[4].after).toMatchObject({ ptsi: 0n, debt: 100n * SCALE, paidOut: 100n * SCALE });
  });

  it("says what moved in each step", async () => {
    const { context } = setup();
    const { money } = await replayPictured(5, context);
    const moved = money.map(({ before, after }) => movements(before!, after!));
    expect(moved[0]).toEqual([{ lane: "vault", unit: "bonds", forward: true, amount: 1_000n * SCALE }]);
    expect(moved[1]).toEqual([{ lane: "vault", unit: "PTSI", forward: false, amount: 500n * SCALE }]);
    expect(moved[2]).toEqual([]);
    expect(moved[3]).toEqual([{ lane: "payee", unit: "PTSI", forward: true, amount: 100n * SCALE }]);
    expect(moved[4]).toEqual([
      { lane: "vault", unit: "PTSI", forward: true, amount: 500n * SCALE },
      { lane: "vault", unit: "bonds", forward: false, amount: money[4].before!.collateral - money[4].after!.collateral },
    ]);
  });

  it("gives nothing, not an error, when the reading fails", async () => {
    const { context } = setup();
    context.client.position = () => Promise.reject(new PotosiError("NetworkUnavailable"));
    expect(await readMoney(context.client, USER, 0)).toBeNull();
  });

  it("round-trips the pictures, and drops them alone when they are damaged", async () => {
    const { context } = setup();
    const { changes, money } = await replayPictured(2, context);
    const stored = { state: { done: 2, view: 1 }, changes, money };
    expect(parseStory(serializeStory(stored))).toEqual(stored);
    const damaged = serializeStory(stored).replace('"bond":"0"', '"bond":"x"');
    expect(parseStory(damaged)).toEqual({ state: stored.state, changes });
  });
});
