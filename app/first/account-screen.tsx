"use client";

import Link from "next/link";
import { useId, useState, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { useRoom } from "@/app/ui/frame";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { bondsFromFaucet, formatYearlyRate, situationOf, type AccountAction, type Activity, type Statement } from "@/lib/potosi";
import { AccountSheet, useAccountSheet } from "./account-sheet";
import { BANNER, BANNER_BUTTON, BUTTON, BUTTON_SHAPE, OneProblem } from "./action-button";
import { useEarning, useEarningText } from "./earning";
import { CENT, useFigures } from "./figures";
import { GrowthChart } from "./growth-chart";
import { reasonFor } from "./instead";
import { LimitBar } from "./limit-bar";
import { missingOf } from "./missing";
import { Operations } from "./operations";
import { INLINE_LINK, Page, Waiting } from "./parts";
import { PendingLine } from "./pending";
import { PriceNotice } from "./price-refresh";
import { missingSale } from "./sell-sheet";
import type { SheetState } from "./sheet";
import { TestBondsButton, useBondSource } from "./test-bonds";
import { useVisit, type Visit } from "./use-statement";

export const ACTION_TEST_ID: Record<AccountAction, string> = { deposit: "go-deposit", withdraw: "go-withdraw", get: "go-get", giveBack: "go-give-back" };

const CARD = "rounded-[20px] border border-line bg-surface px-5 py-4";

/** The one screen of an account: what the bonds are worth, how they grew, and what can be done. Every operation opens over it. */
export function AccountScreen() {
  useRoom("account");
  const { copy } = useCopy();
  const visit = useVisit();
  const operations = useFollowing(async (client, account) => (account === null ? null : client.activityOf(account)));
  const sheet = useAccountSheet();
  const t = copy.account;
  if (visit === null) {
    return (
      <Waiting>
        <p className="text-[14px] leading-[1.45] text-muted" data-testid="account-about">
          {t.about}{" "}
          <Link href="/proof" className={INLINE_LINK}>
            {copy.enter.proof}
          </Link>
          {". "}
          <Link href="/accounts" className={INLINE_LINK}>
            {copy.accounts.link}
          </Link>
          .
        </p>
      </Waiting>
    );
  }
  const items = operations.data?.items ?? null;
  return (
    <>
      <Page>
        <main className="flex flex-1 flex-col gap-5 lg:grid lg:flex-none lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:items-start lg:gap-x-12 lg:gap-y-6 lg:pt-6">
          <div className="flex flex-col gap-3 empty:hidden lg:col-span-2">
            <PriceNotice />
            {sheet.away ? <Running sheet={sheet} /> : null}
            {/* An open sheet looks for the operation itself. */}
            {sheet.view === null ? <PendingLine visit={visit} /> : null}
            <NotNow visit={visit} />
          </div>
          <Worth visit={visit} sheet={sheet} />
          {/* One column beside the chart where there is room. On a phone the wide buttons go last, at the bottom of the window. */}
          <div className="contents lg:flex lg:flex-col lg:gap-6 lg:pt-2">
            <Actions visit={visit} sheet={sheet} operations={items} />
            <MainButtons visit={visit} sheet={sheet} operations={items} />
            <Dollars visit={visit} />
          </div>
          <section className={`${CARD} order-1 lg:order-none lg:col-start-1`} data-testid="operations">
            <h2 className="pb-1 text-[17px] font-semibold">{t.operations}</h2>
            {operations.data === null ? (
              <p className="text-[15px] text-muted">{operations.failed ? t.noOperations : copy.common.loading}</p>
            ) : operations.data.items.length === 0 ? (
              <p className="text-[15px] text-muted">{t.noneYet}</p>
            ) : (
              <Operations items={operations.data.items} now={operations.data.now} open={({ hash }, from) => sheet.show(`/receipt/${hash}`, from)} />
            )}
          </section>
        </main>
      </Page>
      <AccountSheet state={sheet} />
    </>
  );
}

/** The operation goes on although its sheet was put away. */
function Running({ sheet }: { sheet: SheetState }) {
  const { copy } = useCopy();
  return (
    <div role="status" data-testid="running" className={BANNER}>
      <p>{copy.pending.title}</p>
      <button type="button" className={BANNER_BUTTON} data-testid="running-show" onClick={(event) => sheet.show("", event.currentTarget)}>
        {copy.pending.show}
      </button>
    </div>
  );
}

/** What stands in the way from outside the account. */
function NotNow({ visit }: { visit: Visit }) {
  const { copy } = useCopy();
  const missing = missingOf(visit);
  const t = copy.account.notNow;
  const why = missing.deposit === "stopped" ? t.stopped : missing.get === "price" ? t.price : null;
  return why === null ? null : (
    <p className={BANNER} data-testid="not-now">
      {why}
    </p>
  );
}

function bondsText({ bonds, wallet, kept }: Statement): "none" | "kept" | "wallet" | "both" {
  if (bonds === 0n) return "none";
  return wallet === 0n ? "kept" : kept === 0n ? "wallet" : "both";
}

/** The big figure with its cents smaller. A screen reader hears it whole. */
function Big({ children }: { children: string }) {
  const [, whole, cents] = /^(.*)([.,]\d\d)$/.exec(children) ?? ["", children, ""];
  return (
    <p className="numeric text-[56px] font-semibold leading-none tracking-[-0.04em] lg:text-[72px]" data-testid="value">
      {whole}
      <span className="text-[0.5em] tracking-[-0.02em] text-muted">{cents}</span>
    </p>
  );
}

/** What the bonds are worth, what they earned, and how they got there. */
function Worth({ visit, sheet }: { visit: Visit; sheet: SheetState }) {
  const { copy, locale } = useCopy();
  const { mode } = usePotosi();
  const { money, bonds } = useFigures();
  const earning = useEarning(visit);
  const earningText = useEarningText();
  const { statement, price } = visit;
  const t = copy.account;
  const some = statement.bonds > 0n;
  return (
    <section data-testid="certificate" className="flex flex-col gap-4 lg:row-span-1">
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-[16px] font-medium text-muted">{t.title}</h1>
          <button type="button" data-testid="go-how" aria-haspopup="dialog" onClick={(event) => sheet.show("/how", event.currentTarget)} className={`${BUTTON_SHAPE} ${BUTTON.quiet} -my-2 !w-fit shrink-0`}>
            {t.strip.title}
          </button>
        </div>
        <Big>{money(statement.value)}</Big>
        {some ? (
          <p className="text-[16px] font-semibold leading-[1.35] text-positive">
            {earning.since !== null && earning.since >= CENT ? (
              <>
                <span data-testid="earned-since">+{fill(t.since, { amount: money(earning.since) })}</span>
                {" · "}
              </>
            ) : null}
            <span data-testid="earned-today">{earningText(visit, earning)}</span>
          </p>
        ) : (
          <p className="text-[16px] leading-[1.4] text-muted" data-testid="no-bonds">
            {fill(t.none, { rate: formatYearlyRate(price.accrual.ratePerDay, locale) })}
          </p>
        )}
        {some ? (
          <div data-testid="row-bonds" className="text-[14px] leading-[1.4] text-muted">
            <p>
              <span className="numeric font-medium text-ink" data-testid="row-bonds-figure">
                {bonds(statement.bonds)}
              </span>
              {bondsFromFaucet(mode) ? (
                <>
                  {" · "}
                  <span data-testid="bonds-from">{t.faucet}</span>
                </>
              ) : null}
            </p>
            <p data-testid="row-bonds-text">{fill(t.bonds[bondsText(statement)], { kept: bonds(statement.kept), wallet: bonds(statement.wallet) })}</p>
          </div>
        ) : null}
      </div>
      <GrowthChart visit={visit} earning={earning} />
    </section>
  );
}

const Glyph = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);
const GLYPHS = {
  buy: <path d="M12 5v14M5 12h14" />,
  // A coin coming down into the hand.
  get: <path d="M12 3v11M7.5 10L12 14.5 16.5 10M4 16v2.5A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5V16" />,
  giveBack: <path d="M9 14L4 9l5-5M4.5 9H14a6 6 0 0 1 0 12h-3" />,
  sell: <path d="M7 17L17 7M8.5 7H17v8.5" />,
  more: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3" />,
};

