"use client";

import Link from "next/link";
import { useId, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { ACTION_PATH, useRoom } from "@/app/ui/frame";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { SCALE, earningsAt, formatYearlyRate, nextAction, situationOf, worthOf, type AccountAction, type Activity, type Statement } from "@/lib/potosi";
import { AccountSheet, useAccountSheet } from "./account-sheet";
import { BANNER, BANNER_BUTTON, BUTTON, BUTTON_SHAPE, OneProblem } from "./action-button";
import { useEarning, useEarningText } from "./earning";
import { CENT, useFigures } from "./figures";
import { BondIcon, DollarIcon, HowItWorks, HowStrip } from "./how-strip";
import { reasonFor } from "./instead";
import { LimitBar } from "./limit-bar";
import { missingOf } from "./missing";
import { Operations } from "./operations";
import { Certificate, INLINE_LINK, Page, Waiting } from "./parts";
import { PendingLine } from "./pending";
import { PriceNotice } from "./price-refresh";
import type { SheetState } from "./sheet";
import { TestBondsButton, useBondSource } from "./test-bonds";
import { useVisit, type Visit } from "./use-statement";
import { ValueChart } from "./value-chart";

export const ACTION_TEST_ID: Record<AccountAction, string> = { deposit: "go-deposit", withdraw: "go-withdraw", get: "go-get", giveBack: "go-give-back" };

/** The one screen of an account: what there is, what can be done with it, and what was done. Every operation opens over it. */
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
  const { statement } = visit;
  const empty = statement.bonds === 0n && statement.owed === 0n;
  return (
    <>
      <Page>
        <main className="flex flex-1 flex-col gap-3 lg:flex-none lg:gap-5 lg:pt-4">
          {empty ? <HowStrip /> : null}
          <PriceNotice />
          {sheet.away ? <Running sheet={sheet} /> : null}
          {/* An open sheet looks for the operation itself. */}
          {sheet.view === null ? <PendingLine visit={visit} /> : null}
          <NotNow visit={visit} />
          <Position visit={visit} sheet={sheet} empty={empty} />
          <Assets visit={visit} sheet={sheet} operations={operations.data?.items ?? null} />
          {empty ? null : <HowItWorks />}
          <section className="mt-1 flex flex-col gap-2 rounded-form border border-line bg-surface px-4 py-3.5 lg:px-6 lg:py-5" data-testid="operations">
            <h2 className="font-serif text-[18px] font-semibold">{t.operations}</h2>
            {operations.data === null ? (
              <p className="text-[14px] text-muted">{operations.failed ? t.noOperations : copy.common.loading}</p>
            ) : operations.data.items.length === 0 ? (
              <p className="text-[14px] text-muted">{t.noneYet}</p>
            ) : (
              <Operations items={operations.data.items} now={operations.data.now} />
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
    <p className="rounded-form border border-ink bg-surface px-3.5 py-2.5 text-[14px] leading-[1.4]" data-testid="not-now">
      {why}
    </p>
  );
}

const STATS = "grid grid-cols-3 divide-x divide-line border-t border-line pt-2.5 lg:pt-4";

function Stat({ label, testId, tone = "", children }: { label: string; testId: string; tone?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col justify-between gap-1 px-2.5 first:pl-0 last:pr-0 lg:px-7">
      <dt className="text-[13px] leading-[1.25] text-muted lg:text-[14px]">{label}</dt>
      <dd className={`numeric whitespace-nowrap text-[16px] font-medium lg:text-[24px] ${tone}`} data-testid={testId}>
        {children}
      </dd>
    </div>
  );
}

/** What the bonds are worth and what they earn, first. Then what is owed, what else can be taken, and how much of the limit is in use. */
function Position({ visit, sheet, empty }: { visit: Visit; sheet: SheetState; empty: boolean }) {
  const { copy, locale } = useCopy();
  const { money, fineMoney } = useFigures();
  const earning = useEarning(visit);
  const earningText = useEarningText();
  const { statement, price } = visit;
  const t = copy.account;
  const { day, month, year } = earningsAt(statement.value, price.accrual);
  const some = statement.bonds > 0n;
  const seen = earning.since !== null && earning.since >= CENT;
  return (
    <Certificate>
      <div className="flex flex-col gap-3 lg:gap-4">
        <div className="grid gap-3 lg:grid-cols-2 lg:gap-12">
          <div className="flex flex-col gap-1 lg:justify-center lg:gap-1.5">
            <div className="-mr-1 flex items-center justify-between gap-3 lg:justify-start lg:gap-4">
              <h1 className="font-serif text-[18px] font-semibold leading-[1.2]">{t.title}</h1>
              {empty ? null : (
                <button
                  type="button"
                  data-testid="go-yield"
                  aria-haspopup="dialog"
                  onClick={(event) => sheet.show("/yield", event.currentTarget)}
                  className={`${BUTTON_SHAPE} ${BUTTON.quiet} -my-1.5 !w-fit shrink-0 whitespace-nowrap`}
                >
                  {t.how}
                </button>
              )}
            </div>
            <p className="numeric text-[40px] font-medium leading-[1.1] lg:text-[52px]" data-testid="value">
              {money(statement.value)}
            </p>
            {some ? (
              <p className="text-[17px] font-semibold text-positive lg:text-[19px]" data-testid="earned-today">
                {earningText(visit, earning)}
              </p>
            ) : (
              <p className="text-[15px] leading-[1.4] text-muted" data-testid="no-bonds">
                {fill(t.none, { rate: formatYearlyRate(price.accrual.ratePerDay, locale) })}
              </p>
            )}
            {some && earning.since !== null && seen && earning.since > earning.today ? (
              <p className="text-[15px] text-positive" data-testid="earned-since">
                {fill(t.since, { amount: money(earning.since) })}
              </p>
            ) : some && earning.since !== null && !seen ? (
              <p className="text-[14px] text-muted" data-testid="earning-started">
                {t.starting}
              </p>
            ) : null}
          </div>
          {/* A phone has the chart in the sheet of how it earns. */}
          {some ? (
            <div className="hidden lg:block">
              <p className="flex items-baseline justify-between text-[15px] text-muted">
                {copy.yield.one}
                <span className="numeric font-medium text-ink">{fineMoney(worthOf(SCALE, price))}</span>
              </p>
              <ValueChart />
            </div>
          ) : null}
        </div>
        {empty ? null : (
          <div className={some ? "flex flex-col gap-3 lg:grid lg:grid-cols-[3fr_2fr] lg:gap-10" : ""}>
            {some ? (
              <dl className={STATS} data-testid="earnings">
                <Stat label={t.position.day} testId="earn-day" tone="text-positive">
                  +{fineMoney(day)}
                </Stat>
                <Stat label={t.position.month} testId="earn-month" tone="text-positive">
                  +{money(month)}
                </Stat>
                <Stat label={t.position.year} testId="earn-year" tone="text-positive">
                  +{money(year)}
                </Stat>
              </dl>
            ) : null}
            <dl className={`${STATS} !grid-cols-2`}>
              <Stat label={t.position.owed} testId="owed">
                {money(statement.owed)}
              </Stat>
              <Stat label={t.position.available} testId="available">
                {money(statement.available)}
              </Stat>
            </dl>
          </div>
        )}
        {empty ? null : <LimitBar visit={visit} />}
      </div>
    </Certificate>
  );
}

function bondsText({ bonds, wallet, kept }: Statement): "none" | "kept" | "wallet" | "both" {
  if (bonds === 0n) return "none";
  return wallet === 0n ? "kept" : kept === 0n ? "wallet" : "both";
}

/** The sentence for the dollars. While every bond is still in the wallet, depositing them comes first. */
function dollarsText(statement: Statement): "noBonds" | "keepFirst" | "canTake" | "notNow" | "owing" | "owingFull" | "owingPaused" {
  const situation = situationOf(statement);
  if (situation === "blocked") return "notNow";
  return situation === "canTake" && statement.kept === 0n ? "keepFirst" : situation;
}

/** One of the two things an account holds: how much, where it is, and its buttons. */
function Asset({ testId, icon, title, tag, figure, caption, offer, text, children }: { testId: string; icon: ReactNode; title: string; tag?: string; figure: string; caption?: ReactNode; offer?: string; text: string; children: ReactNode }) {
  return (
    <section data-testid={testId} className="flex flex-col gap-2 rounded-form border border-ink bg-surface px-4 py-3 lg:gap-3 lg:px-6 lg:py-5">
      <div className="flex items-center gap-3">
        {icon}
        <h2 className="flex flex-wrap items-center gap-x-2 font-serif text-[19px] font-semibold leading-[1.2]">
          {title}
          {tag === undefined ? null : <span className="rounded-[3px] border border-line px-1.5 py-0.5 font-mono text-[11px] font-medium text-muted">{tag}</span>}
        </h2>
        <p className="ml-auto text-right">
          <span className="numeric whitespace-nowrap text-[20px] font-medium lg:text-[24px]" data-testid={`${testId}-figure`}>
            {figure}
          </span>
          {caption === undefined ? null : <span className="block text-[13px] text-muted">{caption}</span>}
        </p>
      </div>
      {offer === undefined ? null : (
        <p className="text-[16px] font-medium leading-[1.3]" data-testid={`${testId}-offer`}>
          {offer}
        </p>
      )}
      <p className="text-[14px] leading-[1.4] text-muted" data-testid={`${testId}-text`}>
        {text}
      </p>
      <div className="mt-auto flex flex-col gap-2.5">{children}</div>
    </section>
  );
}

/** Two actions side by side. One that cannot be done now stays there, with the reason under it. */
function Pair({ actions, main, visit, sheet }: { actions: readonly [AccountAction, AccountAction]; main: AccountAction | null; visit: Visit; sheet: SheetState }) {
  const { copy } = useCopy();
  const id = useId();
  const missing = missingOf(visit);
  const reasons = actions.map((action) => {
    const lacks = missing[action];
    return lacks === null ? null : reasonFor(copy.instead, action, lacks, visit.statement).title;
  });
  // The same reason for both is said once, across both.
  const same = reasons[0] !== null && reasons[0] === reasons[1];
  return (
    <div className="grid grid-cols-2 gap-x-2.5 gap-y-1.5">
      {actions.map((action, index) => {
        // Dollars that are somewhere else can be sent back: the sheet has the address for it.
        const off = missing[action] !== null && missing[action] !== "dollarsInWallet";
        return (
          <button
            key={action}
            type="button"
            data-testid={ACTION_TEST_ID[action]}
            aria-haspopup="dialog"
            aria-disabled={off || undefined}
            aria-describedby={reasons[index] === null ? undefined : `${id}-${same ? 0 : index}`}
            onClick={(event) => {
              if (!off) sheet.show(ACTION_PATH[action], event.currentTarget);
            }}
            className={`${BUTTON_SHAPE} ${action === main ? BUTTON.solid : BUTTON.outlined} aria-disabled:cursor-default aria-disabled:border-line aria-disabled:bg-desk aria-disabled:text-muted`}
          >
            {copy.account.actions[action]}
          </button>
        );
      })}
      {reasons.map((reason, index) =>
        reason === null || (same && index === 1) ? null : (
          <p
            key={actions[index]}
            id={`${id}-${index}`}
            data-testid={`${ACTION_TEST_ID[actions[index]]}-why`}
            className={`text-[13px] leading-[1.35] text-muted ${same ? "col-span-2" : index === 0 ? "col-start-1" : "col-start-2"}`}
          >
            {reason}
          </p>
        ),
      )}
    </div>
  );
}

function Assets({ visit, sheet, operations }: { visit: Visit; sheet: SheetState; operations: readonly Activity[] | null }) {
  const { copy } = useCopy();
  const { client } = usePotosi();
  const { money, bonds } = useFigures();
  const source = useBondSource(operations);
  const { statement, account } = visit;
  const t = copy.account;
  const missing = missingOf(visit);
  // The one solid button is the most useful step in the state the account is in.
  const none = statement.bonds === 0n && statement.owed === 0n;
  const main = none ? null : (nextAction(statement, missing) ?? (statement.owed > 0n ? "giveBack" : null));
  // The desk takes test USDC: only where the bonds are test ones too.
  const sells = source.faucet && client?.sellsBonds === true;
  const shared = { visit, sheet, main };
  return (
    <div data-testid="rows" className="grid gap-3 lg:grid-cols-2 lg:gap-5">
      <Asset
        testId="row-bonds"
        icon={<BondIcon />}
        title={t.bonds.title}
        figure={bonds(statement.bonds)}
        caption={statement.bonds > 0n && source.faucet ? <span data-testid="bonds-from">{t.faucet}</span> : undefined}
        text={fill(t.bonds[bondsText(statement)], { kept: bonds(statement.kept), wallet: bonds(statement.wallet) })}
      >
        <OneProblem>
          <div className={`grid gap-2.5 ${!none && sells ? "grid-cols-2" : ""}`}>
            {sells ? (
              <button
                type="button"
                data-testid="buy-bonds"
                aria-haspopup="dialog"
                onClick={(event) => sheet.show("/buy", event.currentTarget)}
                className={`${BUTTON_SHAPE} ${none ? BUTTON.solid : BUTTON.outlined}`}
              >
                {none ? copy.bonds.buy : copy.bonds.buyMore}
              </button>
            ) : null}
            {source.faucet ? <TestBondsButton statement={statement} look={none && !sells ? "solid" : "outlined"} disabled={!source.left} /> : null}
          </div>
        </OneProblem>
        {none || !source.left ? (
          <p className="text-[13px] leading-[1.35] text-muted" data-testid="where-bonds-come-from">
            {source.text}
          </p>
        ) : null}
        <Pair actions={["deposit", "withdraw"]} {...shared} />
      </Asset>
      <Asset
        testId="row-dollars"
        icon={<DollarIcon />}
        title={t.dollars.title}
        tag={t.dollars.ticker}
        figure={money(account.balances.ptsi)}
        caption={t.dollars.where}
        offer={statement.owed === 0n ? t.dollars.offer : undefined}
        text={fill(t.dollars[dollarsText(statement)], { owed: money(statement.owed), available: money(statement.available) })}
      >
        <Pair actions={["get", "giveBack"]} {...shared} />
      </Asset>
    </div>
  );
}
