import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import record from "@/docs/evidence/mainnet-one-wallet.json";
import { COPY } from "@/lib/i18n/load";
import { renderScreen } from "@/tests/render";
import { EnterScreen } from "./enter-screen";
import { TOLD, WALKED } from "./mainnet-run";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.unstubAllEnvs());

const turn = (value: string) => vi.stubEnv("NEXT_PUBLIC_POTOSI_MAINNET", value);

it("has every step on the one day that the page gives", () => {
  expect(new Set(WALKED.map(({ at }) => at.slice(0, 10))).size).toBe(1);
  expect(TOLD.map(({ name }) => name)).toEqual(["cashIn", "buy", "lock", "mint", "cashOut", "buyBack", "repay", "unlock"]);
});

describe.each(["es", "en", "pt"] as const)("the run on mainnet on the first screen in %s", (locale) => {
  const t = COPY[locale].run;

  it.each(["on", ""])("tells the record, with its links and its limits, whether mainnet is on or off: %j", (value) => {
    turn(value);
    renderScreen(<EnterScreen />, { account: null, locale });
    const steps = screen.getAllByTestId("mainnet-step");
    expect(steps.map((step) => step.getAttribute("href"))).toEqual(TOLD.map(({ tx }) => `https://stellar.expert/explorer/public/tx/${tx}`));
    for (const { tx } of TOLD) expect(record.steps.map((step) => step.tx)).toContain(tx);
    const band = screen.getByTestId("mainnet-band");
    expect(band.textContent).not.toMatch(/\{|\}/);
    expect(band.textContent).toContain("2027");
    // The figures are the record's, as the language writes them.
    for (const amount of ["29", "2.414654", "0.9210381", "0.64", "0.6247911", "11.94", "0.7110557"]) expect(band.textContent).toContain(locale === "en" ? amount : amount.replace(".", ","));
    expect(screen.getByTestId("mainnet-limits").textContent).toContain(t.limits);
    expect(screen.getByTestId("mainnet-doc").getAttribute("href")).toBe("https://github.com/aleregex/potosi/blob/main/docs/mainnet-run.md");
    expect(screen.getByTestId("enter-mainnet").getAttribute("href")).toBe(`#${band.id}`);
    expect(within(band).queryAllByTestId("mainnet-enter")).toHaveLength(value === "on" ? 1 : 0);
  });
});

it("asks before the real thing, as the switch does", () => {
  turn("on");
  renderScreen(<EnterScreen />, { account: null });
  fireEvent.click(screen.getByTestId("mainnet-enter"));
  expect(screen.getByTestId("network-points")).toBeDefined();
});