interface Round {
  name: keyof typeof GLYPHS;
  testId: string;
  path: string;
  /** Why it cannot be done now, or null. */
  why: string | null;
}

/** The actions in a row, a drawing and a word each. One that cannot be done now says why when it is pressed. */
function Actions({ visit, sheet, operations }: { visit: Visit; sheet: SheetState; operations: readonly Activity[] | null }) {
  const { copy } = useCopy();
  const { client } = usePotosi();
  const source = useBondSource(operations);
  const id = useId();
  const [asked, setAsked] = useState<string | null>(null);
  const t = copy.account;
  const missing = missingOf(visit);
  const why = (action: AccountAction) => {
    const lacks = missing[action];
    // Dollars that are somewhere else can be sent back: the sheet has the address for it.
    return lacks === null || lacks === "dollarsInWallet" ? null : reasonFor(copy.instead, action, lacks, visit.statement).title;
  };
  const noSale = missingSale(visit);
  const rounds: Round[] = [
    { name: "buy", testId: "buy-bonds", path: "/buy", why: missing.deposit === "stopped" ? why("deposit") : sellsHere(client, source.faucet) ? null : t.trial.buy },
    { name: "get", testId: "go-get", path: "/get", why: why("get") },
    { name: "giveBack", testId: "go-give-back", path: "/give-back", why: why("giveBack") },
    { name: "sell", testId: "go-sell", path: "/sell", why: noSale === null ? null : copy.sell.cannot[noSale] },
    { name: "more", testId: "go-more", path: "/more", why: null },
  ];
  const said = rounds.find(({ name }) => name === asked)?.why ?? null;
  return (
    <section data-testid="rows" className="flex flex-col gap-3">
      <ul className="grid grid-cols-5 gap-1">
        {rounds.map(({ name, testId, path, why: reason }) => (
          <li key={name}>
            <button
              type="button"
              data-testid={testId}
              aria-haspopup={reason === null ? "dialog" : undefined}
              aria-disabled={reason !== null || undefined}
              aria-describedby={reason === null ? undefined : `${id}-${name}`}
              onClick={(event) => {
                setAsked(reason === null ? null : name);
                if (reason === null) sheet.show(path, event.currentTarget);
              }}
              className="group flex w-full flex-col items-center gap-2 rounded-2xl pb-1 text-[14px] font-medium aria-disabled:cursor-default aria-disabled:text-muted"
            >
              <span className="grid size-[58px] place-items-center rounded-full border border-line bg-surface text-ink group-hover:border-ink group-aria-disabled:border-transparent group-aria-disabled:bg-line/50 group-aria-disabled:text-muted/70">
                <Glyph>{GLYPHS[name]}</Glyph>
              </span>
              {t.short[name]}
            </button>
            {reason === null ? null : (
              <span id={`${id}-${name}`} data-testid={`${testId}-why`} className="sr-only">
                {reason}
              </span>
            )}
          </li>
        ))}
      </ul>
      <p role="status" data-testid="why-not" className="rounded-2xl bg-line/40 px-4 py-2.5 text-center text-[14px] empty:hidden">
        {said}
      </p>
    </section>
  );
}

