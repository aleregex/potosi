import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { COPY } from "@/lib/i18n/load";
import { ATTACKS, formatCount, formatMoney, runAttack } from "@/lib/potosi";
import { runClosing } from "@/lib/potosi/closing";
import { ATTACK_IDS, loadBreakItRecord } from "@/lib/potosi/break-it-record";
import { SAMPLE_HASH, sampleRecord } from "@/lib/potosi/__tests__/break-it-record.sample";
import { renderScreen, slowBackend, type Scenario } from "@/tests/render";
import { BreakItScreen } from "./break-it-screen";

const tried = () => screen.getByTestId("attacks-tried").textContent;
const through = () => screen.getByTestId("attacks-through").textContent;

describe("Break It screen", () => {
  it.each<Scenario>(["empty", "normal", "frozen"])("renders in the %s scenario", (scenario) => {
    renderScreen(<BreakItScreen />, { scenario });
    for (const attack of ATTACKS) expect(screen.getByTestId(`attack-${attack.id}`)).toBeTruthy();
    expect(tried()).toBe("0");
    expect(through()).toBe("0");
  });

  it("works with no account and shows the exact call of each attack", async () => {
    const user = userEvent.setup();
    const { world } = renderScreen(<BreakItScreen />, { account: null });
    const before = world.history();
    for (const attack of ATTACKS) {
      await user.click(screen.getByTestId(`attack-${attack.id}`));
      const outcome = runAttack(attack.id);
      expect(screen.getByText(outcome.call, { selector: "p" })).toBeTruthy();
      expect(screen.getByTestId(`attack-${attack.id}-code`).textContent).toBe(`${outcome.errorName} (${outcome.code})`);
    }
    expect(tried()).toBe("6");
    expect(through()).toBe("0");
    expect(screen.getAllByText("Simulated run, no network")).toHaveLength(6);
    // The attacks leave the visitor's own world alone.
    expect(world.history()).toEqual(before);
  });

  it("counts a repeated attack and lets nothing through", async () => {
    const user = userEvent.setup();
    renderScreen(<BreakItScreen />, { account: null });
    await user.click(screen.getByTestId("attack-weekend"));
    await user.click(screen.getByTestId("attack-weekend"));
    expect(tried()).toBe("2");
    expect(through()).toBe("0");
  });
});

describe("the loan over the line", () => {
  const text = (id: string) => screen.getByTestId(`closing-${id}`).textContent;

  it.each(["en", "es", "pt"] as const)("shows who paid what and who got which bonds, in %s", async (locale) => {
    const user = userEvent.setup();
    const { world } = renderScreen(<BreakItScreen />, { account: null, locale });
    const before = world.save();
    expect(screen.queryByTestId("closing-result")).toBeNull();
    await user.click(screen.getByTestId("closing-run"));
    const run = runClosing();
    const [paid, bonds] = [formatMoney(run.paid, locale), formatCount(run.seized, locale)];
    for (const side of ["closer", "borrower"]) {
      expect(text(side)).toContain(paid);
      expect(text(side)).toContain(bonds);
    }
    expect(text("reported")).toContain("NotClosable (306)");
    expect(text("gain")).toContain(formatMoney(run.gained, locale));
    expect(text("kept")).toContain(formatCount(run.borrower.after.collateral, locale));
    expect(screen.getByTestId("closing-result").textContent).not.toMatch(/[{}]/);
    expect(screen.getByTestId("closing-result").textContent).toContain(COPY[locale].closing.simulated);
    // It is not one of the attacks, and it leaves the visitor's own world alone.
    expect(tried()).toBe("0");
    expect(world.save()).toBe(before);
    expect(screen.queryByTestId("closing-live")).toBeNull();
  });

  it("says on testnet why the visitor's contracts cannot show it, and where it was run", () => {
    renderScreen(<BreakItScreen />, { backend: slowBackend().backend, account: null, locale: "en" });
    const why = screen.getByTestId("closing-live");
    expect(why.textContent).toContain("no wait shorter than a whole day");
    expect(within(why).getByRole("link").getAttribute("href")).toContain("docs/security.md#shown-on-testnet");
  });
});

