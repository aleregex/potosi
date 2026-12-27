import { screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import breakIt from "@/docs/evidence/break-it.json";
import lastLoan from "@/docs/evidence/last-loan.json";
import { COPY } from "@/lib/i18n/load";
import { PotosiError } from "@/lib/potosi";
import { loanFrom, type Loan } from "@/lib/potosi/loan";
import { TESTNET_DEPLOYMENT, contractUrl, transactionJsonUrl, transactionUrl } from "@/lib/potosi/soroban/deployment";
import { renderScreen } from "@/tests/render";
import judgeLoan from "@/docs/evidence/judge-loan.json";
import { loanToShow, overLimitAttempt, refusedAttempt, type Shown } from "./proof";
import { ProofPage } from "./proof-page";

vi.mock("next/cache", () => ({ cacheLife: () => {} }));
afterEach(() => vi.unstubAllEnvs());

const RECORDED = loanFrom(lastLoan, TESTNET_DEPLOYMENT.vault);
const hashOf = (digit: string) => digit.repeat(64);
const LIVE: Loan = {
  account: "GCHRG75FPZY4U7SJABNFAY5G2GHD3ECH7MIN7BZJXKLNPMR3BOES7GZA",
  steps: RECORDED.steps.map((step, index) => ({ ...step, hash: hashOf(String(index + 1)) })),
};
const NOW = Date.UTC(2026, 11, 27, 6, 21) / 1000;

describe("which loan is shown", () => {
  it("is the network's own when it has one", async () => {
    vi.stubEnv("NEXT_PUBLIC_POTOSI_MODE", "testnet");
    expect(await loanToShow(async () => ({ loan: LIVE, readAt: NOW }))).toEqual({ loan: LIVE, recorded: null, time: NOW });
  });

  it("is the recorded one, and says why, when there is none or no answer", async () => {
    vi.stubEnv("NEXT_PUBLIC_POTOSI_MODE", "testnet");
    const time = Math.floor(Date.parse(lastLoan.recordedAt) / 1000);
    expect(await loanToShow(async () => ({ loan: null, readAt: NOW }))).toEqual({ loan: RECORDED, recorded: "none", time });
    const failing = async () => {
      throw new PotosiError("NetworkUnavailable");
    };
    expect(await loanToShow(failing)).toEqual({ loan: RECORDED, recorded: "unread", time });
  });

  it("does not wait for ever", async () => {
    vi.stubEnv("NEXT_PUBLIC_POTOSI_MODE", "testnet");
    vi.useFakeTimers();
    const shown = loanToShow(() => new Promise(() => {}));
    await vi.advanceTimersByTimeAsync(20_000);
    vi.useRealTimers();
    expect((await shown).recorded).toBe("unread");
  });

  it("asks no network in the simulation", async () => {
    vi.stubEnv("NEXT_PUBLIC_POTOSI_MODE", "mock");
    const read = vi.fn();
    expect((await loanToShow(read)).recorded).toBe("simulated");
    expect(read).not.toHaveBeenCalled();
  });
});

it("links the refused attempt that its words describe", () => {
  const step = breakIt.attacks.flatMap(({ steps }) => steps).find(({ label }) => label === "the agent withdraws 1 bond of the owner")!;
  expect(step.kind).toBe("failed-tx");
  expect(refusedAttempt()).toEqual({ hash: step.hash, time: Math.floor(Date.parse(breakIt.recordedAt) / 1000) });
});

it("links the request over the limit that was sent and stored as failed", () => {
  const sent = judgeLoan.transactions.find(({ name }) => name === "refused")!;
  expect(sent.successful).toBe(false);
  expect(overLimitAttempt()).toEqual({ hash: sent.hash, time: sent.closedAt });
});

describe.each(["es", "en"] as const)("the page in %s", (locale) => {
  const t = COPY[locale].proof;
  const show = (shown: Shown) => renderScreen(<ProofPage copy={COPY[locale]} locale={locale} shown={shown} refused={refusedAttempt()} overLimit={overLimitAttempt()} />, { account: null, locale });

  it("links every step, the refused attempt, the contracts and the code", () => {
    show({ loan: LIVE, recorded: null, time: NOW });
    const steps = screen.getAllByTestId("proof-step");
    expect(steps.map((step) => step.dataset.kind)).toEqual(["deposit", "mint", "repay", "withdraw"]);
    steps.forEach((step, index) => {
      const { hash } = LIVE.steps[index];
      expect(within(step).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([transactionUrl(hash), transactionJsonUrl(hash)]);
      expect(step.textContent).toContain(Object.values(t.steps)[index]);
    });
    expect(screen.queryByTestId("proof-recorded")).toBeNull();
    expect(screen.getByTestId("proof-source").textContent).toContain(locale === "es" ? "27 de diciembre de 2026, 06:21 UTC" : "December 27, 2026, 06:21 UTC");
    expect(screen.getByTestId("proof-accounts").getAttribute("href")).toBe("/accounts");
    expect(screen.getByTestId("proof-refused-link").getAttribute("href")).toBe(transactionUrl(refusedAttempt()!.hash));
    expect(screen.getByTestId("proof-over-limit-link").getAttribute("href")).toBe(transactionUrl(overLimitAttempt()!.hash));
    expect(screen.getByTestId("proof-refused").textContent).toContain(t.overLimitText);
    const { vault, ptsi, price, bond } = TESTNET_DEPLOYMENT;
    expect(within(screen.getByTestId("proof-contracts")).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      ...[vault, ptsi, price, bond].map(contractUrl),
      "https://github.com/aleregex/potosi",
    ]);
  });

  it.each(["simulated", "unread", "none"] as const)("marks a recorded loan and dates it: %s", (recorded) => {
    show({ loan: RECORDED, recorded, time: NOW });
    expect(screen.getByTestId("proof-recorded").textContent).toBe(t.recordedMark);
    const source = screen.getByTestId("proof-source").textContent;
    expect(source).toContain(t.recorded[recorded].split("{when}")[0]);
    expect(source).toContain("2026, 06:21 UTC");
  });
});