/** The desk takes test USDC: only where the bonds are test ones too. */
const sellsHere = (client: { sellsBonds: boolean } | null, faucet: boolean) => faucet && client?.sellsBonds === true;

/** The sentence for the dollars. */
function dollarsText(statement: Statement): "noBonds" | "canTake" | "notNow" | "owing" | "owingFull" | "owingPaused" {
  const situation = situationOf(statement);
  return situation === "blocked" ? "notNow" : situation;
}

/** The optional part: dollars without selling. One offer while nothing is owed; then what is owed, and how far the limit is. */
function Dollars({ visit }: { visit: Visit }) {
  const { copy } = useCopy();
  const { money } = useFigures();
  const { statement, account } = visit;
  const t = copy.account;
  const owing = statement.owed > 0n;
  const situation = dollarsText(statement);
  const text = fill(t.dollars[situation], { owed: money(statement.owed), available: money(statement.available) });
  return (
    <section data-testid="row-dollars" className={`${CARD} flex flex-col gap-3`}>
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-[16px] font-semibold leading-[1.3]" data-testid={owing ? undefined : "row-dollars-offer"}>
            {owing ? t.dollars.taken : t.dollars.offer}
          </h2>
          {/* While more can be taken, the two figures below say it all. */}
          {situation === "owing" ? null : (
            <p className="text-[14px] leading-[1.4] text-muted" data-testid="row-dollars-text">
              {text}
            </p>
          )}
        </div>
        <p className="shrink-0 text-right">
          <span className="numeric whitespace-nowrap text-[17px] font-medium" data-testid="row-dollars-figure">
            {money(account.balances.ptsi)}
          </span>
          <span className="block text-[13px] text-muted">
            <abbr title={t.dollars.title} className="no-underline">
              {t.dollars.ticker}
            </abbr>{" "}
            {t.dollars.where}
          </span>
        </p>
      </div>
      {owing ? (
        <>
          <dl className="grid grid-cols-2 gap-3">
            {(["owed", "available"] as const).map((name) => (
              <div key={name}>
                <dt className="text-[14px] text-muted">{t[name]}</dt>
                <dd className="numeric text-[24px] font-semibold leading-[1.2]" data-testid={name}>
                  {money(statement[name])}
                </dd>
              </div>
            ))}
          </dl>
          <LimitBar visit={visit} />
          <p className="text-[14px] font-medium" data-testid="loan-terms">
            {t.dollars.terms}
          </p>
        </>
      ) : null}
    </section>
  );
}

