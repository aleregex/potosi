import { cleanup, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VaultScreen } from "@/app/vault/vault-screen";
import { DAY, HOUR, MockWorld, SCALE, TEST_WALLET_BONDS, closeLine, type Locale } from "@/lib/potosi";
import { renderScreen } from "@/tests/render";
import { LoanScreen } from "./loan-screen";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const ME = "visitor-1";
let world: MockWorld;

/** The largest loan, and the value falls until it is over the line. */
beforeEach(() => {
  window.sessionStorage.clear();
  world = new MockWorld({ seed: false });
  world.faucet(ME, TEST_WALLET_BONDS);
  world.execute(ME, { kind: "deposit", user: ME, amount: 1_000n * SCALE });
  world.execute(ME, { kind: "mint", user: ME, amount: world.limit(ME).available });
  world.setReporterHalted(true);
  while (!closeLine(world.position(ME), world.price().mintPrice).over) {
    world.advance(DAY);
    const { nav } = world.price();
    world.reportNav(nav - nav / 100n, world.now());
  }
});

const giveBack = (part: bigint) => world.execute(ME, { kind: "repay", user: ME, amount: world.position(ME).debt / part });

async function said(locale: Locale): Promise<string> {
  renderScreen(<LoanScreen />, { world, account: ME, locale });
  // The notice says it whole where there are dates to tell or a pause; near the limit it is one short sentence, with all of it one press under it.
  const notice = await screen.findByTestId("limit-notice");
  const text = (within(notice).queryByTestId("limit-text") ?? within(notice).getByTestId("limit-short")).textContent!;
  cleanup();
  return text;
}

describe("what the loan's place says of a loan reported over the line", () => {
  it("promises no day by itself: the wait is counted from a report", async () => {
    expect(await said("en")).toContain(
      "You owe too much for what your bonds are worth. Somebody can report it, and a whole day later part of them can be used to pay your debt. Pay dollars back to avoid it.",
    );
  });

  it("says since when, and from when it can be closed", async () => {
    world.close("anybody", ME);
    expect(await said("en")).toMatch(/^You owe too much .* It was reported on \w+day (at )?\d\d:\d\d, and from \w+day (at )?\d\d:\d\d part of them can be used/);
    world.advance(DAY);
    const due = await said("en");
    expect(due).toContain("so part of them can be used to pay your debt now");
    expect(due).not.toContain("a whole day");
  });

  /** The outside review's scenario: the owner does what the app asked, and the report still counts, for as long as the vault says. */
  it("goes on saying it to an owner who gave a tenth back and is well, until the report expires", async () => {
    world.close("anybody", ME);
    world.advance(HOUR);
    giveBack(10n);
    world.setReporterHalted(false);
    expect(await said("en")).toMatch(/that report still counts.* part of them can be used to pay your debt from \w+day/);
    world.advance(2 * DAY);
    for (const [locale, atOnce] of [["en", "at once, with no new wait"], ["es", "en el acto, sin otra espera"], ["pt", "na hora, sem outra espera"]] as const) {
      expect(await said(locale)).toContain(atOnce);
    }
    renderScreen(<LoanScreen />, { world, account: ME, locale: "en" });
    expect((await screen.findByTestId("limit-word")).textContent).toBe("Reported");
    cleanup();
    // The report was an hour before: two days after it could close the loan, it no longer counts.
    world.advance(DAY - HOUR);
    expect(await said("en")).toContain("that report still counts");
    world.advance(1);
    renderScreen(<LoanScreen />, { world, account: ME, locale: "en" });
    await screen.findByTestId("limit");
    expect(document.body.textContent).not.toContain("report still counts");
  });

  it("does not say that a calm loan is fine while a report counts, and says it once none does", async () => {
    world.close("anybody", ME);
    giveBack(2n);
    world.setReporterHalted(false);
    world.advance(DAY);
    const shown = renderScreen(<LoanScreen />, { world, account: ME, locale: "en" });
    expect((await screen.findByTestId("limit")).dataset.state).toBe("calm");
    expect(screen.getByTestId("limit-word").textContent).toBe("Reported");
    expect(screen.getByTestId("limit-short").textContent).toContain("that report still counts");
    expect(screen.getByTestId("limit-notice").dataset.tone).toBe("danger");
    expect(document.body.textContent).not.toContain("You are fine");
    shown.unmount();
    world.close("anybody", ME);
    renderScreen(<LoanScreen />, { world, account: ME, locale: "en" });
    await screen.findByTestId("limit");
    expect(screen.queryByTestId("limit-word")).toBeNull();
    expect(screen.queryByTestId("limit-notice")).toBeNull();
  });

  it("says it beside the pause while no price is fresh", async () => {
    // The official value is two days old when the loan is reported, so it is too old before the report is.
    world.advance(2 * DAY);
    world.close("anybody", ME);
    giveBack(10n);
    world.advance(2 * DAY + HOUR);
    expect(await said("en")).toMatch(/^There is no fresh price right now.* that report still counts.* at once, with no new wait/);
  });

  it("says nothing of it once everything was given back", async () => {
    world.close("anybody", ME);
    giveBack(1n);
    renderScreen(<LoanScreen />, { world, account: ME, locale: "en" });
    await screen.findByTestId("available");
    expect(screen.queryByTestId("limit")).toBeNull();
    expect(document.body.textContent).not.toContain("report");
  });

  it("is said in My vault too, over the line and under it", async () => {
    world.close("anybody", ME);
    renderScreen(<VaultScreen />, { world, account: ME });
    expect((await screen.findByTestId("close-clock")).textContent).toMatch(/Reported .+ can be closed from/);
    cleanup();
    giveBack(10n);
    world.advance(2 * DAY);
    renderScreen(<VaultScreen />, { world, account: ME });
    expect((await screen.findByTestId("close-clock")).textContent).toContain("at once");
  });
});
