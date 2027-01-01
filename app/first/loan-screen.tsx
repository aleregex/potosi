"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { Glyph, Next } from "@/app/ui/icons";
import { fill } from "@/lib/i18n";
import { capabilitiesOf, formatShare, limitUse, percentOf } from "@/lib/potosi";
import { BUTTON, BUTTON_SHAPE } from "./action-button";
import { useFigures } from "./figures";
import { CapLines } from "./get-ustry";
import { HelperRow } from "./helper-row";
import { useHelper } from "./use-helper";
import { Meter, useLimit } from "./limit-bar";
import { missingOf } from "./missing";
import { PlaceButton, PlaceFigure, PlaceRow, PlaceScreen, PlaceWords, type AtPlaceNow } from "./place-screen";

/** Loan: how much can be borrowed while nothing is owed, and with a debt how much that is, giving it back, and the bonds behind it. */
export function LoanScreen() {
  const { copy } = useCopy();
  const { tools } = capabilitiesOf(usePotosi().mode);
  return (
    <PlaceScreen path="/loan">
      {(now) => {
        const { statement } = now.visit;
        const owes = statement.owed > 0n;
        const none = statement.bonds === 0n && !owes;
        return {
          figure: owes ? <Debt now={now} /> : <Room now={now} none={none} />,
          // Over the line the sentence of the loan is about that, not about the price.
          saysPrice: isPaused(now) && !(owes && limitUse(statement, now.visit.account.limit).state === "over"),
          buttons: owes ? <Both now={now} /> : none ? <ToBonds /> : <Borrow now={now} main />,
          quiet: (
            <>
              <Quiet now={now} />
              {/* A helper that is on can be turned off also while nothing is owed. */}
              {owes || !tools ? null : <HelperRow now={now} onlyOn />}
              <CapLines />
            </>
          ),
          after: owes ? (
            <div className="flex flex-col gap-6">
              <Backing now={now} />
              {tools ? <HelperRow now={now} /> : null}
            </div>
          ) : undefined,
          how: { path: "/how", testId: "loan-how", text: copy.loan.how },
          narrow: true,
        };
      }}
    </PlaceScreen>
  );
}

/** With no price to lend at there is no figure to say: the place says so in words. */
const isPaused = ({ visit: { statement } }: AtPlaceNow) => statement.limit === 0n && statement.bonds > 0n;

/** What the loan is and what the limit means, behind the button beside the title. */
function About({ now: { visit }, children }: { now: AtPlaceNow; children?: ReactNode }) {
  const { copy, locale } = useCopy();
  const { maxLtvBps } = visit.price;
  return (
    <>
      <p>{copy.loan.about}</p>
      {maxLtvBps > 0 ? <p data-testid="limit-what">{fill(copy.account.limit.what, { share: formatShare(maxLtvBps, locale) })}</p> : null}
      {children}
    </>
  );
}

/** Nothing is owed: how much can be. */
function Room({ now, none }: { now: AtPlaceNow; none: boolean }) {
  const { copy } = useCopy();
  const { money } = useFigures();
  const t = copy.loan;
  const about = <About now={now} />;
  if (isPaused(now)) return <PlaceWords now={now} title={copy.header.nav.loan} about={about} testId="available" words={now.updating ? copy.prices.failed : copy.account.notNow.price} />;
  return (
    <PlaceFigure now={now} title={t.title} about={about} testId="available" figure={money(now.visit.statement.available)}>
      <p className="text-body leading-[1.4] text-muted" data-testid={none ? "bonds-first" : "loan-terms"}>
        {none ? t.first : t.terms}
      </p>
    </PlaceFigure>
  );
}

/**
 * What is owed, of how much, and the limit as a bar. The limit and the bar are
 * of the bonds that are locked, the same ones the notice under them is about;
 * what the unused bonds would add is said apart. Near the limit the notice is
 * one calm sentence and one thing to do, in copper; red is for a debt over the
 * limit or one that was reported. What happens at the limit is told in full
 * behind the line under it.
 */
