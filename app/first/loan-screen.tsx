"use client";

import Link from "next/link";
import { useCopy } from "@/app/copy";
import { Glyph, Next } from "@/app/ui/icons";
import { fill } from "@/lib/i18n";
import { formatShare, limitUse } from "@/lib/potosi";
import { BUTTON, BUTTON_SHAPE } from "./action-button";
import { CENT, useFigures } from "./figures";
import { HelperRow } from "./helper-row";
import { Meter, useLimit } from "./limit-bar";
import { missingOf } from "./missing";
import { PlaceButton, PlaceFigure, PlaceScreen, PlaceWords, type AtPlaceNow } from "./place-screen";

/** The second place: how much can be borrowed against the bonds, how much of that is in use, borrowing and giving back. */
export function LoanScreen() {
  return (
    <PlaceScreen path="/loan">
      {(now) => {
        const { statement } = now.visit;
        const none = statement.bonds === 0n && statement.owed === 0n;
        return {
          figure: <Room now={now} none={none} />,
          saysPrice: isPaused(now),
          document: none ? undefined : <Use now={now} />,
          buttons: none ? <ToBonds /> : <Buttons now={now} />,
          quiet: (
            <>
              <Quiet now={now} />
              {/* A helper that is on can be turned off also from an account with nothing in it. */}
              {none ? <HelperRow now={now} onlyOn /> : null}
            </>
          ),
        };
      }}
    </PlaceScreen>
  );
}

/** With no price to lend at there is no figure to say: the place says so in words. */
const isPaused = ({ visit: { statement } }: AtPlaceNow) => statement.limit === 0n && statement.bonds > 0n;

function Room({ now, none }: { now: AtPlaceNow; none: boolean }) {
  const { copy, locale } = useCopy();
  const { money } = useFigures();
  const { statement, price } = now.visit;
  const limit = useLimit(now.visit);
  const t = copy.loan;
  const about = (
    <>
      <p>{t.about}</p>
      {price.maxLtvBps > 0 ? <p data-testid="limit-what">{fill(copy.account.limit.what, { share: formatShare(price.maxLtvBps, locale) })}</p> : null}
      {statement.owed > 0n && limit.state === "calm" && !limit.reported ? <p data-testid="limit-calm">{limit.text}</p> : null}
    </>
  );
  if (isPaused(now)) return <PlaceWords now={now} title={copy.header.nav.loan} about={about} testId="available" words={now.updating ? copy.prices.failed : copy.account.notNow.price} />;
  return (
    <PlaceFigure now={now} title={t.title} about={about} testId="available" figure={money(statement.available)}>
      <p className="text-body leading-[1.4] text-muted" data-testid={none ? "bonds-first" : "loan-terms"}>
        {none ? t.first : t.terms}
      </p>
    </PlaceFigure>
  );
}

/** What is owed, and the limit as a bar: the part in use and the part that is left, counted over every bond of the account. Then the bonds that back it, with the way to move them by hand. */
function Use({ now }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const { money, count } = useFigures();
  const { sheet } = now;
  const { statement } = now.visit;
  const { state, text, share, reported } = useLimit(now.visit);
  const { percent } = limitUse(statement, { maxDebt: statement.owed + statement.available });
  const paused = isPaused(now);
  const atStake = state === "near" || state === "over";
  const t = copy.loan;
  return (
    <section data-testid="limit" data-state={state} className="flex flex-col gap-3 border border-edge bg-surface p-4 lg:p-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lead font-semibold" data-testid="owed">
          {statement.owed === 0n ? t.nothing : fill(t.owed, { owed: money(statement.owed) })}
        </h2>
        {reported ? (
          <span data-testid="limit-word" className="text-small font-medium text-danger">
            {copy.account.limit.reported.word}
          </span>
        ) : null}
      </div>
      {paused ? null : (
        <>
          <Meter percent={percent} />
          <p className="flex justify-between gap-3 text-small text-muted">
            <span data-testid="limit-share">{fill(t.used, { percent: share(percent) })}</span>
            <span data-testid="limit-left">{fill(t.left, { amount: money(statement.available) })}</span>
          </p>
        </>
      )}
      <div className="flex items-center justify-between gap-3 text-body" data-testid="row-aside">
        <span className="text-muted">{t.aside}</span>
        <span className="flex items-center gap-3">
          <span className="numeric font-medium" data-testid="aside">
            {count(statement.kept)}
          </span>
          <button type="button" data-testid="go-adjust" aria-haspopup="dialog" onClick={(event) => sheet.show("/adjust", event.currentTarget)} className="min-h-11 border border-edge px-3 text-small font-medium hover:bg-desk">
            {t.adjust}
          </button>
        </span>
      </div>
      <HelperRow now={now} />
      {/* What puts the bonds at stake is never behind a button. */}
      {reported || atStake || (paused && statement.owed > 0n) ? (
        <p className={`text-small leading-[1.4] ${reported || atStake ? "text-danger" : "text-muted"}`} data-testid="limit-text">
          {text}
          {atStake ? ` ${copy.account.limit.swap}` : ""}
        </p>
      ) : null}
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

/** Borrowing is the main one, until nothing more can be borrowed: then it is giving back. */
function Buttons({ now: { visit, sheet } }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const { get } = missingOf(visit);
  const { statement } = visit;
  // A cent is the least that can be borrowed.
  const back = statement.owed > 0n && statement.available < CENT;
  const { lacks } = copy.account;
  return (
    <>
      <PlaceButton sheet={sheet} path="/get" testId="go-get" main={!back} lacks={get === null ? null : get === "deposit" ? lacks.bonds : lacks.later}>
        <Glyph name="get" />
        {copy.loan.get}
      </PlaceButton>
      <PlaceButton sheet={sheet} path="/give-back" testId="go-give-back" main={back} lacks={statement.owed === 0n ? lacks.debt : null}>
        <Glyph name="giveBack" />
        {copy.loan.giveBack}
      </PlaceButton>
    </>
  );
}

/** The way out, only while the prices fail. */
function Quiet({ now: { visit, sheet, updating } }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const { price } = visit;
  const t = copy.loan;
  return (
    <>
      {price.mintPrice === null && !updating ? (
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