/** The two commonest things to do in the state the account is in. On a phone they stay at the bottom of the window. */
function MainButtons({ visit, sheet, operations }: { visit: Visit; sheet: SheetState; operations: readonly Activity[] | null }) {
  const { copy } = useCopy();
  const { client } = usePotosi();
  const source = useBondSource(operations);
  const { statement } = visit;
  const t = copy.account;
  const missing = missingOf(visit);
  const empty = statement.bonds === 0n && statement.owed === 0n;
  // A stopped account can receive no bonds.
  const sells = sellsHere(client, source.faucet) && missing.deposit !== "stopped";
  // With nothing left to take, giving back is what comes next.
  const second: AccountAction | null = empty ? null : missing.get === null ? "get" : statement.owed > 0n ? "giveBack" : null;
  const wide = (testId: string, path: string, look: keyof typeof BUTTON, text: string) => (
    <button type="button" data-testid={testId} aria-haspopup="dialog" onClick={(event) => sheet.show(path, event.currentTarget)} className={`${BUTTON_SHAPE} ${BUTTON[look]}`}>
      {text}
    </button>
  );
  return (
    <div data-testid="main-buttons" className="sticky bottom-0 z-10 order-2 -mx-5 mt-auto flex flex-col gap-2 border-t border-line bg-desk px-5 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 lg:static lg:order-none lg:mx-0 lg:mt-0 lg:border-0 lg:p-0">
      <OneProblem>
        <div className={`grid gap-2.5 ${empty || second === null || !sells ? "" : "grid-cols-2"}`}>
          {sells ? wide("main-buy", "/buy", "solid", empty ? copy.bonds.buy : t.buyMore) : null}
          {empty && source.faucet ? <TestBondsButton statement={statement} look={sells ? "outlined" : "solid"} disabled={!source.left} /> : null}
          {second === null ? null : wide(second === "get" ? "main-get" : "main-give-back", second === "get" ? "/get" : "/give-back", sells ? "outlined" : "solid", t.actions[second])}
        </div>
      </OneProblem>
      {empty && (!sells || !source.left) ? (
        <p className="text-center text-[13px] leading-[1.35] text-muted" data-testid="where-bonds-come-from">
          {source.text}
        </p>
      ) : null}
    </div>
  );
}