function Debt({ now }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const { money } = useFigures();
  const { status } = useHelper();
  const { statement, account, price } = now.visit;
  const { state, percent, text, reported } = useLimit(now.visit);
  const paused = isPaused(now);
  const atStake = state === "near" || state === "over";
  const grave = state === "over" || reported;
  const t = copy.loan;
  const locked = account.limit.maxDebt;
  const spare = statement.wallet > 0n && statement.limit > locked;
  const protectedNow = status ? price.now <= status.limits.expiresAt : false;
  const about = <About now={now}>{state === "calm" && !reported ? <p data-testid="limit-calm">{text}</p> : null}</About>;
  // One short sentence. A report has dates to tell, and a pause is already short: those keep their own.
  const short = reported || paused ? null : state === "over" ? t.notice.over : !spare ? t.notice.back : protectedNow ? t.notice.helper : t.notice.lock;
  return (
    <PlaceFigure now={now} title={t.owing} about={about} testId="owed" figure={money(statement.owed)}>
      <div data-testid="limit" data-state={state} className="flex flex-col gap-3">
        <p className="flex items-baseline justify-between gap-3 text-body leading-[1.4] text-muted empty:hidden">
          {paused ? null : <span data-testid="limit-of">{fill(t.of, { limit: money(locked) })}</span>}
          {reported ? (
            <span data-testid="limit-word" className="text-small font-medium text-danger">
              {copy.account.limit.reported.word}
            </span>
          ) : null}
        </p>
        {paused ? null : <Meter percent={percent} tone={state === "over" ? "bg-danger" : state === "near" ? "bg-primary" : "bg-ink"} />}
        {paused || !spare ? null : (
          <p className="text-small leading-[1.4] text-muted" data-testid="limit-raise">
            {fill(t.raise, { limit: money(statement.limit) })}
          </p>
        )}
        {/* What puts the bonds at stake is never behind a button: the notice is here, and its long form one press away. */}
        {reported || atStake || paused ? (
          <div data-testid="limit-notice" data-tone={grave ? "danger" : "calm"} className={`flex flex-col gap-2.5 border bg-surface p-3 ${grave ? "border-danger" : "border-primary"}`}>
            <p className="flex items-start gap-2.5 text-small leading-[1.4] text-ink">
              <svg viewBox="0 0 20 20" aria-hidden="true" className={`mt-px size-[18px] shrink-0 ${grave ? "text-danger" : "text-primary"}`} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
                <path d="M10 3 18 17H2Z" />
                <path d="M10 8.5v4M10 14.6v.2" />
              </svg>
              <span data-testid="limit-short">{short ?? text}</span>
            </p>
            {short === t.notice.lock ? (
              <button type="button" data-testid="notice-lock" aria-haspopup="dialog" onClick={(event) => now.sheet.show("/adjust", event.currentTarget)} className="inline-flex min-h-9 items-center gap-2 self-start border border-edge bg-surface px-3 text-small font-medium text-ink hover:bg-desk">
                <Glyph name="deposit" />
                {t.notice.lockBonds}
              </button>
            ) : null}
            {short === null || !atStake ? null : (
              <details data-testid="limit-more" className="group text-small leading-[1.4] text-muted">
                <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1 font-medium hover:text-ink [&::-webkit-details-marker]:hidden">
                  {t.notice.what}
                  <Next className="group-open:rotate-90" />
                </summary>
                <p data-testid="limit-text">
                  {text} {copy.account.limit.swap}
                </p>
              </details>
            )}
          </div>
        ) : null}
      </div>
    </PlaceFigure>
  );
}

/** The bonds of the account: the part locked for the loan and the part that is not, with the way to move them by hand. */
function Backing({ now: { visit, sheet } }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const { count } = useFigures();
  const { bonds, kept, wallet } = visit.statement;
  const t = copy.loan;
  return (
    <section data-testid="backing" className="flex flex-col gap-3">
      <h2 className="text-body font-semibold">{t.bonds}</h2>
      <div aria-hidden="true" className="h-2.5 overflow-hidden bg-line">
        <div className="h-full bg-ink" style={{ width: `${percentOf(kept, bonds)}%` }} data-testid="locked-bar" />
      </div>
      <p className="numeric text-small text-muted">
        <span data-testid="aside">{fill(t.locked, { bonds: count(kept) })}</span>
        {" · "}
        <span data-testid="unused">{fill(t.unused, { bonds: count(wallet) })}</span>
      </p>
      <PlaceRow sheet={sheet} path="/adjust" testId="go-adjust">
        {t.move}
      </PlaceRow>
    </section>
  );
}

function ToBonds() {
  const { copy } = useCopy();
  return (
    <Link href="/bonds" data-testid="loan-to-bonds" className={`${BUTTON_SHAPE} ${BUTTON.solid}`}>
      {copy.loan.toBonds}
    </Link>
  );
}

/** The main button while nothing is owed. With a debt it is the other one, and this offers more. */
function Borrow({ now: { visit, sheet }, main = false }: { now: AtPlaceNow; main?: boolean }) {
  const { copy } = useCopy();
  const { get } = missingOf(visit);
  const { lacks } = copy.account;
  return (
    <PlaceButton sheet={sheet} path="/get" testId="go-get" main={main} lacks={get === null ? null : get === "deposit" ? lacks.bonds : lacks.later}>
      <Glyph name="get" />
      {main ? copy.loan.get : copy.loan.more}
    </PlaceButton>
  );
}

function Both({ now }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  return (
    <>
      <Borrow now={now} />
      <PlaceButton sheet={now.sheet} path="/give-back" testId="go-give-back" main>
        <Glyph name="giveBack" />
        {copy.loan.giveBack}
      </PlaceButton>
    </>
  );
}

/** The way out, only while the prices fail. */
function Quiet({ now: { visit, sheet, updating } }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const { mode } = usePotosi();
  const { price } = visit;
  const t = copy.loan;
  return (
    <>
      {price.mintPrice === null && !updating && capabilitiesOf(mode).sales ? (
        // The last resort stands apart: a dashed box, with no colour of alarm.
        <button type="button" data-testid="go-exit" aria-haspopup="dialog" onClick={(event) => sheet.show("/exit", event.currentTarget)} className="flex min-h-[60px] items-center gap-3 border border-dashed border-edge bg-surface px-3.5 py-2 text-left text-body font-medium leading-[1.3] hover:bg-desk">
          <Glyph name="exit" />
          <span className="min-w-0 flex-1">
            {copy.exit.title}
            <span className="block text-note font-normal text-muted">{t.exit}</span>
          </span>
          <Next className="text-muted" />
        </button>
      ) : null}
    </>
  );
}
