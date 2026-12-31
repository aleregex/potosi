import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COPY } from "@/lib/i18n/load";
import { MockClient, MockWorld, PotosiError, SCALE, TEST_WALLET_BONDS, mockBackend, type Backend, type Locale, type Operation } from "@/lib/potosi";
import { recordedHelper } from "@/lib/potosi/soroban/deployment";
import { renderScreen } from "@/tests/render";
import { HelperSheet } from "./helper-sheet";
import { LoanScreen } from "./loan-screen";

vi.mock("next/navigation", () => ({ usePathname: () => "/loan", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const ME = "visitor-1";
const HOSTED = "helper-hosted";
const units = (whole: number) => BigInt(whole) * SCALE;
let world: MockWorld;

beforeEach(() => {
  window.sessionStorage.clear();
  world = new MockWorld();
  world.faucet(ME, TEST_WALLET_BONDS);
  // The loan has the row of the helper while something is owed.
  world.execute(ME, { kind: "deposit", user: ME, amount: units(100) });
  world.execute(ME, { kind: "mint", user: ME, amount: units(10) });
});
afterEach(() => vi.restoreAllMocks());

/** The simulation with a hosted helper on record, which the simulation itself never has. */
const hosting = (): Backend => ({ ...mockBackend(world), hostedHelper: HOSTED });
const show = (ui = <LoanScreen />, { backend, locale = "en" }: { backend?: Backend; locale?: Locale } = {}) => renderScreen(ui, { world, backend, account: ME, locale });
const sheet = () => within(screen.getByTestId("sheet"));

async function openSheet() {
  const user = userEvent.setup();
  await user.click(await screen.findByTestId("go-helper"));
  return user;
}

const turnOn = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(await screen.findByTestId("helper-on"));
  await screen.findByTestId("helper-status");
};

/** Owes so much of the limit that the rule has something to do. */
function closeToTheLimit() {
  world.execute(ME, { kind: "deposit", user: ME, amount: units(400) });
  world.execute(ME, { kind: "mint", user: ME, amount: units(440) });
  world.advanceToWeekday(0);
}

/** The network refuses this kind of operation, as long as the spy stands. */
function failing(kind: Operation["kind"]) {
  const submit = MockClient.prototype.submit;
  return vi.spyOn(MockClient.prototype, "submit").mockImplementation(async function (this: MockClient, operation) {
    if (operation.kind === kind) throw new PotosiError("NetworkUnavailable");
    return submit.call(this, operation);
  });
}

describe("the helper on the loan", () => {
  it("is one row of the loan, off until it is turned on, and pressing it opens its sheet and turns nothing on", async () => {
    const submit = vi.spyOn(MockClient.prototype, "submit");
    show();
    const row = await screen.findByTestId("row-helper");
    await waitFor(() => expect(within(row).getByTestId("helper-row-state").textContent).toBe("Off"));
    expect(within(row).getByTestId("helper-switch").dataset.on).toBe("false");
    expect(row.textContent).toBe("Auto-protectOffNear your limit, it uses unused bonds or your dollars.");
    expect(within(row).getAllByRole("button")).toEqual([screen.getByTestId("go-helper")]);
    await openSheet();
    expect(await screen.findByTestId("helper-on")).toBeTruthy();
    expect(screen.getByTestId("sheet-title").textContent).toBe("Auto-protect");
    expect(submit).not.toHaveBeenCalled();
    expect(world.agentOf(ME)).toBeNull();
  });

  it("is not on a loan with nothing owed, unless it is on: then it can still be turned off", async () => {
    world.execute(ME, { kind: "repay", user: ME, amount: units(10) });
    const off = show();
    await screen.findByTestId("go-get");
    expect(screen.queryByTestId("row-helper")).toBeNull();
    off.unmount();
    world.execute(ME, { kind: "set_agent", user: ME, agent: HOSTED, limits: { maxPerOp: units(1), maxPerDay: units(1), expiresAt: world.now() + 1_000 } });
    show();
    expect((await screen.findByTestId("helper-row-state")).textContent).toBe("On");
  });

  it("says that it ended, and draws it as off", async () => {
    world.execute(ME, { kind: "set_agent", user: ME, agent: HOSTED, limits: { maxPerOp: units(1), maxPerDay: units(1), expiresAt: world.now() + 1_000 } });
    world.advance(2_000);
    show();
    await waitFor(() => expect(screen.getByTestId("helper-row-state").textContent).toBe("Ended"));
    expect(screen.getByTestId("helper-switch").dataset.on).toBe("false");
  });

  it("offers only the key in the tab while no hosted address is known", async () => {
    show();
    await openSheet();
    expect((await screen.findByTestId("helper-only-tab")).textContent).toContain("A key in this tab");
    expect(screen.queryByTestId("helper-choice")).toBeNull();
    expect(screen.queryByTestId("helper-choose-hosted")).toBeNull();
    expect(screen.queryByTestId("helper-no-promise")).toBeNull();
    // What it does, and under it what it can never do.
    expect([sheet().getByTestId("helper-powers").textContent, sheet().getByTestId("helper-never").textContent]).toEqual([COPY.en.helper.can, COPY.en.helper.cannot]);
    expect(COPY.en.helper.cannot).toBe("It can't borrow, withdraw or send anything.");
    expect(sheet().getByTestId("helper-rule").textContent).toContain("passes 95% of your limit and brings it to 85%");
  });

  it.each(["en", "es", "pt"] as const)("offers the hosted helper first when it is known, in %s", async (locale) => {
    show(<LoanScreen />, { backend: hosting(), locale });
    await openSheet();
    const choice = await screen.findByTestId("helper-choice");
    const radios = within(choice).getAllByRole("radio") as HTMLInputElement[];
    expect(radios.map((radio) => radio.dataset.testid)).toEqual(["helper-choose-hosted", "helper-choose-tab"]);
    expect(radios[0].checked).toBe(true);
    expect(sheet().getByTestId("helper-no-promise").textContent).toBe(COPY[locale].helper.noPromise);
  });

  it("turns on the hosted helper with the limits and the allowance, and cannot act for it here", async () => {
    show(<LoanScreen />, { backend: hosting() });
    const user = await openSheet();
    const before = world.price().now;
    await turnOn(user);
    const status = world.agentOf(ME)!;
    expect(status.agent).toBe(HOSTED);
    expect(status.limits).toEqual({ maxPerOp: units(100), maxPerDay: units(300), expiresAt: before + 7 * 86_400 });
    expect(status.allowance).toBe(units(2_400));
    expect(screen.getByTestId("helper-status").dataset.kind).toBe("hosted");
    expect((await screen.findByTestId("helper-since")).textContent).not.toBe(COPY.en.helper.sinceOld);
    expect(screen.getByTestId("helper-left-add").textContent).toBe("300 bonds");
    expect(screen.getByTestId("helper-done-none")).toBeTruthy();
    expect(screen.queryByTestId("helper-check")).toBeNull();
    // Nothing records when it last looked, so nothing is said about it.
    expect(screen.queryByTestId("helper-last-check")).toBeNull();
    expect(screen.getByTestId("helper-row-state").textContent).toBe("On");
    expect(screen.getByTestId("helper-switch").dataset.on).toBe("true");
  });

  it("says when the last check was once somebody can tell", async () => {
    world.execute(ME, { kind: "set_agent", user: ME, agent: HOSTED, limits: { maxPerOp: units(1), maxPerDay: units(1), expiresAt: world.now() + 1_000 } });
    show(<HelperSheet lastCheck={world.now()} />, { backend: hosting() });
    expect((await screen.findByTestId("helper-last-check")).parentElement!.textContent).toContain(COPY.en.helper.lastCheck);
  });

  it("lists what the helper did, read from the ledger", async () => {
    closeToTheLimit();
    world.execute(ME, { kind: "set_agent", user: ME, agent: HOSTED, limits: { maxPerOp: units(10), maxPerDay: units(30), expiresAt: world.now() + 1_000 } });
    world.execute(ME, { kind: "approve_topups", user: ME, amount: units(30), expiresAt: world.now() + 1_000 });
    world.execute(HOSTED, { kind: "agent_topup", agent: HOSTED, user: ME, amount: units(10) });
    world.execute(HOSTED, { kind: "agent_repay", agent: HOSTED, user: ME, amount: units(5) });
    show(<HelperSheet />, { backend: hosting() });
    const deeds = await screen.findAllByTestId("helper-deed");
    expect(deeds.map((deed) => deed.querySelector("span")!.textContent)).toEqual(["It paid back $5.00", "It added 10 bonds"]);
    expect(screen.getByTestId("helper-left-add").textContent).toBe("20 bonds");
    // The simulation has no transaction to link to.
    expect(screen.queryByTestId("helper-deed-link")).toBeNull();
    expect(deeds[0].textContent).toContain("Simulated");
  });

  it("names the key in the tab, which acts when its button is pressed", async () => {
    closeToTheLimit();
    show();
    const user = await openSheet();
    await turnOn(user);
    expect(world.agentOf(ME)!.agent).toMatch(/^helper-[0-9A-F]{4}$/);
    expect(screen.getByTestId("helper-status").dataset.kind).toBe("tab");
    const held = world.position(ME).collateral;
    await user.click(screen.getByTestId("helper-check"));
    await waitFor(() => expect(screen.getByTestId("helper-result").textContent).toMatch(/^It added .+ bonds$/));
    expect(world.position(ME).collateral).toBeGreaterThan(held);
    expect((await screen.findAllByTestId("helper-deed"))).toHaveLength(1);
    // With nothing left to do the button takes no press, and the line under it says why.
    await waitFor(() => expect(screen.getByTestId("helper-quiet").textContent).toBe("Nothing to do: your debt is under 95% of your limit."));
    const after = world.position(ME).collateral;
    await user.click(screen.getByTestId("helper-check"));
    expect(world.position(ME).collateral).toBe(after);
    expect(await screen.findAllByTestId("helper-deed")).toHaveLength(1);
  });

  it("does not send limits that make no sense", async () => {
    show();
    const user = await openSheet();
    await user.clear(await screen.findByTestId("helper-per-day"));
    await user.type(screen.getByTestId("helper-per-day"), "50");
    expect(screen.getByTestId("helper-fault").textContent).toBe(COPY.en.helper.dayUnder);
    await user.click(screen.getByTestId("helper-on"));
    expect(world.agentOf(ME)).toBeNull();
    expect(screen.queryByTestId("progress")).toBeNull();
  });

  it("says that turning it on failed, and goes on from the second signature", async () => {
    show(<LoanScreen />, { backend: hosting() });
    const user = await openSheet();
    const spy = failing("approve_topups");
    await user.click(await screen.findByTestId("helper-on"));
    expect((await screen.findByTestId("progress-problem")).textContent).toContain(COPY.en.progress.partly);
    expect(world.agentOf(ME)!.agent).toBe(HOSTED);
    spy.mockRestore();
    const submit = vi.spyOn(MockClient.prototype, "submit");
    await user.click(screen.getByTestId("progress-again"));
    await screen.findByTestId("helper-status");
    expect(submit.mock.calls.map(([operation]) => operation.kind)).toEqual(["approve_topups"]);
    expect(world.agentOf(ME)!.allowance).toBe(units(2_400));
  });

  it("shows a helper without its allowance after going back, and offers to give it", async () => {
    show();
    const user = await openSheet();
    const spy = failing("approve_topups");
    await user.click(await screen.findByTestId("helper-on"));
    await user.click(await screen.findByTestId("progress-back"));
    expect((await screen.findByTestId("helper-no-allowance")).textContent).toBe(COPY.en.helper.noAllowance);
    spy.mockRestore();
    await user.click(screen.getByTestId("helper-allow"));
    await waitFor(() => expect(screen.queryByTestId("helper-no-allowance")).toBeNull());
  });

  it("turns off with both signatures and says so", async () => {
    show(<LoanScreen />, { backend: hosting() });
    const user = await openSheet();
    await turnOn(user);
    const submit = vi.spyOn(MockClient.prototype, "submit");
    await user.click(screen.getByTestId("helper-off"));
    expect((await screen.findByTestId("helper-turned-off")).textContent).toBe("Auto-protect is off.");
    expect(submit.mock.calls.map(([operation]) => operation.kind)).toEqual(["revoke_agent", "approve_topups"]);
    expect(world.agentOf(ME)).toBeNull();
    await waitFor(() => expect(screen.getByTestId("helper-row-state").textContent).toBe("Off"));
  });

  it("stays in reach of an account with nothing in it while it is on", async () => {
    world = new MockWorld();
    world.execute(ME, { kind: "set_agent", user: ME, agent: HOSTED, limits: { maxPerOp: units(1), maxPerDay: units(1), expiresAt: world.now() + 1_000 } });
    show();
    expect(await screen.findByTestId("go-helper")).toBeTruthy();
    expect(screen.getByTestId("loan-to-bonds")).toBeTruthy();
  });
});

describe("the hosted helper's address", () => {
  const real = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";

  it("is read from the helper of a deployment record, and only when it can exist", () => {
    expect(recordedHelper({})).toBeNull();
    expect(recordedHelper({ helper: {} })).toBeNull();
    expect(recordedHelper({ helper: { address: "soon" } })).toBeNull();
    expect(recordedHelper({ helper: { address: real } })).toBe(real);
  });
});