describe("Break It screen on testnet", () => {
  const record = sampleRecord();
  const recorded = loadBreakItRecord(JSON.stringify(record), record.vault);
  const onTestnet = (ui: React.ReactElement) => renderScreen(ui, { backend: slowBackend().backend, account: null });

  it("shows the recorded run with a link to each transaction, and keeps the simulation apart", () => {
    onTestnet(<BreakItScreen recorded={recorded} />);
    for (const id of ATTACK_IDS) {
      expect(screen.getByTestId(`recorded-${id}-verdict`).textContent).toBe("Rejected as expected");
      expect(screen.getByTestId(`recorded-${id}-error`).textContent).toBe(id === "lying-oracle" ? "PriceDeviation (6)" : "AboveLimit (4)");
    }
    for (const attack of ATTACKS) expect(screen.getByTestId(`attack-${attack.id}`)).toBeTruthy();
    const links = screen.getAllByRole("link", { name: `Transaction ${SAMPLE_HASH}` });
    expect(links).toHaveLength(5);
    expect(links[0].getAttribute("href")).toBe(`https://stellar.expert/explorer/testnet/tx/${SAMPLE_HASH}`);
    const rows = screen.getAllByTestId("recorded-oracle-row");
    expect(rows.filter((row) => row.textContent?.includes("Dropped"))).toHaveLength(1);
    expect(screen.getByTestId("recorded-price").textContent).toBe(
      "Price used for getting dollars: $1.0850000 before. During the lie the contract gave no price, so nobody could get dollars.",
    );
    expect(screen.getByTestId("break-it-simulated")).toBeTruthy();
    expect(screen.queryByTestId("break-it-no-record")).toBeNull();
  });

  it("shows the price of a run in which the contract went on giving one", () => {
    const old = sampleRecord();
    old.attacks[1].oracles!.mintPriceDuring = "10850002";
    onTestnet(<BreakItScreen recorded={loadBreakItRecord(JSON.stringify(old), old.vault)} />);
    expect(screen.getByTestId("recorded-price").textContent).toBe(
      "Price used for getting dollars: $1.0850000 before, $1.0850002 during the lie (it rose by $0.0000002, the interest earned in those seconds).",
    );
  });

  it.each([
    ["there is none", loadBreakItRecord(null, record.vault), "No run has been recorded."],
    ["it cannot be read", loadBreakItRecord("{", record.vault), "cannot be read"],
    ["it is of another vault", loadBreakItRecord(JSON.stringify(record), "other"), "a different vault"],
  ])("says so and offers the simulation when %s", (_, loaded, reason) => {
    onTestnet(<BreakItScreen recorded={loaded} />);
    expect(screen.getByTestId("break-it-no-record").textContent).toContain(reason);
    expect(screen.getByTestId("break-it-simulated")).toBeTruthy();
    expect(screen.queryByTestId("recorded-run")).toBeNull();
    // The case of the loan over the line, under them, has a link of its own.
    expect(screen.queryAllByRole("link").filter((link) => !screen.getByTestId("closing").contains(link))).toEqual([]);
  });

  it("sums up the recorded run above what can be run, in every mode, with the sources of the February attack", () => {
    const { unmount } = renderScreen(<BreakItScreen summary={record} />, { account: null });
    const summary = screen.getByTestId("recorded-summary");
    expect(summary.compareDocumentPosition(screen.getByTestId("attacks-tried")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(summary.textContent).toContain(`Recorded on ${record.recordedAt.slice(0, 10)}`);
    for (const id of ATTACK_IDS) expect(screen.getByTestId(`summary-${id}`).textContent).toContain("rejected, as expected");
    const sent = record.attacks.flatMap(({ steps }) => steps.filter(({ kind }) => kind !== "simulation"));
    const links = within(summary).getAllByRole("link", { hidden: true }).map((link) => link.getAttribute("href"));
    expect(links.filter((href) => href?.includes("/explorer/testnet/tx/"))).toHaveLength(sent.length);
    expect(links.slice(-2).map((href) => href?.split("/blob/main/")[1])).toEqual(["docs/february.md", "docs/evidence/february-2026.json"]);
    expect(links.filter((href) => href === "https://github.com/aleregex/potosi/actions/workflows/attack-run.yml")).toHaveLength(1);
    unmount();
    onTestnet(<BreakItScreen recorded={recorded} summary={record} />);
    expect(screen.getByTestId("recorded-summary")).toBeTruthy();
  });

  it("shows nothing of the record in mock mode", () => {
    renderScreen(<BreakItScreen recorded={recorded} />, { account: null });
    expect(screen.queryByTestId("recorded-run")).toBeNull();
    expect(screen.queryByTestId("break-it-no-record")).toBeNull();
  });
});
